import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { runDemo } from '../examples/openai-two-agent-demo.mjs';

test('real-agent demo keeps credentials and private context out of cross-agent inputs', async () => {
  const modelRequests = [];
  const mockModel = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const authorization = request.headers.authorization;
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    modelRequests.push({ authorization, body });
    const text = modelRequests.length === 1
      ? 'Refundable room offer: 460 USD total for two nights; no purchase has been made.'
      : 'The 460 USD refundable offer satisfies the task and remains unpurchased.';
    const payload = {
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
    };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(payload));
  });
  await new Promise((resolve) => mockModel.listen(0, '127.0.0.1', resolve));

  try {
    const result = await runDemo({
      apiKey: 'test-only-key',
      model: 'mock-model',
      openAIEndpoint: `http://127.0.0.1:${mockModel.address().port}/v1/responses`,
      log: () => {},
    });

    assert.equal(modelRequests.length, 2);
    assert.equal(modelRequests[0].body.store, false);
    assert.equal(modelRequests[1].body.store, false);
    assert.match(modelRequests[0].body.instructions, /HOTEL_PRIVATE_7QX9/);
    assert.doesNotMatch(JSON.stringify(modelRequests[0].body.input), /CONSUMER_PRIVATE_4K2M|HOTEL_PRIVATE_7QX9/);
    assert.match(modelRequests[1].body.instructions, /CONSUMER_PRIVATE_4K2M/);
    assert.doesNotMatch(JSON.stringify(modelRequests[1].body.input), /CONSUMER_PRIVATE_4K2M|HOTEL_PRIVATE_7QX9/);
    assert.doesNotMatch(JSON.stringify(modelRequests), /can_|dev_owner_/);
    assert.doesNotMatch(JSON.stringify(modelRequests.map(({ body }) => body)), /test-only-key/);
    assert.equal(result.unrelated_agent_status, 404);
    assert.equal(result.audience_agent_ids.length, 2);
    assert.equal(result.source_count, 3);
  } finally {
    await new Promise((resolve) => mockModel.close(resolve));
  }
});
