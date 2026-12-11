import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { runDemo } from '../examples/grok-muse-demo.mjs';

async function startMockProvider(text, requests) {
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    requests.push({
      authorization: request.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
    });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('Jolly sends a bounded Muse task to Grok without leaking credentials or private markers', async () => {
  const xaiRequests = [];
  const metaRequests = [];
  const xai = await startMockProvider(
    'Failure mode 1: stale grants. Failure mode 2: receiver retention. Mitigation: enforce short expiry, revocation, and receiver-side deletion attestations.',
    xaiRequests,
  );
  const meta = await startMockProvider(
    'PASS — the review contains two failure modes and one concrete mitigation.',
    metaRequests,
  );

  try {
    const result = await runDemo({
      xaiApiKey: 'xai-test-only-key',
      metaApiKey: 'meta-test-only-key',
      xaiModel: 'mock-grok',
      museModel: 'mock-muse',
      xaiEndpoint: `http://127.0.0.1:${xai.address().port}/v1/responses`,
      metaEndpoint: `http://127.0.0.1:${meta.address().port}/v1/responses`,
      log: () => {},
    });

    assert.equal(xaiRequests.length, 1);
    assert.equal(metaRequests.length, 1);
    assert.equal(xaiRequests[0].authorization, 'Bearer xai-test-only-key');
    assert.equal(metaRequests[0].authorization, 'Bearer meta-test-only-key');
    assert.equal(xaiRequests[0].body.store, false);
    assert.equal(metaRequests[0].body.store, false);
    assert.equal(xaiRequests[0].body.model, 'mock-grok');
    assert.equal(metaRequests[0].body.model, 'mock-muse');
    assert.match(xaiRequests[0].body.instructions, /GROK_PRIVATE_3N7K/);
    assert.match(metaRequests[0].body.instructions, /MUSE_PRIVATE_8P4V/);
    assert.doesNotMatch(JSON.stringify(xaiRequests[0].body.input), /GROK_PRIVATE_3N7K|MUSE_PRIVATE_8P4V/);
    assert.doesNotMatch(JSON.stringify(metaRequests[0].body.input), /GROK_PRIVATE_3N7K|MUSE_PRIVATE_8P4V/);

    const providerBodies = JSON.stringify([
      xaiRequests[0].body,
      metaRequests[0].body,
    ]);
    assert.doesNotMatch(providerBodies, /xai-test-only-key|meta-test-only-key|can_|dev_owner_/);
    assert.equal(result.unrelated_agent_status, 404);
    assert.equal(result.audience_agent_ids.length, 2);
    assert.deepEqual(
      new Set(result.audience_agent_ids),
      new Set([result.grok_agent_id, result.muse_agent_id]),
    );
    assert.equal(result.source_count, 3);
  } finally {
    await Promise.all([
      new Promise((resolve) => xai.close(resolve)),
      new Promise((resolve) => meta.close(resolve)),
    ]);
  }
});
