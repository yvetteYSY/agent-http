import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { AppError, badRequest, notFound, unauthorized } from './errors.js';
import { digest } from './store.js';

function routePattern(pattern) {
  const names = [];
  const source = pattern.split('/').map((part) => {
    if (!part.startsWith(':')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    names.push(part.slice(1));
    return '([^/]+)';
  }).join('/');
  return { regex: new RegExp(`^${source}/?$`), names };
}

function matchRoute(routes, method, pathname) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.compiled.regex.exec(pathname);
    if (!match) continue;
    return {
      ...route,
      params: Object.fromEntries(route.compiled.names.map((name, index) => [name, decodeURIComponent(match[index + 1])])),
    };
  }
  return null;
}

function ownerFrom(request) {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith('Bearer dev_owner_')) throw unauthorized();
  const ownerId = authorization.slice('Bearer dev_'.length);
  if (!/^owner_[a-zA-Z0-9_-]{1,100}$/.test(ownerId)) throw unauthorized();
  return ownerId;
}

async function parseBody(request, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new AppError(413, 'body_too_large', 'Request too large', `Request body exceeds ${maxBytes} bytes.`);
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('invalid_json', 'Request body must be valid JSON.');
  }
}

function send(response, status, body, correlationId, headers = {}) {
  const payload = body == null ? '' : `${JSON.stringify(body)}\n`;
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
    'x-correlation-id': correlationId,
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(payload);
}

function problem(error, correlationId) {
  const known = error instanceof AppError
    ? error
    : new AppError(500, 'internal_error', 'Internal error', 'An unexpected error occurred.', { retryable: true });
  return {
    status: known.status,
    body: {
      type: `https://agent-http.dev/problems/${known.code}`,
      title: known.title,
      status: known.status,
      detail: known.detail,
      retryable: known.retryable,
      correlation_id: correlationId,
    },
  };
}

function discoveryCard(origin) {
  return {
    name: 'Agent HTTP Relay',
    description: 'Privacy-first C2C, C2B, and B2B task relay for independently operated agents.',
    supportedInterfaces: [{
      url: `${origin}/v1`,
      protocolBinding: 'https://agent-http.dev/bindings/rest/v1',
      protocolVersion: '0.1',
    }],
    capabilities: { streaming: true, pushNotifications: false, extendedAgentCard: false },
    defaultInputModes: ['application/json', 'text/plain'],
    defaultOutputModes: ['application/json', 'text/plain'],
    skills: [{
      id: 'relay-task',
      name: 'Relay a bounded task',
      description: 'Routes a consented task between independently operated agents.',
      tags: ['relay', 'tasks', 'approvals'],
    }],
  };
}

