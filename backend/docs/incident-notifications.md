# Incident and recovery email alerts

Set `INCIDENT_EMAIL_ALERTS=true` in Relay's private server environment
(or the root Compose environment) after configuring and verifying SMTP.
It is disabled by default to avoid unexpected mail volume and network calls.
No new provider, dependency, LLM or external queue is required.

## Observation coverage

- Paired Docker: updated connectors send health state and fixed diagnostic
  markers on authenticated snapshots even when the dashboard is closed.
  Re-run the updated collector and pair it to use the new evidence fields.
- Direct Docker and Kubernetes: a non-overlapping background inventory
  check starts after 30 seconds. It scans accounts/connections in pages,
  processes at most five direct connections and twenty records per tick, and
  observes at most 100 resources per connection. Large installations take
  multiple ticks to rotate through their connections. Regular inventory
  requests also feed the same incident state.
- Direct Docker log analysis requests contribute application/dependency
  signals and matching recovery evidence. The background poller does not
  fetch raw logs; use the paired collector for continuous log observations.
- AWS inventory currently has no failure/readiness evidence; alerts for AWS,
  unreachable infrastructure, and missing data are **not** inferred. Connection
  status is tracked separately from application incidents. Direct Docker and Kubernetes connections and valid paired Docker sessions can generate separate connection-status email alerts.
- No alert emails go to demo or unverified accounts. Delivery uses the
  verified address of the connection owner, not a user-supplied recipient.

## Deduplication and recovery

One incident state is stored for a workspace, connection revision and resource.
Its atomic revision prevents simultaneous requests from claiming the same
transition. Failure mail is queued only on a closed-to-open transition;
recovery mail only on an open-to-closed transition. Another genuine incident
can alert again. State survives a database-backed Relay restart for existing
connections; re-pairing or changing connection credentials creates a new
monitoring identity. Connector sessions and sanitized snapshots persist in the database.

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

## Durable delivery

The transition and its outbox entry are saved together. A background worker
materializes a unique email job, then claims it using an atomic revision.
Pending jobs and retry schedules survive restarts with SQLite or MongoDB
storage. Failed SMTP attempts retry after 30 seconds, 2 minutes, 10 minutes
and 30 minutes, with a maximum of five attempts. A five-minute lease allows
another worker to recover a job interrupted while sending. Recipient verification
and connection revision are rechecked at delivery time.

Notifications in the dashboard lists the latest 100 materialized jobs for
the signed-in workspace, including pending, sending, retrying, sent, failed
and cancelled states. A staged transition may appear after the next worker
tick. No recipient address, arbitrary SMTP error, or raw provider data is
returned in history. Account confirmation and password-reset emails still use
their existing separate best-effort queue. There is no automatic history
purge or manual resend yet.

SMTP acceptance is not inbox delivery. A crash after SMTP acceptance but
before recording success can cause a repeated email; the same message ID is
reused for retries, but exactly-once delivery is not guaranteed. Retried
notifications may arrive out of order. Monitor provider limits.

## Verification

Run `npm --prefix backend test` for isolated transport and observation tests.
No real email is sent by the automated tests.

After rotating any previously exposed SMTP keys and configuring your private
backend/.env, run from the repository root:

```sh
npm --prefix backend run verify:incident-email
```

This deliberately sends two synthetic emails to MAIL_FROM using the configured
SMTP server. It uses an in-memory database, no cloud connectors and no AI.
Check your inbox (and spam folder) for both messages. It does not modify real
workspace data. Enable alerts with INCIDENT_EMAIL_ALERTS=true when ready.

## Background connection checks

Set BACKGROUND_MONITORING=true to run independent of SMTP. Docker and Kubernetes
are checked in bounded batches, with durable scan cursor and per-connection
next-check time. MONITOR_INTERVAL_SECONDS defaults to 60 (allowed 30–3600).
Unhealthy inventory is checked sooner where the scan capacity permits. Failed
provider requests back off up to ten minutes; the first failure is degraded,
the second offline, and a successful inventory clears the connection fault.
Only verified accounts are monitored when verification is required. Paired Docker
uses heartbeat freshness instead; missing heartbeats never imply application
recovery. No LLM or AWS calls are made by the background worker. Monitoring
requires Relay and the relevant collector to remain running; large installations
may exceed the requested interval. Run one backend instance.


## Connection outage and restoration emails

When incident email alerts and background monitoring are enabled, two consecutive direct Docker/Kubernetes inventory failures trigger a connection-unavailable email. A later successful inventory triggers a connection-restored email. A paired Docker session with a valid unexpired token is offline after 60 seconds without a heartbeat; the bounded background scan checks this and observes resumed heartbeats. Scan capacity and retry intervals affect delivery latency. Expired or revoked tokens do not generate an outage alert. No AWS checks are added.

Connection transitions are stored independently of application incidents and use the durable email queue. Messages contain opaque references and fixed text, not raw provider errors. Connection restored does not mean any monitored application recovered. A restored database discards connection transition state; re-pair and review connections before enabling alerts. No alerts can be sent while Relay itself is stopped.
