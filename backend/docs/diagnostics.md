# Diagnostics and recovery

Relay works with AI disabled. The Docker connector reads timestamped log lines
locally and reports only fixed diagnostic markers. The backend's paired endpoint
also allowlists those markers. No request URL, headers, raw error or payload is
sent by this connector. A direct Docker connection uses the same analyzer.

The analyzer supports plain text and JSON-line records such as Pino. It reads
recognized error codes/messages and HTTP response statuses, ignoring headers and
request payloads. PostgreSQL SQLSTATE 28P01 indicates rejected database login;
42P01 indicates a missing relation. HTTP 401 and 409 are request observations,
not proof of an infrastructure outage. HTTP 409 alone does not identify the
underlying business constraint (such as insufficient inventory).

A successful GET or HEAD response on the same observed endpoint after a
recognized dependency/schema failure clears that signal in the current log
window. Unrelated success, absent logs, writes and unhealthy/stopped containers
do not establish recovery. Recovery is a local observation, not a full service
health guarantee. Raw route information is used only for local correlation.
The paired and direct Docker analysis APIs expose the classification,
current status and observed recoveries. The dashboard displays these separately.

The current evidence window is the last 60 log lines. When evidence ages out,
Relay reports no recognized current signal, not verified health. Recovery is
not a persistent incident history or active synthetic health probe. Application
logs must include the request method, URL and response status for this
correlation. Kubernetes and AWS do not yet have equivalent recovery tracking.

Run `npm --prefix backend test` for parser, connector and API regression
coverage, including false recovery and secret canaries.


## Evidence ranking and reviewed remediation

The diagnostic engine orders candidate causes using directly observed provider state, configuration checks, structured error codes and weaker log patterns/connector markers. Repeated copies of one pattern increase observation count without creating stronger evidence. Equally supported candidates remain ambiguous; the presence of a configuration variable contradicts the claim it is absent, and a restart loop is a symptom. A direct Docker investigation can qualify memory pressure with the current memory sample, which cannot exclude a previous peak. These observations are not calibrated probabilities or proof of cause.

Following an approved restart or scale, Relay performs two readiness observations one second apart, with session and connection revision rechecks. A Docker container needs affirmative provider health, not merely running state. Deployment ready/desired counts must match the proposal, and stale observed generation cannot verify a rollout. A direct Docker log report can separately identify a matching successful read timestamped after dispatch. Silent logs, unavailable data and unrelated successes do not prove application recovery. Verification is intentionally bounded; a slow rollout can be unconfirmed and no write is automatically repeated or rolled back. Deployment timelines, dependency topology, synthetic probes and live end-to-end verification remain separate future work.
