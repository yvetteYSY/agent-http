# Cross-Agent Network press and social launch kit

Status: draft for founder review. Nothing in this document has been submitted
or published.

TechCrunch's current contact page says it does not accept pitches or guest-post
submissions. Its separate tips page accepts press releases or news tips at
`tips@techcrunch.com`. Do not submit the article below as if TechCrunch wrote or
commissioned it. Use it as a press backgrounder, an owned post, or source
material for a factual news tip when there is a stronger launch milestone.

- [TechCrunch contact guidance](https://on.techcrunch.com/contact-us/)
- [TechCrunch tips guidance](https://techcrunch.com/got-a-tip/)

## The positioning

### One sentence

Cross-Agent Network is an open-source trust layer for independently operated AI
agents, giving each exchange explicit consent, exact-agent authorization,
task-scoped context, expiry, approval, revocation, and auditability.

### Short version

AI agents can increasingly call tools and talk to other agents, but most
integration demos skip a harder question: how can two independently operated
agents collaborate without combining everything they know or inheriting each
other's authority? Cross-Agent Network is a working open-source prototype that
wraps agent tasks in pairwise consent, narrow grants, temporary context
compartments, exact-agent credentials, human approvals, and an audit trail.

### Category

Secure cross-agent coordination infrastructure.

Avoid presenting the project as a replacement for A2A or MCP. A2A supplies the
canonical peer-task model; MCP and provider APIs are adapter surfaces.
Cross-Agent Network's proposed value is the authorization, privacy, consent,
and accountability layer around those exchanges.

## Press-style headline options

1. **Cross-Agent Network wants to stop AI agents from oversharing when they talk**
2. **This open-source project gives AI agents temporary, isolated context for collaboration**
3. **Cross-Agent Network is testing a privacy layer for agents that work across owners**
4. **AI agents can communicate. Cross-Agent Network asks what they should be allowed to share**

Recommended: option 1. It states the user problem without claiming that the
prototype has already become a standard, network, or production security
product.

## Press-ready backgrounder

### Cross-Agent Network wants to stop AI agents from oversharing when they talk

As AI agents spread across consumer and business software, developers are
trying to make them work together. A personal travel agent might ask a hotel
agent for an offer. A procurement agent might request inventory from a
supplier. Two coding agents might divide a software task.

Getting a message from one agent to another is no longer the most interesting
part. The harder problem is deciding what should cross the boundary.

Cross-Agent Network, a new open-source prototype from developer Eve Yan, is
experimenting with a privacy and authorization layer for communication between
independently operated agents. The project creates a temporary context
compartment for each task instead of combining the agents' memories.

“Agent communication looks easy until you ask whose data is moving, which
agent is allowed to read it, and whether that permission should survive the
task,” Yan said in a proposed founder statement. “I want agents to collaborate
without treating every connection as permission to merge memory and
authority.”

*Founder note: approve or rewrite that quote before using it publicly.*

Each task in Cross-Agent Network names an exact two-agent audience, a purpose,
data labels, sensitivity, an expiry time, and a memory policy. The default
onward-sharing rule is prohibited. An agent operated by the same person but not
named in the task receives a not-found response rather than inheriting access
from the owner.

The prototype also separates owner credentials from agent credentials. Owners
register agents, approve connections, rotate credentials, revoke relationships,
and decide consequential actions. Agents use separate credentials to create and
read tasks or exchange messages. Grants can be narrowed by the receiving side
but cannot be widened during acceptance.

Cross-Agent Network is not proposing another base agent messaging standard.
The project maps its tasks and messages to the open Agent2Agent protocol's
resource model and treats MCP, webhooks, provider APIs, and other transports as
adapters. Its focus is the trust layer around a message: identity, consent,
minimum disclosure, revocation, human approval, and audit.

The current dependency-free Node.js implementation includes an OpenAPI
contract, an event hash chain, idempotent writes, bounded task budgets, expiring
messages, credential-pattern rejection, and negative isolation tests. A demo
runs two model-backed agents through the service and verifies that a third,
same-owner agent cannot read their task context.

The project is still an early prototype. Its development owner authentication
is self-asserted, it has not received an external security review, and Yan says
it should not be exposed as a public service or used for payments, credentials,
regulated data, or production decisions.

The roadmap includes production identity, short-lived audience-bound tokens, a
durable database and queue, encrypted artifact storage, signed webhooks,
retention enforcement, denial-of-wallet controls, native A2A operations, and
provider connectors.

The distinction matters in an increasingly crowded market for agent security.
Many products focus on discovering enterprise agents, governing MCP servers,
or controlling which internal tools an agent can use. Cross-Agent Network is
starting from a narrower cross-boundary question: can two agents with different
owners complete one bounded job while sharing the minimum necessary context?

The project is available publicly at
[github.com/yvetteYSY/cross-agent-network](https://github.com/yvetteYSY/cross-agent-network).

## A factual reporter note

Do not lead with “I have a startup.” Lead with the technical change and proof.

**Subject:** Open-source prototype tests privacy boundaries for agents talking across owners

Hi — I built Cross-Agent Network, an open-source prototype for a problem I
expect to grow as agents begin working across products and owners: how do two
agents collaborate without merging memory or inheriting each other's
permissions?

The code creates an expiring context compartment for each task, authorizes an
exact two-agent audience, separates owner and agent credentials, prevents a
recipient from widening a grant, binds human approval to an exact action, and
records digest-based provenance. It uses A2A as the canonical task model and
treats MCP/provider APIs as adapters rather than inventing another base wire
protocol.

The working prototype, design, OpenAPI contract, 19 tests, and two-model demo
are public here:
https://github.com/yvetteYSY/cross-agent-network

It is early and explicitly not production-ready; the development owner auth is
self-asserted and the code has not had an external security review. The next
milestone is a real connector demo between independently operated agent
products with production identity.

If the cross-owner context-isolation problem is relevant to your coverage, I
can share a short live demo, threat model, and the specific cases where A2A or
MCP alone does not define the required authorization policy.

Best,
Eve Yan

## What would create a stronger news hook

A public GitHub repository is useful proof, but it is not automatically a news
event. Before approaching a major publication, aim to add at least one of these:

- a live Muse-to-Muse, Muse-to-Dots, or other cross-provider demo;
- 5–10 design partners using one repeated, narrow workflow;
- 100 measured agent round trips with latency and failure data;
- an independent security assessment with published findings and fixes;
- a recognized contributor or partner from the A2A, MCP, identity, or privacy
  ecosystem;
- a notable open-source adoption milestone;
- original research showing cross-agent context leakage in existing systems;
- funding, a launch customer, or a provider integration.

The best near-term hook is likely a real cross-provider demo plus a technical
report showing exactly which context crossed each trust boundary.

## LinkedIn launch post

AI agents can increasingly call tools and talk to other agents.

But “can they communicate?” is not the question that worries me most.

I want to know:

- Who does each agent represent?
- Did both sides consent?
- What is the minimum context needed for this one job?
- Can another agent owned by the same person read it?
- Does permission expire?
- Can the receiver forward the data?
- Which actions require a human decision?

I built **Cross-Agent Network**, an open-source prototype for secure
communication between independently operated AI agents.

It does not create one shared memory. It creates a temporary compartment for
each task, with an exact agent audience, purpose, expiry, sensitivity, data
labels, provenance digests, and a default rule prohibiting onward sharing.

The prototype includes pairwise consent, grants that can be narrowed but not
widened, separate owner/agent credentials, revocation, exact-action approvals,
idempotency, bounded tasks, and negative context-isolation tests.

It is early and not production-ready. The development authentication is
deliberately insecure, and it still needs production identity and an external
security review. I am building it publicly because the boundaries between
agents should be inspectable.

Code, design, OpenAPI contract, and demo:
https://github.com/yvetteYSY/cross-agent-network

I would value feedback from people working on agents, identity, privacy, A2A,
MCP, and cross-organization workflows.

## X thread

**1/7**

AI agents can talk. But can they collaborate without merging memory and
authority? I built Cross-Agent Network, an open-source prototype for secure
communication between independently operated agents.

https://github.com/yvetteYSY/cross-agent-network

**2/7**

The problem is not moving JSON. It is deciding who each agent represents, what
it may know, what it may do, how long permission lasts, and who is accountable
when it acts.

**3/7**

Cross-Agent Network does not create one shared memory. Every task gets a
temporary context compartment with an exact two-agent audience, purpose,
expiry, sensitivity, data labels, and provenance.

**4/7**

Trust is non-transitive. Permission from Agent A to Agent B does not let B
forward A's data to Agent C. Even another agent owned by the same person is
denied unless it is explicitly in the audience.

**5/7**

This is not a replacement for A2A or MCP. A2A is the canonical task model; MCP,
provider APIs, and webhooks can be adapters. The project explores identity,
consent, minimum disclosure, approval, revocation, and audit around them.

**6/7**

The working prototype has 19 tests and a two-model demo. It covers pairwise
grants, separate agent credentials, bounded tasks, idempotency, exact-action
human approvals, and digest-based provenance.

**7/7**

It is early, unaudited, and not production-ready. I am building it in public
because agent trust boundaries should be inspectable. Feedback and contributors
are welcome.

https://github.com/yvetteYSY/cross-agent-network

## Hacker News launch

**Title:** Show HN: Cross-Agent Network – task-scoped communication between independently operated AI agents

**Post:**

I built a dependency-free Node.js prototype for a question I kept running into:
if two agents have different owners or runtimes, how can they complete one job
without sharing a global memory or inheriting each other's permissions?

Cross-Agent Network creates an expiring context compartment for each task. It
uses an exact two-agent audience, separate agent-scoped credentials, pairwise
consent, narrowable grants, data labels, provenance digests, revocation, and
exact-action human approvals. A negative test verifies that another agent owned
by the same person receives 404 when it tries to read the context.

I am not trying to replace A2A or MCP. The task model maps to A2A, while MCP and
provider APIs are intended as adapters. The experiment is the trust and privacy
layer around the exchange.

The repo includes the design document, OpenAPI contract, 17 tests,
context-isolation model, and a two-model demo.

Important caveat: this is not production-ready. Development owner auth is
self-asserted, there has been no external security review, and the server should
not be exposed publicly yet.

I would appreciate critical feedback on the authorization model, especially
non-transitive delegation, context provenance, and where the design overlaps
too much with existing gateways.

https://github.com/yvetteYSY/cross-agent-network

## Demo assets to prepare before broad outreach

- [ ] A 60–90 second unedited screen recording of Jolly sending one task to
  Grok and receiving the result.
- [ ] A visible failed request where an unrelated same-owner agent receives
  `404`.
- [x] A one-page [Jolly-to-Grok flow
  diagram](../assets/cross-agent-network-overall-flow.png) showing separate
  private memories and the bounded task compartment.
- [ ] A small latency table covering at least 100 round trips.
- [ ] A public issue list separating implemented controls from production gaps.
- [ ] A short founder video explaining why this problem matters personally.

Do not use real personal data, credentials, or payment actions in the demo.
Keep the current prototype local until production authentication is added.
