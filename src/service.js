import { randomUUID } from 'node:crypto';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { digest } from './store.js';

const PROVIDERS = new Set(['a2a', 'mcp', 'custom', 'email', 'provider']);
const PRIVACY_MODES = new Set(['managed', 'sealed', 'self_hosted']);
const SENSITIVITY = new Set(['public', 'internal', 'confidential', 'restricted']);
const TERMINAL_TASK_STATES = new Set(['completed', 'failed', 'canceled', 'expired']);
const TASK_TRANSITIONS = {
  submitted: new Set(['working', 'input_required', 'approval_required', 'completed', 'failed', 'canceled', 'expired']),
  working: new Set(['input_required', 'approval_required', 'completed', 'failed', 'canceled', 'expired']),
  input_required: new Set(['working', 'canceled', 'expired']),
  approval_required: new Set(['working', 'failed', 'canceled', 'expired']),
};

const now = () => new Date().toISOString();
const id = (prefix) => `${prefix}_${randomUUID().replaceAll('-', '')}`;

function assertString(value, field, { max = 10_000, min = 1 } = {}) {
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw badRequest('invalid_field', `${field} must be a string between ${min} and ${max} characters.`);
  }
  return value;
}

function assertDate(value, field, { future = false } = {}) {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw badRequest('invalid_field', `${field} must be an ISO 8601 timestamp.`);
  }
  if (future && Date.parse(value) <= Date.now()) {
    throw badRequest('invalid_field', `${field} must be in the future.`);
  }
  return value;
}

function assertOwnerAgent(state, ownerId, agentId) {
  const agent = state.agents[agentId];
  if (!agent || agent.owner_id !== ownerId) throw notFound('Agent');
  return agent;
}

function assertVisibleTask(state, ownerId, taskId) {
  const task = state.tasks[taskId];
  if (!task) throw notFound('Task');
  const senderOwner = state.agents[task.sender_agent_id]?.owner_id;
  const assigneeOwner = state.agents[task.assignee_agent_id]?.owner_id;
  if (senderOwner !== ownerId && assigneeOwner !== ownerId) throw notFound('Task');
  return task;
}

function validateGrant(grant) {
  if (!grant || typeof grant !== 'object' || !Array.isArray(grant.scopes) || grant.scopes.length === 0) {
    throw badRequest('invalid_grant', 'grant.scopes must be a non-empty array.');
  }
  return {
    scopes: [...new Set(grant.scopes.map((scope) => assertString(scope, 'grant.scope', { max: 100 })))],
    allowed_skills: Array.isArray(grant.allowed_skills) ? [...new Set(grant.allowed_skills)] : [],
    denied_data: Array.isArray(grant.denied_data) ? [...new Set(grant.denied_data)] : [],
    max_tasks_per_hour: Number.isInteger(grant.max_tasks_per_hour) && grant.max_tasks_per_hour > 0 ? grant.max_tasks_per_hour : 10,
    max_artifact_bytes: Number.isInteger(grant.max_artifact_bytes) && grant.max_artifact_bytes >= 0 ? grant.max_artifact_bytes : 10_485_760,
    human_approval: Array.isArray(grant.human_approval) ? [...new Set(grant.human_approval)] : [],
    expires_at: assertDate(grant.expires_at, 'grant.expires_at', { future: true }),
  };
}

function boundedPositiveInteger(value, fallback, field, maximum = 1_000_000) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw badRequest('invalid_budget', `${field} must be an integer between 1 and ${maximum}.`);
  }
  return value;
}

function boundedNonNegativeInteger(value, fallback, field, maximum = 1_000_000_000) {
  if (value == null) return fallback;
  if (!Number.isInteger(value) || value < 0 || value > maximum) {
    throw badRequest('invalid_budget', `${field} must be an integer between 0 and ${maximum}.`);
  }
  return value;
}

function assertConnectionActive(connection) {
  if (connection.state !== 'active') throw conflict('connection_not_active', 'The connection is not active.');
  if (Date.parse(connection.effective_grant.expires_at) <= Date.now()) {
    connection.state = 'expired';
    throw conflict('connection_expired', 'The connection grant has expired.');
  }
}

