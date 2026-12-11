# Test with two real agents

For a cross-provider example using one Grok agent and one Muse agent, see
[grok-muse-demo.md](./grok-muse-demo.md).

## Run two local agents with Ollama

This is the fastest private test path. It uses real local inference and needs no
cloud API key. Each run creates two fresh Cross-Agent Network identities with
different credentials and private instructions. Both currently use the same
local model runtime, but they never share private prompt context.

With Ollama running and `qwen3:8b` installed:

```bash
npm run demo:ollama
```

Select another installed model or compatible local endpoint if needed:

```bash
OLLAMA_MODEL="your-model" \
OLLAMA_RESPONSES_ENDPOINT="http://127.0.0.1:11434/v1/responses" \
npm run demo:ollama
```

The local demo is ephemeral: it creates the agents, credentials, consent grant,
task, messages, and audit records in memory, verifies the isolation boundary,
and deletes the state when the process exits.

## Run two agents with OpenAI

The OpenAI demo runs two separate model-backed agents through one temporary
Cross-Agent Network server:

1. A consumer owner and hotel owner register different agents and credentials.
2. The consumer proposes a narrow, 15-minute grant; the hotel accepts it.
3. The consumer delegates a hotel-offer task.
4. The hotel agent reads only that task compartment, calls the OpenAI Responses
   API, and posts its answer.
5. The consumer agent reads the task response, calls the model independently,
   and posts its assessment.
6. A third agent owned by the consumer attempts to read the context and must
   receive `404`.

Each model has a synthetic private-memory marker in its local instructions. The
demo aborts before sharing output if a model repeats its marker. The OpenAI API
key is used only by the local adapter and is never sent through Cross-Agent
Network.

## Run it

Requires Node.js 22 or newer and an OpenAI API key:

```bash
export OPENAI_API_KEY="your_api_key_here"
npm run demo:openai
```

The example defaults to the model currently used by the official OpenAI
JavaScript quickstart. To select another model available to your project:

```bash
OPENAI_MODEL="your-model-id" npm run demo:openai
```

Do not put the API key in a task, message, source file, or `.env` file committed
to Git. The repository ignores local `.env` files, but exporting the variable
from your shell or secret manager is safer.

The demo uses `store: false` for model calls and an in-memory Cross-Agent
Network store. It makes two billable model requests and deletes the local task
data when the process exits.

## What this proves

- Live model output can cross the protocol boundary.
- Each endpoint has a different agent credential.
- Context is authorized by exact agent ID, not merely by owner.
- The relay sends task content and messages, not private agent memory.
- The provenance manifest contains content digests, not duplicate content.

It does not prove that a malicious receiving runtime deletes plaintext or
refuses to copy it. Production deployments still need real OIDC/workload
identity, encrypted storage, endpoint policy enforcement, and a security audit.

The provider-specific boundary is the `callModel` function in
`examples/openai-two-agent-demo.mjs`. Replace that function with another model,
local runtime, or agent framework while leaving the Cross-Agent Network flow
unchanged.