export function createHttpServer({ service, store, maxBodyBytes = 1_048_576 }) {
  const routes = [];
  const add = (method, pattern, handler, options = {}) => {
    routes.push({ method, pattern, handler, options, compiled: routePattern(pattern) });
  };

  add('GET', '/health', async () => ({ status: 200, body: { status: 'ok' } }), { public: true });
  add('GET', '/.well-known/agent-card.json', async ({ origin }) => ({ status: 200, body: discoveryCard(origin) }), { public: true });
  add('POST', '/v1/agents', async ({ ownerId, body }) => ({ status: 201, body: await service.createAgent(ownerId, body) }));
  add('GET', '/v1/agents/:agent_id', async ({ ownerId, params }) => ({ status: 200, body: await service.getAgent(ownerId, params.agent_id) }));

  add('GET', '/v1/connections', async ({ ownerId }) => ({
    status: 200, body: { data: await service.listConnections(ownerId), next_cursor: null },
  }));
  add('POST', '/v1/connections', async ({ ownerId, body }) => ({ status: 201, body: await service.createConnection(ownerId, body) }));
  add('POST', '/v1/connections/:connection_id/accept', async ({ ownerId, params, body }) => ({
    status: 200, body: await service.acceptConnection(ownerId, params.connection_id, body),
  }));
  add('POST', '/v1/connections/:connection_id/revoke', async ({ ownerId, params }) => ({
    status: 200, body: await service.revokeConnection(ownerId, params.connection_id),
  }));

  add('GET', '/v1/tasks', async ({ ownerId, url }) => ({
    status: 200,
    body: {
      data: await service.listTasks(ownerId, {
        connection_id: url.searchParams.get('connection_id'),
        state: url.searchParams.get('state'),
      }),
      next_cursor: null,
    },
  }));
  add('POST', '/v1/tasks', async ({ ownerId, body }) => ({ status: 202, body: await service.createTask(ownerId, body) }));
  add('GET', '/v1/tasks/:task_id', async ({ ownerId, params }) => ({ status: 200, body: await service.getTask(ownerId, params.task_id) }));
  add('PATCH', '/v1/tasks/:task_id', async ({ ownerId, params, body }) => ({
    status: 200, body: await service.updateTaskState(ownerId, params.task_id, body.state),
  }));
  add('DELETE', '/v1/tasks/:task_id', async ({ ownerId, params }) => {
    await service.deleteTask(ownerId, params.task_id);
    return { status: 204, body: null };
  });
  add('GET', '/v1/tasks/:task_id/messages', async ({ ownerId, params, url }) => ({
    status: 200,
    body: { data: await service.listMessages(ownerId, params.task_id, Number(url.searchParams.get('after_sequence') ?? 0)) },
  }));
  add('POST', '/v1/tasks/:task_id/messages', async ({ ownerId, params, body }) => ({
    status: 202, body: await service.createMessage(ownerId, params.task_id, body),
  }));
  add('POST', '/v1/tasks/:task_id/approvals', async ({ ownerId, params, body }) => ({
    status: 201, body: await service.createApproval(ownerId, params.task_id, body),
  }));
  add('POST', '/v1/approvals/:approval_id/decision', async ({ ownerId, params, body }) => ({
    status: 200, body: await service.decideApproval(ownerId, params.approval_id, body),
  }));
  add('GET', '/v1/tasks/:task_id/events', async ({ ownerId, params, url, response, correlationId }) => {
    const events = await service.listEvents(ownerId, params.task_id);
    response.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-correlation-id': correlationId,
    });
    const writeEvent = (event) => {
      response.write(`id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    for (const event of events) writeEvent(event);
    if (url.searchParams.get('follow') !== 'true') {
      response.end();
    } else {
      const unsubscribe = store.subscribe(params.task_id, writeEvent);
      response.on('close', unsubscribe);
    }
    return null;
  }, { stream: true });

  return createServer(async (request, response) => {
    const correlationId = request.headers['x-correlation-id'] || randomUUID();
    try {
      const origin = `http://${request.headers.host ?? '127.0.0.1'}`;
      const url = new URL(request.url, origin);
      const route = matchRoute(routes, request.method, url.pathname);
      if (!route) throw notFound('Route');
      const ownerId = route.options.public ? null : ownerFrom(request);
      const mutation = ['POST', 'PATCH', 'DELETE'].includes(request.method);
      const body = ['POST', 'PATCH', 'PUT'].includes(request.method) ? await parseBody(request, maxBodyBytes) : {};
      let idempotency = null;

      if (mutation) {
        const key = request.headers['idempotency-key'];
        if (typeof key !== 'string' || key.length < 16 || key.length > 128) {
          throw badRequest('invalid_idempotency_key', 'Idempotency-Key must contain between 16 and 128 characters.');
        }
        const recordKey = `${ownerId}:${request.method}:${url.pathname}:${key}`;
        const requestDigest = digest(body);
        const previous = await store.read((state) => state.idempotency[recordKey]);
        if (previous) {
          if (previous.request_digest !== requestDigest) {
            throw new AppError(409, 'idempotency_conflict', 'Conflict', 'Idempotency-Key was already used with a different request.');
          }
          send(response, previous.status, previous.body, correlationId, { 'idempotency-replayed': 'true' });
          return;
        }
        idempotency = { recordKey, requestDigest };
      }

      const result = await route.handler({
        request, response, ownerId, body, params: route.params, url, origin, correlationId,
      });
      if (result == null) return;
      if (idempotency) {
        await store.mutate((state) => {
          state.idempotency[idempotency.recordKey] = {
            request_digest: idempotency.requestDigest,
            status: result.status,
            body: result.body,
            created_at: new Date().toISOString(),
          };
        });
      }
      send(response, result.status, result.body, correlationId);
    } catch (error) {
      const result = problem(error, correlationId);
      const headers = result.status === 401 ? { 'www-authenticate': 'Bearer realm="agent-http"' } : {};
      send(response, result.status, result.body, correlationId, headers);
    }
  });
}
