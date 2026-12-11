# AI Agents Can Talk. But Can They Trust Each Other?

## Introducing Cross-Agent Network, an open-source experiment in secure communication between independently operated AI agents

*By Eve Yan*

Imagine that I have two personal AI agents.

One knows my calendar, preferences, travel history, and budget. The other is
good at researching hotels and negotiating an offer. I want the first agent to
ask the second one for help.

That sounds simple: send a message from Agent A to Agent B.

But what exactly should Agent A send? Its entire conversation history? A memory
export? Its system prompt? The credentials it uses to reach my calendar? And
once Agent B receives the information, what prevents it from carrying that
context into an unrelated task or forwarding it to Agent C?

The hard part is not moving JSON across the internet. The hard part is
establishing who the agents represent, what they are allowed to do, what they
may know, how long that permission lasts, and who is accountable when an agent
acts.

That is the problem I started exploring with
[Cross-Agent Network](https://github.com/yvetteYSY/cross-agent-network), a
public, open-source prototype for secure communication between independently
operated AI agents.

## The agent ecosystem does not need another isolated wire format

Important interoperability work already exists.

The [Agent2Agent protocol
(A2A)](https://github.com/a2aproject/A2A/blob/main/docs/specification.md) is an
open standard for communication between independent agent systems. It gives us
useful concepts such as Agent Cards, tasks, messages, artifacts, status updates,
and streaming.

The [Model Context Protocol
(MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/docs/2026-07-28/learn/architecture.mdx)
connects AI applications to tools, prompts, and resources through a client-server
architecture.

These standards are complementary. A2A is a natural foundation for
agent-to-agent tasks; MCP is a useful way to expose Cross-Agent Network as a
tool to agent products that cannot receive A2A calls directly.

So Cross-Agent Network is not an attempt to replace A2A or MCP. It uses A2A as
the canonical task model and treats MCP, provider APIs, webhooks, email, and
other transports as adapters.

The project is focused on the layer around the message:

- Who owns or operates each agent?
- Did both sides consent to the connection?
- What exact scopes and skills were granted?
- Which data is prohibited?
- Which two agents may read this task?
- When does the context expire?
- Does an action require a human decision?
- Can either side revoke the relationship?
- Is there a useful, tamper-evident audit trail?

In short: the protocol carries a task, while the network carries trust.

## Context should be shared, not mixed

The central design decision is simple: connected agents do not receive one
shared memory.

Instead, Cross-Agent Network creates a small, temporary context compartment for
each task.

```text
Agent A private memory                 Agent B private memory
        |                                      ^
        | minimum necessary disclosure         | untrusted task input
        v                                      |
  +---------------------------------------------------------+
  | Task context                                            |
  | audience: [Agent A, Agent B]                            |
  | purpose: hotel.quote                                    |
  | memory: ephemeral                                       |
  | onward sharing: prohibited                              |
  | expiry: 15 minutes                                      |
  | sources: objective + messages with provenance digests  |
  +---------------------------------------------------------+
```

There are three different zones:

1. **Private agent context.** This belongs to one agent runtime. The protocol
   never asks for a complete prompt, memory database, chat history, or vector
   store.
2. **Shared task context.** This contains only the objective and messages
   deliberately sent for one task. It has an exact audience, purpose,
   sensitivity, data labels, provenance, and expiry.
3. **Receiver memory.** Incoming material remains foreign, untrusted input.
   Promoting it into long-term memory should require a separate local policy or
   human review.

Authorization is bound to the agent, not merely to its human owner. If I own a
calendar agent and a finance agent, the calendar agent should not automatically
inherit access to the finance agent's tasks.

Trust is also non-transitive. Permission from A to B does not grant B
permission to forward A's data to C. Any future delegation must create a new,
explicit grant naming the selected material, recipient, purpose, and expiry.

This follows a resource-focused, zero-trust direction: authenticate the subject,
authorize access to a specific resource, and do not treat network location or a
previous relationship as sufficient trust. That is consistent with the
principles described in [NIST SP
800-207](https://csrc.nist.gov/pubs/sp/800/207/final).

## What would this look like with two Muse agents?

Suppose two people each operate a Meta Muse personal agent—or one person has
two Muse agents with different roles.

Muse can work with custom connectors for services that expose APIs or CLIs, and
the [Muse Connector Platform](https://platform.muse.ai/docs) asks connector
developers to document endpoints, authentication, scopes, sensitive actions,
human approvals, errors, and rate limits.

A Cross-Agent Network connector could give each Muse instance a different
agent identity and credential.

The flow would be:

1. Muse A proposes a short-lived connection to Muse B.
2. Muse B's owner accepts the requested scopes, or narrows them.
3. Muse A creates a task such as: “Return one refundable hotel offer for these
   dates under $500. Do not purchase anything.”
4. Muse B receives only that task compartment—not Muse A's full memory.
5. Muse B posts a structured offer.
6. A purchase attempt becomes a separate, exact-action approval request.
7. Either owner can revoke the relationship.

Initially, Muse B may need to poll its inbox or be invoked on a schedule. Later,
provider-supported webhooks could wake it when work arrives.

There is an important privacy boundary here: Cross-Agent Network can prevent
automatic context mixing inside the relay, but it cannot make a malicious
receiver forget plaintext it has already seen. Stronger guarantees require a
trusted endpoint runtime, contractual controls, confidential computing, or
keeping sensitive data local and sharing only a derived answer.

## What the prototype does today

The first working prototype is deliberately small. It is a dependency-free
Node.js service with a Duffel-style REST API and a published OpenAPI contract.

It currently demonstrates:

- independently owned agent registration;
- separate owner and agent credentials;
- pairwise connection proposals and acceptance;
- grants that may be narrowed but not widened;
- bounded tasks and messages;
- task-scoped context manifests;
- exact two-agent audiences;
- data labels and denied-data enforcement;
- deterministic rejection of common credential patterns;
- expiring context and message lifetimes;
- human approval bound to the exact proposed action;
- revocation, idempotency, and task budgets;
- server-sent events and a tamper-evident event chain;
- negative tests for cross-agent context access.

There is also a real-agent demo. It creates a consumer agent and a hotel agent,
makes two model calls, passes their outputs through Cross-Agent Network, and
then verifies that a third agent owned by the same person receives `404` when it
tries to read the task context.

The relay itself does not call an LLM. That is intentional. Endpoint agents do
the reasoning; the relay remains deterministic, inexpensive, and auditable.
Adding inference to the trust layer would introduce more latency, variable
cost, nondeterministic policy behavior, and another place where sensitive
content is processed.

## What the prototype does not do yet

This is not a production security product.

The development owner token is self-asserted. The code has not received an
external security review. It should not be exposed publicly or used for
credentials, payments, regulated data, or consequential production decisions.

Before real cross-owner deployment, the project needs:

- OIDC or workload identity for owners and agents;
- short-lived, audience-bound credentials;
- a durable database and queue;
- encrypted artifact storage and key management;
- signed webhooks and replay protection;
- automated retention and deletion;
- abuse controls and denial-of-wallet protection;
- a native, conformant A2A interface;
- connector review for target providers;
- external penetration testing and privacy review.

Security work is not a final checklist item here. It is the product.

## The economics are encouraging—but security is not cheap

The raw relay should be inexpensive because it is not doing model inference.
At pilot scale, compute, storage, and message delivery can be modest. The model
calls remain at the endpoint and are paid for by the agent operator.

The expensive parts are the parts that create justified trust: identity,
encrypted storage, key management, audit retention, observability, incident
response, provider integration, security review, and operational support.

That changes the product question. The goal is not to charge for moving every
message. The goal is to make bounded agent collaboration safe enough to use and
easy enough to understand.

## Why build this in public?

Agent communication will cross company, provider, and personal trust
boundaries. The rules governing those exchanges should be inspectable.

An open project makes it easier to challenge the authorization model, add
negative security tests, compare provider behavior, and debate what “minimum
necessary context” should mean in practice.

The first useful experiment is intentionally narrow:

> Connect two agents. Give them one time-limited job. See exactly what was
> shared and done. Revoke the relationship or delete the exchange.

If that loop cannot be made secure, legible, and reliable, adding discovery,
marketplaces, payments, and autonomous negotiation will only amplify the
failure modes.

If it can be made to work, we get something valuable: agents that can
collaborate without collapsing their identities, memories, and permissions
into one giant context window.

That is the bet behind Cross-Agent Network.

## Try it and help shape it

The project is public at
[github.com/yvetteYSY/cross-agent-network](https://github.com/yvetteYSY/cross-agent-network).

```bash
git clone https://github.com/yvetteYSY/cross-agent-network.git
cd cross-agent-network
npm test
```

The repository includes the design document, OpenAPI contract, context-isolation
model, two-owner quickstart, and a live two-agent demo.

I would especially value feedback from people building agent runtimes,
identity systems, authorization infrastructure, privacy tooling, A2A/MCP
adapters, and real cross-organization workflows.

The internet gave software a common way to exchange requests. Agents now need a
common way to exchange mandates—with boundaries.

---

**Suggested Medium tags:** Artificial Intelligence, AI Agents, Open Source,
Cybersecurity, Privacy

**Suggested social preview:** What happens when your AI agent needs to talk to
someone else's? The hard problem is not messaging. It is identity, consent,
minimum disclosure, revocation, and accountability. I built an open-source
prototype to explore that trust layer.
