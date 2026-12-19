# Relay Development Ledger
Initialized: 2026-12-19

## Status definitions
Planned → In progress → Implemented → Tested → Verified. Deferred items require a review trigger. Implementation does not imply live verification.

## Previously implemented (reported, pending fresh repository audit)
| Feature | Status |
|---|---|
| Authentication and account settings | Implemented |
| API rate limiting | Implemented |
| Tenant isolation | Implemented |
| Team management and RBAC | Implemented |
| Encrypted database backup and recovery | Implemented |
| Automated backup scheduling | Implemented |
| Persistent background monitoring | Implemented |
| Persistent connector sessions | Implemented |
| Connector failure detection | Implemented |
| Remediation cancellation before dispatch | Implemented |
| Brevo SMTP configuration | Independently verified by user via PowerShell |
| GitHub SMTP secret storage | Verified saved; not proof of deployment configuration |

## Current priorities
| ID | Feature | Status |
|---|---|---|
| REL-001 | Audit existing functionality | Completed for security and timeouts; broader product audit pending |
| REL-002 | Essential security hardening | Implemented and locally tested; live validation pending |
| REL-003 | Missing request timeouts | Implemented and locally tested; live validation pending |
| REL-004 | Evidence-based root cause analysis | Planned |
| REL-005 | Remediation verification | Planned |
| REL-006 | Connector failure notifications | Planned |
| REL-007 | Incident memory and RAG | Planned |
| REL-008 | Docker and VPS onboarding | Planned |

## Deferred
| ID | Feature | Review trigger |
|---|---|---|
| REL-009 | Graceful shutdown | Restart and active-job tests |
| REL-010 | Advanced self-monitoring | Continuous deployment evaluation |
| REL-011 | Remediation rollback | Remediation and verification validated |
| REL-012 | Backup failure alerts | Backup behaviour validated |
| REL-013 | Advanced performance optimization | Measured bottlenecks |

## Pending testing
- [ ] Live Docker integration
- [ ] Live AWS integration
- [ ] Live Kubernetes integration
- [ ] Live MongoDB backup and recovery
- [ ] Registration and password reset emails
- [ ] Application failure and recovery notifications
- [ ] Complete detection-to-remediation workflow
- [ ] Restart and resource consumption testing

## Development rules
- No paid services, Linux agent, duplicate functionality, or phase names in code.
- Audit existing implementation before changes. No push without approval.
- Disable AI providers for tests that do not require them; use isolated disposable dependencies.
- Never record credentials in this ledger.
- Record date, task ID, changes, test evidence, blockers, commit reference and next step after each work session.

## Decision and activity log
| Date | Decision / activity | Evidence / limitation |
|---|---|---|
| 2026-12-19 | SMTP secret saved in GitHub Actions | Secret name verified; application configuration not verified |
| 2026-12-19 | Brevo SMTP test | User reported PowerShell email test working |
| 2026-12-19 | Prioritize core MVP over speculative production hardening | Graceful shutdown and other deferred items retained for review after tests |
| 2026-12-19 | Ledger initialized | No fresh repository audit performed; no source changes or push |

## Suggestions and feedback backlog (not automatically approved)
| ID | Suggestion | Decision |
|---|---|---|
| REL-S001 | Correlate existing request IDs | Evaluate for Docker/VPS incident analysis |
| REL-S002 | Retain relevant incident logs | High; audit retention and avoid collecting credentials |
| REL-S003 | Cross-service distributed tracing | Deferred until demand is established |
| REL-S004 | Cloudflare Workers, D1 and KV integration | Deferred; validate Docker/VPS first |
| REL-S005 | Unified deployment and incident timeline | High; incorporate into diagnosis |
| REL-S006 | Correlate recent deployments and error spikes | High; correlation is not proof of causation |
| REL-S007 | GitHub commit and configuration change analysis | Evaluate after deployment tracking |
| REL-S008 | Rank suspected causes using evidence | High; incorporate into root cause analysis |

Feedback summary: developers described manually joining logs by request ID, short historical log retention, and the value of showing the latest deployment beside the first error spike. These are early qualitative signals, not validated market demand. Original product priorities remain authoritative.

## 2026-12-19 — Security and request deadlines
- Baseline: GitHub main `ed0f3109081a0f8accbfeb0670e9d0f71dbdce0b`; local application source matched GitHub blobs. Existing TLS validation, administrator endpoint allowlists, AI budgets, model write restrictions, SMTP timeouts, and per-call provider deadlines were retained.
- REL-002: Shared credential pattern filtering covers common Brevo, AWS, JWT, private-key and credential-bearing URL formats; provider transport rejects ambiguous or traversing API paths. Exact configured-value filtering retained.
- REL-003: MongoDB connection/selection deadlines (10s) and operation deadline (15s); AWS inventory shared 30s deadline and 20-page/repeated-token guard; provider response truncation handled; browser requests bounded at 90s; recognizable backend timeouts return sanitized 504 errors. No automatic retry of remediation operations.
- Verification: backend `AI_PROVIDER=off npm test` 107 passed, 0 failed, 0 skipped; frontend `npm run build` passed. Tests include local HTTPS stalled/truncated responses, credential patterns, path traversal, pagination cancellation and sanitized timeout messages. No real AI, cloud, email or infrastructure calls required.
- Limitations: trusted private provider endpoints remain allowed; these changes do not provide universal SSRF/DNS-rebinding protection or complete secret discovery. MongoDB and AWS deadlines not verified against live services; browser timeout not tested in a live browser. An externally dispatched change may still complete after a client timeout. Accounts with more than 20 EC2 inventory pages receive an error instead of incomplete results. Full live tests and production hardening remain deferred.
- Commit: this entry is included in the security/deadline commit; use the Git history for its immutable SHA.
- Next: audit evidence-based root cause analysis (REL-004) and existing remediation verification (REL-005) before new implementation.
