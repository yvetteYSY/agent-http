import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';

function positiveInteger(value, fallback, name, maximum) {
  if (value == null) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
  }
  return parsed;
}

function options(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith('--')) throw new Error(`Unknown argument: ${argument}`);
    const [name, inlineValue] = argument.slice(2).split('=', 2);
    const value = inlineValue ?? argv[index + 1];
    if (inlineValue == null) index += 1;
    parsed[name] = value;
  }
  const store = parsed.store ?? 'memory';
  if (!['memory', 'json'].includes(store)) throw new Error('--store must be memory or json.');
  return {
    tasks: positiveInteger(parsed.tasks, 200, '--tasks', 10_000),
    concurrency: positiveInteger(parsed.concurrency, 25, '--concurrency', 500),
    store,
  };
}

function percentile(values, percentage) {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.max(0, Math.ceil((percentage / 100) * ordered.length) - 1)];
}

function latencySummary(values) {
  if (values.length === 0) return { count: 0, p50_ms: 0, p95_ms: 0, p99_ms: 0, max_ms: 0 };
  return {
    count: values.length,
    p50_ms: Number(percentile(values, 50).toFixed(2)),
    p95_ms: Number(percentile(values, 95).toFixed(2)),
    p99_ms: Number(percentile(values, 99).toFixed(2)),
    max_ms: Number(Math.max(...values).toFixed(2)),
  };
}

async function runPool(total, concurrency, operation) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(total, concurrency) }, async () => {
    while (cursor < total) {
      const index = cursor;
      cursor += 1;
      await operation(index);
    }
  });
  await Promise.all(workers);
}

