# API rate limiting

Relay enforces layered fixed-window request limits with bounded in-process storage. The default configuration targets a single backend process; configure the limits to suit measured deployment capacity rather than disabling them.

- IP and process-wide quotas run before JSON parsing or session database reads.
- Host, origin, and required client-header checks run before more targeted quotas.
- Authentication and account-recovery quotas use both source IP and a normalized, hashed submitted email where appropriate. The same email is limited even if the request originates from a different IP; account existence is not consulted by the limiter.
- Authenticated account quotas use the validated server-side user ID, independent of browser session or IP.
- Model-assisted chat and model explanation requests have their own quota in addition to the existing external AI call budgets. Local rule-based chat remains available subject to ordinary API limits.
- Connector pairing and claim requests have separate quotas. Snapshot requests are limited by IP and by validated hashed connector token. Invalid bearer tokens do not allocate token-specific entries. The Docker connector honors a server retry delay.
- Connection changes, infrastructure action approvals, profile updates, and password changes have separate limits.
- A rejected request returns JSON with HTTP 429, `Retry-After` in seconds and rate-limit headers. The limit shown on rejection is the rejecting policy. Rejected requests are not retried automatically by other clients.

## Default configuration

Set environment variables only to positive integers. Empty values use these defaults. Every limit is per minute unless otherwise noted.

| Environment variable                     |         Default |
| ---------------------------------------- | --------------: |
| RATE_LIMIT_IP_PER_MINUTE                 |             240 |
| RATE_LIMIT_API_GLOBAL_PER_MINUTE         |            6000 |
| RATE_LIMIT_ACCOUNT_PER_MINUTE            |             180 |
| RATE_LIMIT_AUTH_IP_PER_MINUTE            |              15 |
| RATE_LIMIT_AUTH_EMAIL_PER_MINUTE         |              10 |
| RATE_LIMIT_AUTH_GLOBAL_PER_MINUTE        |             120 |
| RATE_LIMIT_RECOVERY_IP_PER_MINUTE        |              10 |
| RATE_LIMIT_RECOVERY_EMAIL_PER_HOUR       |              10 |
| RATE_LIMIT_PASSWORD_IP_PER_MINUTE        |               8 |
| RATE_LIMIT_PASSWORD_ACCOUNT_PER_MINUTE   |               8 |
| RATE_LIMIT_PROFILE_IP_PER_MINUTE         |              20 |
| RATE_LIMIT_PROFILE_ACCOUNT_PER_MINUTE    |              20 |
| RATE_LIMIT_AI_IP_PER_MINUTE              |              30 |
| RATE_LIMIT_AI_ACCOUNT_PER_MINUTE         |              15 |
| RATE_LIMIT_PAIR_IP_PER_MINUTE            |              10 |
| RATE_LIMIT_PAIR_ACCOUNT_PER_MINUTE       |               5 |
| RATE_LIMIT_CLAIM_IP_PER_MINUTE           |              10 |
| RATE_LIMIT_SNAPSHOT_IP_PER_MINUTE        |             120 |
| RATE_LIMIT_SNAPSHOT_TOKEN_PER_MINUTE     |              30 |
| RATE_LIMIT_CONNECTION_ACCOUNT_PER_MINUTE |              20 |
| RATE_LIMIT_ACTION_ACCOUNT_PER_MINUTE     |              15 |
| RATE_LIMIT_MAX_KEYS                      | 4096 per policy |

A collector sending a snapshot approximately every five seconds normally uses 12 requests per minute. Many collectors and users sharing an IP (e.g. a NAT or reverse proxy) can exhaust the shared IP limit; adjust that limit after observing traffic and available resources. Per-email authentication quotas intentionally restrict all attempts for a target identity to limit distributed password guessing. An attacker can temporarily exhaust this quota and inconvenience a legitimate user; time windows expire automatically, and no permanent account lock or account-existence disclosure is introduced.

## Reverse proxy

Forwarded IP headers are ignored by default. Client IP addresses are derived from the direct connection; IPv6 clients are grouped by a /56 network to avoid trivial address rotation. If Relay is deployed behind a reverse proxy, configure `RELAY_TRUSTED_PROXY_CIDRS` only with its actual trusted IP addresses or narrow CIDRs (comma-separated). The proxy must remove untrusted incoming forwarding headers and set correct forwarding information, and direct access to the Relay backend must be blocked. Never trust broad client networks or arbitrary forwarded headers. Wrongly trusting a client's IP can enable forging quota identities.

## Storage and scope

Quota maps are capped per policy, expired fixed windows are cleaned lazily, and new keys are rejected when capacity is reached instead of evicting active limits. Counters are reset on process restart; multiple Relay processes do **not** share these counters. Deploy with one process or introduce a shared atomic rate-limit store / upstream gateway quotas before horizontal scaling. Application throttles are not a substitute for upstream network-level DDoS protection, capacity planning, concurrency controls, or database/provider-specific quotas.