function assertScope(connection, scope) {
  assertConnectionActive(connection);
  if (!connection.effective_grant.scopes.includes(scope)) {
    throw forbidden(`The connection grant does not include ${scope}.`);
  }
}

export class RelayService {
  constructor(store) {
    this.store = store;
  }

  async createAgent(ownerId, input) {
    const name = assertString(input.name, 'name', { max: 100 });
    if (!PROVIDERS.has(input.provider)) throw badRequest('invalid_provider', 'provider is not supported.');
    if (input.agent_card_url != null) {
      try { new URL(input.agent_card_url); } catch { throw badRequest('invalid_url', 'agent_card_url must be an absolute URL.'); }
    }
    const agent = {
      id: id('agt'), owner_id: ownerId, name, provider: input.provider,
      agent_card_url: input.agent_card_url ?? null, public_key: input.public_key ?? null, created_at: now(),
    };
    await this.store.mutate((state) => { state.agents[agent.id] = agent; });
    return agent;
  }

  async getAgent(ownerId, agentId) {
    return this.store.read((state) => {
      const agent = state.agents[agentId];
      if (!agent) throw notFound('Agent');
      if (agent.owner_id === ownerId) return agent;
      const visible = Object.values(state.connections).some((connection) => {
        const paired = connection.from_agent_id === agentId ? connection.to_agent_id
          : connection.to_agent_id === agentId ? connection.from_agent_id : null;
        return paired && state.agents[paired]?.owner_id === ownerId;
      });
      if (!visible) throw notFound('Agent');
      const { owner_id: _ownerId, ...publicAgent } = agent;
      return publicAgent;
    });
  }

  async createConnection(ownerId, input) {
    const grant = validateGrant(input.proposed_grant);
    if (!PRIVACY_MODES.has(input.privacy_mode)) throw badRequest('invalid_privacy_mode', 'privacy_mode is not supported.');
    return this.store.mutate((state) => {
      const from = assertOwnerAgent(state, ownerId, input.from_agent_id);
      const to = state.agents[input.to_agent_id];
      if (!to) throw notFound('Receiving agent');
      if (from.id === to.id) throw badRequest('invalid_connection', 'An agent cannot connect to itself.');
      const duplicate = Object.values(state.connections).find((connection) =>
        connection.from_agent_id === from.id && connection.to_agent_id === to.id && ['pending', 'active'].includes(connection.state));
      if (duplicate) throw conflict('connection_exists', 'A pending or active connection already exists for these agents.');
      const connection = {
        id: id('con'), from_agent_id: from.id, to_agent_id: to.id,
        proposed_grant: grant, effective_grant: null, privacy_mode: input.privacy_mode,
        state: 'pending', created_at: now(), accepted_at: null, revoked_at: null,
      };
      state.connections[connection.id] = connection;
      return connection;
    });
  }

