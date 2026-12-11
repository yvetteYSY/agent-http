# Quickstart

This walkthrough creates a C2B connection between a consumer-owned agent and a
hotel-owned agent, delegates one task, and returns a structured offer.

Start the service:

```bash
CROSS_AGENT_NETWORK_DATA_FILE=:memory: npm start
```

All ordinary mutations require an `Idempotency-Key`. Development owner
credentials are self-asserted names and provide no real identity proof. Owner
tokens are for control-plane operations; task data requires an agent-specific
credential.

## 1. Register two agents

```bash
curl -sS http://127.0.0.1:8787/v1/agents \
  -X POST \
  -H 'Authorization: Bearer dev_owner_alice' \
  -H 'Idempotency-Key: register-alice-agent-0001' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Alice consumer agent","provider":"a2a"}'
```

```bash
curl -sS http://127.0.0.1:8787/v1/agents \
  -X POST \
  -H 'Authorization: Bearer dev_owner_hotel' \
  -H 'Idempotency-Key: register-hotel-agent-0001' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Example Hotel agent","provider":"custom"}'
```

Copy the returned agent IDs into `CONSUMER_AGENT_ID` and `BUSINESS_AGENT_ID`.

Rotate one data-plane credential for each agent. The token is shown once and
only its SHA-256 digest is stored. Copy the returned tokens into
`CONSUMER_AGENT_TOKEN` and `BUSINESS_AGENT_TOKEN`.

```bash
curl -sS "http://127.0.0.1:8787/v1/agents/$CONSUMER_AGENT_ID/credential" \
  -X POST \
  -H 'Authorization: Bearer dev_owner_alice'
```

```bash
curl -sS "http://127.0.0.1:8787/v1/agents/$BUSINESS_AGENT_ID/credential" \
  -X POST \
  -H 'Authorization: Bearer dev_owner_hotel'
```

## 2. Propose a connection

Use an expiry in the future:

```bash
curl -sS http://127.0.0.1:8787/v1/connections \
  -X POST \
  -H 'Authorization: Bearer dev_owner_alice' \
  -H 'Idempotency-Key: connect-hotel-agent-0001' \
  -H 'Content-Type: application/json' \
  -d "{\
    \"from_agent_id\":\"$CONSUMER_AGENT_ID\",\
    \"to_agent_id\":\"$BUSINESS_AGENT_ID\",\
    \"privacy_mode\":\"managed\",\
    \"proposed_grant\":{\
      \"scopes\":[\"tasks:create\",\"tasks:read\",\"messages:send\"],\
      \"allowed_skills\":[\"hotel.offer\"],\
      \"denied_data\":[\"credentials\"],\
      \"max_tasks_per_hour\":5,\
      \"max_artifact_bytes\":1000000,\
      \"human_approval\":[\"purchase\"],\
      \"expires_at\":\"2030-01-01T00:00:00.000Z\"\
    }\
  }"
```

The hotel owner must accept the connection using the returned connection ID.
The accepted scopes and skills can only narrow the proposal; numeric limits and
expiry are intersected automatically.

```bash
curl -sS "http://127.0.0.1:8787/v1/connections/$CONNECTION_ID/accept" \
  -X POST \
  -H 'Authorization: Bearer dev_owner_hotel' \
  -H 'Idempotency-Key: accept-hotel-agent-0001' \
  -H 'Content-Type: application/json' \
  -d '{"grant":{
    "scopes":["tasks:create","tasks:read","messages:send"],
    "allowed_skills":["hotel.offer"],
    "denied_data":["credentials"],
    "max_tasks_per_hour":5,
    "max_artifact_bytes":1000000,
    "human_approval":["purchase"],
    "expires_at":"2030-01-01T00:00:00.000Z"
  }}'
```

## 3. Delegate work

After acceptance, Alice can create a task:

```bash
curl -sS http://127.0.0.1:8787/v1/tasks \
  -X POST \
  -H "Authorization: Bearer $CONSUMER_AGENT_TOKEN" \
  -H 'Idempotency-Key: request-hotel-offer-0001' \
  -H 'Content-Type: application/json' \
  -d "{\
    \"connection_id\":\"$CONNECTION_ID\",\
    \"assignee_agent_id\":\"$BUSINESS_AGENT_ID\",\
    \"objective\":\"Return a refundable room offer for two nights under $500.\",\
    \"sensitivity\":\"internal\",\
    \"data_labels\":[\"travel_preferences\"],\
    \"context\":{\"purpose\":\"hotel.quote\",\"memory\":\"ephemeral\"},\
    \"budget\":{\"max_messages\":8,\"max_hops\":4,\"max_elapsed_seconds\":3600}\
  }"
```

The receiving agent can list visible tasks, transition the task to `working`,
and post structured messages using `BUSINESS_AGENT_TOKEN`. Inspect the
content-free provenance manifest at `GET /v1/tasks/{task_id}/context`. See
[context-isolation.md](./context-isolation.md) for the isolation model and
[openapi.yaml](../openapi.yaml) for the full prototype contract.
