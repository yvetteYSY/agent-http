import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { createHttpServer } from '../src/http.js';
import { RelayService } from '../src/service.js';
import { digest, JsonStore, verifyEventChain } from '../src/store.js';

let server;
let baseUrl;
let store;
let requestNumber = 0;

const token = (owner) => `Bearer dev_owner_${owner}`;

async function requestWithAuth(authorization, method, path, body, options = {}) {
  requestNumber += 1;
  const headers = { authorization };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (['POST', 'PATCH', 'DELETE'].includes(method)) {
    headers['idempotency-key'] = options.idempotencyKey ?? `test-request-${String(requestNumber).padStart(8, '0')}`;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}

const api = (owner, method, path, body, options) => requestWithAuth(token(owner), method, path, body, options);
const agentApi = (accessToken, method, path, body, options) => requestWithAuth(`Bearer ${accessToken}`, method, path, body, options);

before(async () => {
  store = new JsonStore(':memory:');
  const service = new RelayService(store);
  server = createHttpServer({ service, store });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('Cross-Agent Network end-to-end flow', () => {
  let consumerAgent;
  let businessAgent;
  let consumerAccessToken;
  let businessAccessToken;
  let connection;
  let task;

  test('publishes a protocol discovery card', async () => {
    const response = await fetch(`${baseUrl}/.well-known/agent-card.json`);
    const card = await response.json();
    assert.equal(response.status, 200);
    assert.equal(card.supportedInterfaces[0].protocolVersion, '0.2');
    assert.match(card.supportedInterfaces[0].protocolBinding, /cross-agent-network/);
  });

  test('registers independently owned agents', async () => {
    let result = await api('alice', 'POST', '/v1/agents', { name: 'Alice Consumer Agent', provider: 'a2a' });
    assert.equal(result.response.status, 201);
    consumerAgent = result.body;
    assert.equal(consumerAgent.owner_id, 'owner_alice');
    result = await api('alice', 'POST', `/v1/agents/${consumerAgent.id}/credential`);
    assert.equal(result.response.status, 201);
    consumerAccessToken = result.body.access_token;

    result = await api('hotel', 'POST', '/v1/agents', { name: 'Example Hotel Agent', provider: 'custom' });
    assert.equal(result.response.status, 201);
    businessAgent = result.body;
    assert.equal(businessAgent.owner_id, 'owner_hotel');
    result = await api('hotel', 'POST', `/v1/agents/${businessAgent.id}/credential`);
    assert.equal(result.response.status, 201);
    businessAccessToken = result.body.access_token;
  });

  test('accepts extensible provider identifiers and rejects malformed ones', async () => {
    let result = await api('alice', 'POST', '/v1/agents', {
      name: 'Grok Agent', provider: 'xai',
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.provider, 'xai');

    result = await api('alice', 'POST', '/v1/agents', {
      name: 'Invalid Provider Agent', provider: 'XAI / unsafe',
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.type, /invalid_provider/);
  });

  test('requires the receiving owner to accept a bounded grant', async () => {
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    const proposedGrant = {
      scopes: ['tasks:create', 'tasks:read', 'messages:send'],
      allowed_skills: ['hotel.availability', 'hotel.offer'],
      denied_data: ['credentials'],
      max_tasks_per_hour: 5,
      max_artifact_bytes: 1_000_000,
      human_approval: ['purchase'],
      expires_at: expiresAt,
    };
    let result = await api('alice', 'POST', '/v1/connections', {
      from_agent_id: consumerAgent.id,
      to_agent_id: businessAgent.id,
      proposed_grant: proposedGrant,
      privacy_mode: 'managed',
    });
    assert.equal(result.response.status, 201);
    assert.equal(result.body.state, 'pending');
    connection = result.body;

    result = await api('alice', 'POST', `/v1/connections/${connection.id}/accept`, { grant: proposedGrant });
    assert.equal(result.response.status, 404);

    result = await api('hotel', 'POST', `/v1/connections/${connection.id}/accept`, { grant: proposedGrant });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.state, 'active');
  });

  test('creates a task and exchanges bounded messages', async () => {
    let result = await agentApi(consumerAccessToken, 'POST', '/v1/tasks', {
      connection_id: connection.id,
      assignee_agent_id: businessAgent.id,
      objective: 'Return a refundable room offer for two nights under $500.',
      sensitivity: 'internal',
      data_labels: ['travel_preferences'],
      context: { purpose: 'hotel.quote', memory: 'ephemeral' },
      budget: { max_messages: 8, max_hops: 4, max_elapsed_seconds: 3600 },
    });
    assert.equal(result.response.status, 202);
    task = result.body;
    assert.equal(task.state, 'submitted');
    assert.equal(task.context.isolation, 'task');
    assert.deepEqual(task.context.audience_agent_ids, [consumerAgent.id, businessAgent.id]);
    assert.equal(task.context.onward_sharing, 'prohibited');

    result = await agentApi(businessAccessToken, 'PATCH', `/v1/tasks/${task.id}`, { state: 'working' });
    assert.equal(result.response.status, 200);

    result = await agentApi(businessAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, {
      sender_agent_id: businessAgent.id,
      parts: [{ data: { offer_id: 'offer_123', total: 460, currency: 'USD', refundable: true } }],
      sensitivity: 'internal',
      data_labels: ['commercial_offer'],
    });
    assert.equal(result.response.status, 202);
    assert.equal(result.body.sequence, 1);
    assert.equal(result.body.context_id, task.context.id);

    result = await agentApi(consumerAccessToken, 'GET', `/v1/tasks/${task.id}/messages`);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.data[0].parts[0].data.offer_id, 'offer_123');
  });

  test('conceals task existence from unrelated owners', async () => {
    const malloryAgent = (await api('mallory', 'POST', '/v1/agents', {
      name: 'Mallory Agent', provider: 'custom',
    })).body;
    const malloryCredential = await api('mallory', 'POST', `/v1/agents/${malloryAgent.id}/credential`);
    const result = await agentApi(malloryCredential.body.access_token, 'GET', `/v1/tasks/${task.id}`);
    assert.equal(result.response.status, 404);
  });

  test('does not mix context between agents owned by the same person', async () => {
    const otherAgent = (await api('alice', 'POST', '/v1/agents', {
      name: 'Alice Unrelated Agent', provider: 'custom',
    })).body;
    const otherCredential = await api('alice', 'POST', `/v1/agents/${otherAgent.id}/credential`);
    const result = await agentApi(otherCredential.body.access_token, 'GET', `/v1/tasks/${task.id}/context`);
    assert.equal(result.response.status, 404);
  });

  test('exposes provenance without duplicating content in the context manifest', async () => {
    const result = await agentApi(consumerAccessToken, 'GET', `/v1/tasks/${task.id}/context`);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.id, task.context.id);
    assert.equal(result.body.sources.length, 2);
    assert.equal(result.body.sources[0].type, 'task.objective');
    assert.equal(result.body.sources[1].type, 'message');
    assert.equal('parts' in result.body.sources[1], false);
    assert.match(result.body.sources[1].content_digest, /^[a-f0-9]{64}$/);
  });

  test('enforces declared data boundaries and rejects credentials in content', async () => {
    let result = await agentApi(consumerAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, {
      parts: [{ text: 'Use the attached credential.' }],
      sensitivity: 'restricted',
      data_labels: ['credentials'],
    });
    assert.equal(result.response.status, 403);

    result = await agentApi(consumerAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, {
      parts: [{ text: 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456' }],
      sensitivity: 'restricted',
      data_labels: [],
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.type, /credential_in_content/);
  });

  test('binds human approval to the exact proposed action', async () => {
    const action = { type: 'hotel.purchase', offer_id: 'offer_123', total: 460, currency: 'USD' };
    const actionDigest = digest(action);
    let result = await agentApi(businessAccessToken, 'POST', `/v1/tasks/${task.id}/approvals`, {
      action_type: 'hotel.purchase',
      action,
      action_digest: actionDigest,
      risk: 'high',
      expires_at: new Date(Date.now() + 600_000).toISOString(),
    });
    assert.equal(result.response.status, 201);
    const approval = result.body;

    result = await api('alice', 'POST', `/v1/approvals/${approval.id}/decision`, {
      decision: 'approved', action_digest: digest({ ...action, total: 600 }),
    });
    assert.equal(result.response.status, 409);

    result = await api('alice', 'POST', `/v1/approvals/${approval.id}/decision`, {
      decision: 'approved', action_digest: actionDigest,
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.state, 'approved');
  });

  test('maintains a verifiable event hash chain', async () => {
    const response = await fetch(`${baseUrl}/v1/tasks/${task.id}/events`, {
      headers: { authorization: `Bearer ${consumerAccessToken}` },
    });
    const text = await response.text();
    const events = text.split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice(6)));
    assert.ok(events.length >= 5);
    assert.equal(events[0].previous_hash, null);
    for (let index = 1; index < events.length; index += 1) {
      assert.equal(events[index].previous_hash, events[index - 1].hash);
    }
    assert.equal(verifyEventChain(events), true);
  });

  test('reserves idempotency keys atomically without duplicating concurrent writes', async () => {
    const body = {
      sender_agent_id: businessAgent.id,
      parts: [{ text: 'Your approved offer is ready for fulfillment.' }],
      sensitivity: 'internal',
    };
    const key = 'stable-idempotency-key-0001';
    const before = await agentApi(businessAccessToken, 'GET', `/v1/tasks/${task.id}/messages`);
    const [first, second] = await Promise.all([
      agentApi(businessAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, body, { idempotencyKey: key }),
      agentApi(businessAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, body, { idempotencyKey: key }),
    ]);
    assert.ok([202, 409].includes(first.response.status));
    assert.ok([202, 409].includes(second.response.status));
    assert.ok([first, second].some((result) => result.response.status === 202));

    const replay = await agentApi(businessAccessToken, 'POST', `/v1/tasks/${task.id}/messages`, body, { idempotencyKey: key });
    assert.equal(replay.response.status, 202);
    assert.equal(replay.response.headers.get('idempotency-replayed'), 'true');
    const successful = [first, second].find((result) => result.response.status === 202);
    assert.equal(replay.body.id, successful.body.id);

    const after = await agentApi(businessAccessToken, 'GET', `/v1/tasks/${task.id}/messages`);
    assert.equal(after.body.data.length, before.body.data.length + 1);
  });

  test('revocation prevents new work', async () => {
    let result = await api('hotel', 'POST', `/v1/connections/${connection.id}/revoke`);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.state, 'revoked');

    result = await agentApi(consumerAccessToken, 'POST', '/v1/tasks', {
      connection_id: connection.id,
      assignee_agent_id: businessAgent.id,
      objective: 'This must not be accepted.',
    });
    assert.equal(result.response.status, 409);
    assert.equal(result.body.type, 'urn:cross-agent-network:problem:connection_not_active');
  });
});

describe('isolation and request safety', () => {
  test('rejects unauthenticated requests', async () => {
    const response = await fetch(`${baseUrl}/v1/tasks`);
    assert.equal(response.status, 401);
  });

  test('rejects mutations without an idempotency key', async () => {
    const response = await fetch(`${baseUrl}/v1/agents`, {
      method: 'POST',
      headers: { authorization: token('mallory'), 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Mallory', provider: 'custom' }),
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.type, /invalid_idempotency_key/);
  });

  test('stores only hashed agent credentials and revokes the old token on rotation', async () => {
    const agent = (await api('rotator', 'POST', '/v1/agents', {
      name: 'Rotating Agent', provider: 'custom',
    })).body;
    const first = await api('rotator', 'POST', `/v1/agents/${agent.id}/credential`);
    const second = await api('rotator', 'POST', `/v1/agents/${agent.id}/credential`);

    let result = await agentApi(first.body.access_token, 'GET', '/v1/tasks');
    assert.equal(result.response.status, 401);
    result = await agentApi(second.body.access_token, 'GET', '/v1/tasks');
    assert.equal(result.response.status, 200);
    assert.deepEqual(result.body.data, []);

    const persisted = await store.read((state) => JSON.stringify(state.agent_credentials));
    assert.equal(persisted.includes(first.body.access_token), false);
    assert.equal(persisted.includes(second.body.access_token), false);
  });

  test('prevents a receiver from widening proposed authority', async () => {
    const caller = (await api('caller', 'POST', '/v1/agents', {
      name: 'Caller', provider: 'custom',
    })).body;
    const receiver = (await api('receiver', 'POST', '/v1/agents', {
      name: 'Receiver', provider: 'custom',
    })).body;
    const proposedExpiry = new Date(Date.now() + 600_000).toISOString();
    const proposedGrant = {
      scopes: ['tasks:create'],
      allowed_skills: ['quote.read'],
      denied_data: ['credentials'],
      max_tasks_per_hour: 2,
      max_artifact_bytes: 1000,
      human_approval: ['purchase'],
      expires_at: proposedExpiry,
    };
    const connection = (await api('caller', 'POST', '/v1/connections', {
      from_agent_id: caller.id,
      to_agent_id: receiver.id,
      proposed_grant: proposedGrant,
      privacy_mode: 'managed',
    })).body;

    let result = await api('receiver', 'POST', `/v1/connections/${connection.id}/accept`, {
      grant: { ...proposedGrant, scopes: ['tasks:create', 'messages:send'] },
    });
    assert.equal(result.response.status, 400);
    assert.match(result.body.type, /grant_escalation/);

    result = await api('receiver', 'POST', `/v1/connections/${connection.id}/accept`, {
      grant: {
        ...proposedGrant,
        max_tasks_per_hour: 100,
        max_artifact_bytes: 100_000,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
    assert.equal(result.response.status, 200);
    assert.equal(result.body.effective_grant.max_tasks_per_hour, 2);
    assert.equal(result.body.effective_grant.max_artifact_bytes, 1000);
    assert.equal(result.body.effective_grant.expires_at, proposedExpiry);
  });
});
