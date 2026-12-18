# Incident and recovery email alerts (Phase 5C)

Set `INCIDENT_EMAIL_ALERTS=true` in Relay's private server environment
(or the root Compose environment) after configuring and verifying SMTP.
It is disabled by default to avoid unexpected mail volume and network calls.
No new provider, dependency, LLM or external queue is required.

## Observation coverage

- Paired Docker: updated connectors send health state and fixed diagnostic
  markers on authenticated snapshots even when the dashboard is closed.
  Re-run the updated collector and pair it to use the new evidence fields.
- Direct Docker and Kubernetes: a non-overlapping background inventory
  check starts after one minute. It scans accounts/connections in pages,
  processes at most five direct connections and twenty records per tick, and
  observes at most 100 resources per connection. Large installations take
  multiple ticks to rotate through their connections. Regular inventory
  requests also feed the same incident state.
- Direct Docker log analysis requests contribute application/dependency
  signals and matching recovery evidence. The background poller does not
  fetch raw logs; use the paired collector for continuous log observations.
- AWS inventory currently has no failure/readiness evidence; alerts for AWS,
  unreachable infrastructure, and missing data are **not** inferred.
- No alert emails go to demo or unverified accounts. Delivery uses the
  verified address of the connection owner, not a user-supplied recipient.

## Deduplication and recovery

One incident state is stored for a workspace, connection revision and resource.
Its atomic revision prevents simultaneous requests from claiming the same
transition. Failure mail is queued only on a closed-to-open transition;
recovery mail only on an open-to-closed transition. Another genuine incident
can alert again. State survives a database-backed Relay restart for existing
connections; re-pairing or changing connection credentials creates a new
monitoring identity. The connector's own pairing sessions are still in memory.

A Docker running state alone is not healthy evidence: an explicit healthy
health check is required to clear a health fault. Kubernetes uses explicit
pod/deployment readiness. Application log faults require a later successful
read correlated inside the log window with the same fault instance; timestamps
and opaque event fingerprints disambiguate overlapping windows. No raw log,
route, resource name, credentials or environment values are put in emails.
The resource list shows the corresponding opaque alert reference.
A quiet log, missing resource, ordinary HTTP 401/409, failed provider request
or timed-out connection cannot verify recovery. Unknown, non-recoverable,
truncated or aged-out evidence may leave an incident open; there is no manual
incident resolution UI in this slice.

## Delivery limitations

The existing bounded best-effort SMTP queue is used. Incident state is
persistent, but **pending email delivery is not durable**. SMTP failure,
queue saturation or a crash between state transition and enqueue can lose a
notification. Duplicate observations deliberately do not resend it. Durable
outbox delivery, retry/backoff, delivery history and user preferences are
separate future work. The system does not promise exactly-once SMTP delivery.
Use provider limits appropriate to your plan.

Run `npm --prefix backend test` for isolated email transport and observation
tests. No actual mail is sent by those tests. Before enabling on a real
workspace, test the Brevo integration with a disposable account and a
disposable container that has a health check.