async function main() {
  const config = options(process.argv.slice(2));
  const temporaryDirectory = config.store === 'json'
    ? await mkdtemp(join(tmpdir(), 'cross-agent-network-stress-'))
    : null;
  const dataFile = temporaryDirectory ? join(temporaryDirectory, 'relay.json') : ':memory:';
  const worker = new Worker(new URL('./stress-server-worker.mjs', import.meta.url), {
    workerData: { dataFile },
  });
  const port = await new Promise((resolve, reject) => {
    worker.once('error', reject);
    worker.on('message', (message) => {
      if (message?.type === 'ready') resolve(message.port);
    });
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Stress server worker exited with code ${code}.`));
    });
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const measurements = new Map();
  const flowLatencies = [];
  const errors = [];
  let requestNumber = 0;

  const record = (label, duration, status) => {
    const metric = measurements.get(label) ?? { durations: [], statuses: {} };
    metric.durations.push(duration);
    metric.statuses[status] = (metric.statuses[status] ?? 0) + 1;
    measurements.set(label, metric);
  };

  async function request(authorization, method, path, body, label, measured = true) {
    requestNumber += 1;
    const headers = { authorization };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (['POST', 'PATCH', 'DELETE'].includes(method)) {
      headers['idempotency-key'] = `stress-request-${String(requestNumber).padStart(10, '0')}`;
    }
    const startedAt = performance.now();
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const duration = performance.now() - startedAt;
    if (measured) record(label, duration, response.status);
    const raw = await response.text();
    const payload = raw ? JSON.parse(raw) : null;
    if (!response.ok) {
      throw new Error(`${label} failed (${response.status}): ${payload?.detail ?? 'Unknown error'}`);
    }
    return payload;
  }

  const ownerRequest = (owner, method, path, body, label, measured) => request(
    `Bearer dev_owner_${owner}`, method, path, body, label, measured,
  );
  const agentRequest = (credential, method, path, body, label, measured) => request(
    `Bearer ${credential}`, method, path, body, label, measured,
  );

  try {
    const sender = await ownerRequest('stress_sender', 'POST', '/v1/agents', {
      name: 'Stress Sender Agent', provider: 'local',
    }, 'bootstrap.agent', false);
    const receiver = await ownerRequest('stress_receiver', 'POST', '/v1/agents', {
      name: 'Stress Receiver Agent', provider: 'local',
    }, 'bootstrap.agent', false);
    const senderCredential = (await ownerRequest(
      'stress_sender', 'POST', `/v1/agents/${sender.id}/credential`, undefined,
      'bootstrap.credential', false,
    )).access_token;
    const receiverCredential = (await ownerRequest(
      'stress_receiver', 'POST', `/v1/agents/${receiver.id}/credential`, undefined,
      'bootstrap.credential', false,
    )).access_token;
    const grant = {
      scopes: ['tasks:create', 'tasks:read', 'messages:send'],
      allowed_skills: ['stress.echo'],
      denied_data: ['credentials'],
      max_tasks_per_hour: config.tasks + 100,
      max_artifact_bytes: 0,
      human_approval: [],
      expires_at: new Date(Date.now() + 60 * 60_000).toISOString(),
    };
    const connection = await ownerRequest('stress_sender', 'POST', '/v1/connections', {
      from_agent_id: sender.id,
      to_agent_id: receiver.id,
      privacy_mode: 'managed',
      proposed_grant: grant,
    }, 'bootstrap.connection', false);
    await ownerRequest(
      'stress_receiver', 'POST', `/v1/connections/${connection.id}/accept`, { grant },
      'bootstrap.connection', false,
    );

    const rssBefore = process.memoryUsage().rss;
    const startedAt = performance.now();
    let succeeded = 0;
    await runPool(config.tasks, config.concurrency, async (index) => {
      const flowStartedAt = performance.now();
      try {
        const task = await agentRequest(senderCredential, 'POST', '/v1/tasks', {
          connection_id: connection.id,
          assignee_agent_id: receiver.id,
          objective: `Return the bounded stress-test result for request ${index}.`,
          sensitivity: 'internal',
          data_labels: ['synthetic_test'],
          context: { purpose: 'stress.echo', memory: 'ephemeral' },
          budget: { max_messages: 2, max_hops: 2, max_elapsed_seconds: 3600 },
        }, 'task.create');
        await agentRequest(
          receiverCredential, 'PATCH', `/v1/tasks/${task.id}`, { state: 'working' },
          'task.start',
        );
        await agentRequest(receiverCredential, 'POST', `/v1/tasks/${task.id}/messages`, {
          parts: [{ text: `Synthetic result ${index}` }],
          sensitivity: 'internal',
          data_labels: ['synthetic_test'],
        }, 'message.create');
        const messages = await agentRequest(
          senderCredential, 'GET', `/v1/tasks/${task.id}/messages`, undefined,
          'message.list',
        );
        const context = await agentRequest(
          senderCredential, 'GET', `/v1/tasks/${task.id}/context`, undefined,
          'context.get',
        );
        await agentRequest(
          receiverCredential, 'PATCH', `/v1/tasks/${task.id}`, { state: 'completed' },
          'task.complete',
        );
        if (messages.data.length !== 1 || context.sources.length !== 2) {
          throw new Error('The completed flow returned an invalid message or context count.');
        }
        succeeded += 1;
      } catch (error) {
        if (errors.length < 20) {
          errors.push({ index, message: error.message, cause: error.cause?.code ?? null });
        }
      } finally {
        flowLatencies.push(performance.now() - flowStartedAt);
      }
    });
    const durationMs = performance.now() - startedAt;
    const rssAfter = process.memoryUsage().rss;
    const endpointMetrics = Object.fromEntries([...measurements.entries()].map(([label, metric]) => [
      label,
      { ...latencySummary(metric.durations), statuses: metric.statuses },
    ]));
    const totalRequests = [...measurements.values()]
      .reduce((total, metric) => total + metric.durations.length, 0);
    let dataFileBytes = 0;
    if (temporaryDirectory) dataFileBytes = (await stat(dataFile)).size;
    const summary = {
      configuration: config,
      result: {
        attempted_flows: config.tasks,
        successful_flows: succeeded,
        failed_flows: config.tasks - succeeded,
        total_requests: totalRequests,
        duration_ms: Number(durationMs.toFixed(2)),
        requests_per_second: Number((totalRequests / (durationMs / 1000)).toFixed(2)),
        flows_per_second: Number((succeeded / (durationMs / 1000)).toFixed(2)),
      },
      flow_latency: latencySummary(flowLatencies),
      endpoint_latency: endpointMetrics,
      resources: {
        rss_before_mb: Number((rssBefore / 1_048_576).toFixed(2)),
        rss_after_mb: Number((rssAfter / 1_048_576).toFixed(2)),
        rss_delta_mb: Number(((rssAfter - rssBefore) / 1_048_576).toFixed(2)),
        data_file_bytes: dataFileBytes,
      },
      errors,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (errors.length > 0) process.exitCode = 1;
  } finally {
    await new Promise((resolve) => {
      worker.once('exit', resolve);
      worker.postMessage({ type: 'stop' });
    });
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
