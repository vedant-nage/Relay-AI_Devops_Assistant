# Backend deployment hardening

## Workspace boundary

Personal workspaces are scoped by the authenticated account. A shared
workspace is an explicit delegation into an owner's existing workspace, not
a separate organization. Viewer and analyst access remains allowlisted by
method and route; only the owner can create and approve remediation.
Provider reads in a shared workspace recheck the caller session, membership
revision, owner credential version, and connection revision before use.
The response is also subject to the existing fresh authorization checks.
An in-flight external request cannot be recalled once sent.

## Direct Docker and Kubernetes connections

The existing `DOCKER_ORIGINS` and `KUBE_ORIGINS` exact HTTPS origin lists
remain mandatory. Relay resolves IPv4 addresses on each connection, checks
every answer, pins the selected address for the actual TLS request, validates
the certificate for the configured origin, and does not follow redirects.
IPv6, loopback, link-local, cloud metadata/platform, multicast, and other
special-use destinations are blocked. Private RFC1918 targets require an
additional **exact IP per exact origin** operator configuration, for example:

```dotenv
KUBE_ORIGINS=https://cluster.example.org:6443
RELAY_PROVIDER_PRIVATE_IPS={"https://cluster.example.org:6443":["10.0.0.20"]}
```

Do not allow database, Relay, metadata, administrative, or generic proxy
endpoints. A private provider whose address changes must be reviewed and
updated by the operator. Local development only can set
`RELAY_ALLOW_LOCAL_PROVIDER=true` for an explicitly allowlisted literal
`127.0.0.1` HTTPS origin; it is disabled with PUBLIC_ORIGIN or non-loopback
BIND, and is not passed into the Compose deployment. Use the existing
read-only paired connector when direct HTTPS cannot meet the policy.

This is application-layer protection, not an egress firewall or a guarantee
against an operator allowlisting an unsafe service. Restrict network egress
and provider permissions in the actual deployment. Application health
monitors remain public-HTTPS hostname only. GitHub and model endpoints
remain fixed or operator-managed; do not expose their configuration to users.

## AI-off operation

Local inventory, metrics, log analysis, incident observations, alerts,
deterministic investigation and manually approved changes remain independent
of the AI provider. An AI-assisted read-tool routing request falls back to
local read-only investigation when AI is off, misconfigured, unavailable or
out of budget and reports `aiUnavailable: true`. It cannot generate an approval.
Explicit requests for a model-generated answer/explanation still return the
existing clear disabled/unavailable/quota errors rather than fabricated
answers; the reviewed local evidence remains available.

## Shutdown and restart

SIGINT/SIGTERM begin draining, stop accepting API work (503 for any request
reaching the draining app), and stop background monitoring, backup scheduling
and incident email delivery from starting additional work. The HTTP server
stops accepting connections. Existing async handlers—including work whose
client disconnected—and active worker tasks are awaited before draining the
bounded account email queue and closing the database.

`SHUTDOWN_TIMEOUT_MS` defaults to 30000 (1000–120000 allowed). Configure the
container/orchestrator stop grace period to exceed it; Compose defaults to
35 seconds. If the deadline is exceeded Relay closes connections and exits
with failure. The dispatcher resumes durable incident outbox/retry jobs on
restart; interrupted backup jobs retain their existing lease/recovery rules.
Account verification/reset mail is best-effort and may need to be requested
again after a forced shutdown.

At startup, in-progress approval records are reconciled within each account:
`checking` becomes failed, and `dispatching` becomes uncertain. The latter may
have reached a provider; inspect current state before requesting a fresh
proposal. No automatic retry or replay. New real-account proposal records
retain status for seven days (approval still expires after five minutes);
demo proposals still expire after five minutes. Expired old records cannot
be reconstructed. Recovery assumes **one active Relay server process**
against the database. Multi-instance coordination and live failover are not
implemented.
