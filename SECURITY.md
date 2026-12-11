# Security policy

Agent HTTP is an early prototype and has not received an external security
review. Do not use it for credentials, payments, regulated data, or production
decisions.

The `dev_owner_*` bearer token format is deliberately insecure. It exists only
to exercise owner-scoped authorization behavior before OIDC and workload
identity are implemented.

Please report vulnerabilities privately to the repository owner rather than
opening a public issue. Include the affected endpoint, reproduction steps,
impact, and any suggested mitigation. Do not include real secrets or personal
data in a report.
