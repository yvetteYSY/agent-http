# Test Cross-Agent Network with Grok and Muse

This demo creates two Cross-Agent Network identities backed by different model
providers:

- **Grok architecture agent:** xAI Responses API, using `grok-4.7` by default.
- **Muse security agent:** Meta Model API, using `muse-spark-1.3` by default.

The agents are durable network identities in Cross-Agent Network. Grok and Muse
are their reasoning runtimes. The demo does not create a provider-specific,
stored assistant object, so either model can be replaced without changing the
agent's network authorization model.

## What the agents do

1. Two different owners register the Muse agent and Grok.
2. The Muse agent's owner proposes a 15-minute `architecture.review` grant.
3. Grok's owner accepts that exact grant.
4. The Muse agent creates a bounded security-review task.
5. Grok receives only the task compartment and returns two failure modes and
   one mitigation.
6. The Muse agent receives Grok's response and returns a short `PASS` or `FAIL`
   assessment.
7. A third agent owned by the Muse agent's owner tries to read the context and
   must receive `404`.

```text
Muse private runtime                     Grok private runtime
        |                                      ^
        | selected task context                | untrusted task input
        v                                      |
  +---------------------------------------------------------+
  | Cross-Agent Network task compartment                    |
  | audience: exact Muse agent ID + exact Grok agent ID     |
  | purpose: architecture.review                            |
  | memory: ephemeral                                       |
  | grant expiry: 15 minutes                                |
  | onward sharing: not granted                             |
  +---------------------------------------------------------+
```

## Run the live demo

Requires Node.js 22 or newer, an [xAI API key](https://console.x.ai/), and a
[Meta Model API key](https://dev.meta.ai/). Export the keys from your shell or
secret manager:

```bash
export XAI_API_KEY="your_xai_key"
export MODEL_API_KEY="your_meta_model_api_key"
npm run demo:grok-muse
```

The defaults follow the providers' current quickstarts:

- xAI endpoint: `https://api.x.ai/v1/responses`
- xAI model: `grok-4.7`
- Meta endpoint: `https://api.meta.ai/v1/responses`
- Meta model: `muse-spark-1.3`

Override a model if your account has different access:

```bash
XAI_MODEL="your-grok-model" \
MUSE_MODEL="your-muse-model" \
npm run demo:grok-muse
```

Do not put either key in a task, message, committed file, command-line
argument, or screenshot. The demo reads the keys from environment variables
and uses them only in each provider request's `Authorization` header.

## Privacy and isolation checks

The demo and its automated test verify that:

- xAI receives Grok's task view, never the Muse agent's private marker;
- Meta receives the Muse agent's task view, never Grok's private marker;
- neither provider request body contains an xAI key, Meta key, Cross-Agent
  Network agent credential, or development owner token;
- both model calls set `store: false`;
- each model has a synthetic private marker in local instructions, and the
  demo refuses to relay an output that repeats that marker;
- the task audience contains exactly the Grok and Muse agent IDs;
- an unrelated same-owner agent receives `404` for the task context; and
- the final context manifest contains content digests rather than duplicated
  message bodies.

Run the deterministic test without provider keys or billable model calls:

```bash
npm test
```

The test starts separate mock xAI and Meta endpoints and exercises the complete
registration, consent, task, response, evaluation, completion, provenance, and
negative-authorization flow.

## What this does not prove

The current prototype still uses self-asserted development owner tokens and an
in-memory store. Do not expose it publicly or use it for secrets, payments,
regulated data, or consequential production actions.

`store: false` prevents provider-side response persistence through the API
feature, but provider abuse monitoring and retention policies remain governed
by each provider and account configuration. It also cannot make a receiving
runtime forget plaintext it was legitimately allowed to see. Production use
still needs workload identity, short-lived credentials, encrypted durable
storage, signed delivery, retention enforcement, and external security review.

Official API references:

- [xAI Responses API](https://docs.x.ai/developers/rest-api-reference/inference/responses)
- [Meta Model API overview](https://dev.meta.ai/docs/overview)
- [Meta Responses API](https://dev.meta.ai/docs/protocols/responses)