  async listConnections(ownerId) {
    return this.store.read((state) => Object.values(state.connections)
      .filter((connection) => state.agents[connection.from_agent_id]?.owner_id === ownerId || state.agents[connection.to_agent_id]?.owner_id === ownerId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)));
  }

  async acceptConnection(ownerId, connectionId, input) {
    const acceptedGrant = validateGrant(input.grant);
    return this.store.mutate((state) => {
      const connection = state.connections[connectionId];
      if (!connection) throw notFound('Connection');
      assertOwnerAgent(state, ownerId, connection.to_agent_id);
      if (connection.state !== 'pending') throw conflict('invalid_connection_state', 'Only pending connections can be accepted.');
      const proposed = new Set(connection.proposed_grant.scopes);
      if (acceptedGrant.scopes.some((scope) => !proposed.has(scope))) {
        throw badRequest('grant_escalation', 'The accepted grant cannot add scopes that were not proposed.');
      }
      const proposedSkills = new Set(connection.proposed_grant.allowed_skills);
      if (acceptedGrant.allowed_skills.some((skill) => !proposedSkills.has(skill))) {
        throw badRequest('grant_escalation', 'The accepted grant cannot add skills that were not proposed.');
      }
      connection.effective_grant = {
        ...acceptedGrant,
        denied_data: [...new Set([...connection.proposed_grant.denied_data, ...acceptedGrant.denied_data])],
        max_tasks_per_hour: Math.min(connection.proposed_grant.max_tasks_per_hour, acceptedGrant.max_tasks_per_hour),
        max_artifact_bytes: Math.min(connection.proposed_grant.max_artifact_bytes, acceptedGrant.max_artifact_bytes),
        human_approval: [...new Set([...connection.proposed_grant.human_approval, ...acceptedGrant.human_approval])],
        expires_at: new Date(Math.min(
          Date.parse(connection.proposed_grant.expires_at),
          Date.parse(acceptedGrant.expires_at),
        )).toISOString(),
      };
      connection.state = 'active';
      connection.accepted_at = now();
      return connection;
    });
  }

  async revokeConnection(ownerId, connectionId) {
    return this.store.mutate((state) => {
      const connection = state.connections[connectionId];
      if (!connection) throw notFound('Connection');
      const ownsEndpoint = [connection.from_agent_id, connection.to_agent_id]
        .some((agentId) => state.agents[agentId]?.owner_id === ownerId);
      if (!ownsEndpoint) throw notFound('Connection');
      if (connection.state !== 'revoked') {
        connection.state = 'revoked';
        connection.revoked_at = now();
      }
      return connection;
    });
  }

  async createTask(ownerId, input) {
    const objective = assertString(input.objective, 'objective', { max: 20_000 });
    const task = await this.store.mutate((state) => {
      const connection = state.connections[input.connection_id];
      if (!connection) throw notFound('Connection');
      const sender = assertOwnerAgent(state, ownerId, connection.from_agent_id);
      if (input.assignee_agent_id !== connection.to_agent_id) {
        throw badRequest('invalid_assignee', 'assignee_agent_id must be the receiving agent on the connection.');
      }
      assertScope(connection, 'tasks:create');
      const hourAgo = Date.now() - 3_600_000;
      const recentCount = Object.values(state.tasks).filter((candidate) =>
        candidate.connection_id === connection.id && Date.parse(candidate.created_at) >= hourAgo).length;
      if (recentCount >= connection.effective_grant.max_tasks_per_hour) {
        throw conflict('task_rate_limit', 'The connection task budget is exhausted for this hour.');
      }
      const created = {
        id: id('tsk'), connection_id: connection.id, sender_agent_id: sender.id,
        assignee_agent_id: connection.to_agent_id, objective,
        deadline: input.deadline ?? null,
        budget: {
          max_messages: boundedPositiveInteger(input.budget?.max_messages, 50, 'budget.max_messages', 10_000),
          max_hops: boundedPositiveInteger(input.budget?.max_hops, 10, 'budget.max_hops', 1_000),
          max_elapsed_seconds: boundedPositiveInteger(input.budget?.max_elapsed_seconds, 86_400, 'budget.max_elapsed_seconds', 31_536_000),
          max_artifact_bytes: Math.min(
            boundedNonNegativeInteger(input.budget?.max_artifact_bytes, connection.effective_grant.max_artifact_bytes, 'budget.max_artifact_bytes'),
            connection.effective_grant.max_artifact_bytes,
          ),
        },
        sensitivity: SENSITIVITY.has(input.sensitivity) ? input.sensitivity : 'internal',
        state: 'submitted', created_at: now(), updated_at: now(), deleted_at: null,
      };
      if (created.deadline != null) assertDate(created.deadline, 'deadline', { future: true });
      state.tasks[created.id] = created;
      return created;
    });
    await this.store.appendEvent(task.id, {
      id: id('evt'), type: 'task.created', actor_id: task.sender_agent_id, occurred_at: now(), data: { state: task.state },
    });
    return task;
  }

  async listTasks(ownerId, filters = {}) {
    return this.store.read((state) => Object.values(state.tasks)
      .filter((task) => !task.deleted_at)
      .filter((task) => state.agents[task.sender_agent_id]?.owner_id === ownerId || state.agents[task.assignee_agent_id]?.owner_id === ownerId)
      .filter((task) => !filters.connection_id || task.connection_id === filters.connection_id)
      .filter((task) => !filters.state || task.state === filters.state)
      .sort((a, b) => a.created_at.localeCompare(b.created_at)));
  }

  async getTask(ownerId, taskId) {
    return this.store.read((state) => {
      const task = assertVisibleTask(state, ownerId, taskId);
      if (task.deleted_at) throw notFound('Task');
      return task;
    });
  }

  async updateTaskState(ownerId, taskId, nextState) {
    const task = await this.store.mutate((state) => {
      const current = assertVisibleTask(state, ownerId, taskId);
      if (current.deleted_at) throw notFound('Task');
      const ownsAssignee = state.agents[current.assignee_agent_id]?.owner_id === ownerId;
      const ownsSender = state.agents[current.sender_agent_id]?.owner_id === ownerId;
      if (!ownsAssignee && !(ownsSender && nextState === 'canceled')) throw forbidden();
      if (TERMINAL_TASK_STATES.has(current.state) || !TASK_TRANSITIONS[current.state]?.has(nextState)) {
        throw conflict('invalid_task_transition', `Task cannot transition from ${current.state} to ${nextState}.`);
      }
      current.state = nextState;
      current.updated_at = now();
      return current;
    });
    await this.store.appendEvent(task.id, {
      id: id('evt'), type: 'task.state_changed', actor_id: ownerId, occurred_at: now(), data: { state: task.state },
    });
    return task;
  }

  async deleteTask(ownerId, taskId) {
    const task = await this.store.mutate((state) => {
      const current = assertVisibleTask(state, ownerId, taskId);
      assertOwnerAgent(state, ownerId, current.sender_agent_id);
      current.objective = '[deleted]';
      current.deleted_at = now();
      current.updated_at = current.deleted_at;
      for (const message of Object.values(state.messages)) {
        if (message.task_id === current.id) {
          message.parts = [{ text: '[deleted]' }];
          message.deleted_at = current.deleted_at;
        }
      }
      for (const approval of Object.values(state.approvals)) {
        if (approval.task_id === current.id) approval.action = { deleted: true };
      }
      return current;
    });
    await this.store.appendEvent(task.id, {
      id: id('evt'), type: 'task.deleted', actor_id: ownerId, occurred_at: now(), data: {},
    });
  }

  async createMessage(ownerId, taskId, input) {
    if (!Array.isArray(input.parts) || input.parts.length === 0 || input.parts.length > 20) {
      throw badRequest('invalid_parts', 'parts must contain between 1 and 20 content parts.');
    }
    if (!SENSITIVITY.has(input.sensitivity)) throw badRequest('invalid_sensitivity', 'sensitivity is not supported.');
    const message = await this.store.mutate((state) => {
      const task = assertVisibleTask(state, ownerId, taskId);
      if (task.deleted_at || TERMINAL_TASK_STATES.has(task.state)) throw conflict('task_not_writable', 'The task is not writable.');
      const actor = assertOwnerAgent(state, ownerId, input.sender_agent_id);
      if (![task.sender_agent_id, task.assignee_agent_id].includes(actor.id)) throw forbidden('The sender is not a task participant.');
      assertScope(state.connections[task.connection_id], 'messages:send');
      const existing = Object.values(state.messages).filter((candidate) => candidate.task_id === task.id);
      if (existing.length >= task.budget.max_messages) throw conflict('message_budget_exhausted', 'The task message budget is exhausted.');
      for (const part of input.parts) {
        const valid = part && typeof part === 'object' && ['text', 'data', 'artifact_id'].filter((key) => key in part).length === 1;
        if (!valid) throw badRequest('invalid_part', 'Each content part must contain exactly one of text, data, or artifact_id.');
      }
      const created = {
        id: id('msg'), task_id: task.id, sender_agent_id: actor.id, parts: input.parts,
        sensitivity: input.sensitivity, expires_at: input.expires_at ?? null,
        sequence: existing.length + 1, created_at: now(), deleted_at: null,
      };
      state.messages[created.id] = created;
      task.updated_at = created.created_at;
      return created;
    });
    await this.store.appendEvent(taskId, {
      id: id('evt'), type: 'message.created', actor_id: message.sender_agent_id, occurred_at: now(),
      data: { message_id: message.id, sequence: message.sequence },
    });
    return message;
  }

  async listMessages(ownerId, taskId, afterSequence = 0) {
    return this.store.read((state) => {
      const task = assertVisibleTask(state, ownerId, taskId);
      if (task.deleted_at) throw notFound('Task');
      return Object.values(state.messages)
        .filter((message) => message.task_id === task.id && message.sequence > afterSequence)
        .sort((a, b) => a.sequence - b.sequence);
    });
  }

  async createApproval(ownerId, taskId, input) {
    const actionType = assertString(input.action_type, 'action_type', { max: 200 });
    const expiresAt = assertDate(input.expires_at, 'expires_at', { future: true });
    if (!['low', 'medium', 'high'].includes(input.risk)) throw badRequest('invalid_risk', 'risk is not supported.');
    if (!input.action || typeof input.action !== 'object' || Array.isArray(input.action)) {
      throw badRequest('invalid_action', 'action must be an object.');
    }
    const actionDigest = digest(input.action);
    if (actionDigest !== input.action_digest) throw badRequest('action_digest_mismatch', 'action_digest does not match action.');
    const approval = await this.store.mutate((state) => {
      const task = assertVisibleTask(state, ownerId, taskId);
      assertOwnerAgent(state, ownerId, task.assignee_agent_id);
      if (task.deleted_at || TERMINAL_TASK_STATES.has(task.state)) throw conflict('task_not_writable', 'The task is not writable.');
      const created = {
        id: id('apr'), task_id: task.id, requested_by_agent_id: task.assignee_agent_id,
        action_type: actionType, action: input.action, action_digest: actionDigest,
        risk: input.risk, expires_at: expiresAt, state: 'pending', created_at: now(), decided_at: null,
      };
      state.approvals[created.id] = created;
      task.state = 'approval_required';
      task.updated_at = created.created_at;
      return created;
    });
    await this.store.appendEvent(taskId, {
      id: id('evt'), type: 'approval.requested', actor_id: approval.requested_by_agent_id, occurred_at: now(),
      data: { approval_id: approval.id, action_digest: approval.action_digest },
    });
    return approval;
  }

  async decideApproval(ownerId, approvalId, input) {
    if (!['approved', 'denied'].includes(input.decision)) throw badRequest('invalid_decision', 'decision must be approved or denied.');
    const approval = await this.store.mutate((state) => {
      const current = state.approvals[approvalId];
      if (!current) throw notFound('Approval');
      const task = state.tasks[current.task_id];
      assertOwnerAgent(state, ownerId, task.sender_agent_id);
      if (current.state !== 'pending') throw conflict('approval_decided', 'The approval is no longer pending.');
      if (Date.parse(current.expires_at) <= Date.now()) {
        current.state = 'expired';
        throw conflict('approval_expired', 'The approval has expired.');
      }
      if (input.action_digest !== current.action_digest) throw conflict('action_changed', 'The action differs from the action presented for approval.');
      current.state = input.decision;
      current.decided_at = now();
      task.state = input.decision === 'approved' ? 'working' : 'failed';
      task.updated_at = current.decided_at;
      return current;
    });
    await this.store.appendEvent(approval.task_id, {
      id: id('evt'), type: `approval.${approval.state}`, actor_id: ownerId, occurred_at: now(),
      data: { approval_id: approval.id, action_digest: approval.action_digest },
    });
    return approval;
  }

  async listEvents(ownerId, taskId) {
    return this.store.read((state) => {
      assertVisibleTask(state, ownerId, taskId);
      return state.events[taskId] ?? [];
    });
  }
}
