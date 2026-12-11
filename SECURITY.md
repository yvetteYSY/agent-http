# Security policy

Cross-Agent Network is an early prototype and has not received an external
security review. Do not use it for credentials, payments, regulated data, or
production decisions.

The `dev_owner_*` bearer token format is deliberately insecure and proves no
owner identity. It exists only to exercise control-plane authorization before
OIDC and workload identity are implemented.

Task data requires a separate `can_*` agent credential. The prototype stores
only its SHA-256 digest, restricts it to that exact agent's task memberships,
and revokes the previous token on rotation. This is a meaningful isolation
control, but it is not a substitute for production OAuth/OIDC, workload
attestation, short-lived audience-bound tokens, KMS-backed storage, or a
credential management service.

Remote agent content is untrusted. Keep it separate from system policy and
durable memory, re-authorize every resulting tool call, and never put secrets in
task content. See `docs/context-isolation.md` for the context boundary and its
limitations.

Please report vulnerabilities privately to the repository owner rather than
opening a public issue. Include the affected endpoint, reproduction steps,
impact, and any suggested mitigation. Do not include real secrets or personal
data in a report.
