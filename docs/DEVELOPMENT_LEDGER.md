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
| REL-014 | AWS infrastructure security | Implemented and locally tested; live IAM validation pending |
| REL-004 | Evidence-based root cause analysis | Implemented bounded evidence ranking; locally tested; live validation pending |
| REL-005 | Remediation verification | Implemented bounded readiness and Docker recovery observations; locally tested; live validation pending |
| REL-006 | Connector failure notifications | Implemented Docker/Kubernetes connection alerts; locally tested; live SMTP validation pending |
| REL-015 | CI/CD validation foundation | Implemented; hosted run 50605399897 passed |
| REL-007 | Incident memory and RAG | Implemented; local and mocked vector/model tests passed; real disposable Qdrant smoke passed in hosted CI |
| REL-016 | Secure read-only GitHub deployment integration | Implemented manual sync; fixture-tested, live API pending |
| REL-017 | Deployment/error correlation | Implemented temporal association; fixture-tested |
| REL-018 | Unified incident timeline | Implemented bounded owner-only timeline; fixture-tested; live UI pending |
| REL-019 | Application-level health monitoring | Implemented public HTTPS HEAD checks with SSRF controls; fixture-tested; live HTTPS/restart pending |
| REL-008 | Docker and VPS onboarding | Planned |
| REL-020 | Standalone public website monitoring and navigation fixes | Implemented locally; tests and deployment evidence below |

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
- Audit existing implementation before changes. Commit and push each completed, tested change to main under standing owner approval (2026-12-19); honor any later request to withhold a push.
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

## 2026-12-19 — AWS infrastructure security (REL-014)
- Baseline: GitHub main `a69b6d7bb7fec0da23a0f1a843b286434d32c5ee`. Existing delegated role integration, tenant-specific external IDs, encrypted link storage and read-only AWS operations were retained.
- Removed direct AWS access-key authentication from the connection UI and backend; old AWS links must be replaced with an approved IAM role and pass trust verification before use. Old encrypted values remain until the connection is replaced or deleted; users should revoke old keys in AWS.
- Enforced unique allowlisted role assignment per Relay owner; checked the STS assumed-role ARN, account, session name and expiration; coalesced concurrent credential refreshes and rechecked authorization before returning cached credentials.
- Added explicit read-only STS session policy restricting EC2 and CloudWatch to the chosen region, allowing only S3 bucket listing and identity checks in addition; rejected role trust policies that accept missing or incorrect external IDs during onboarding. Added customer trust and reader permission templates under `deploy/aws/`.
- Verified: backend `AI_PROVIDER=off npm test` 112 passed / 0 failed / 0 skipped; frontend `npm run build` passed. Five new regression cases cover policy restrictions, trust probes, malformed sessions, direct-key API rejection and existing-link migration. No actual AWS calls or paid resources used.
- Limitations: AWS policy enforcement and provider identity validation are mocked, not live-tested; only commercial AWS partition supported. S3 list is account-wide; live CloudWatch reads may incur charges. Trust checks occur on connection creation/replacement, not continuously. Removing a link stops new Relay access; issued STS sessions may remain valid until expired or revoked in AWS. AWS write/remediation roles remain intentionally deferred. No cloud resources or IAM policies were changed.
- Next: evidence-based root cause analysis (REL-004) and remediation verification audit (REL-005). Owner approved publishing tested changes and ledger together; use Git history for the immutable commit SHA.

## 2026-12-20 — Core diagnosis, remediation verification and connection alerts
- Baseline: GitHub main `2b35bf1966074f46cf14631d85a91827a7443c44`. Source and test blobs reconciled with main; earlier unpublished diagnostic ranking changes were reviewed and tested in a separate working copy.
- REL-004: rank fixed diagnostic observations by source strength (provider state, configuration, structured error codes, log pattern and connector markers); repeated signals are not independent corroboration. Equally supported candidates remain ambiguous, request events and restart-loop symptoms are not causal proof, and present configuration is not proof of a missing variable. Docker inspection includes current memory sample context when available. Expose assessment in log analysis and assistant summaries without raw logs or configuration values.
- REL-005: after a single approved dispatch, require two positive readiness reads separated by one second and recheck session and connection revision around reads. Docker requires affirmative health and can additionally report a matched successful read timestamped after dispatch, not causation or full application health. Kubernetes checks current deployment generation when reported by the provider. Missing/negative evidence remains unconfirmed; no automatic retry or rollback of writes.
- REL-006: distinguish monitoring connection events from application incidents. Direct Docker/Kubernetes alerts follow two failed inventory checks and a subsequent successful inventory; paired Docker monitors valid session heartbeat freshness. Durable per-connection revision state, timestamp guards, outbox, retries, recipient isolation and redacted messages reuse existing delivery. Expired or revoked sessions are not considered an outage. Restores remove connection alert state; pending delivery is cancelled as before. Notifications remain opt-in.
- Verification: `AI_PROVIDER=off npm --prefix backend test` 127 passed, 0 failed, 0 skipped; `npm --prefix frontend run build` passed; `git diff --check` passed. Fifteen additional tests compared with the previous ledger; fixtures, in-memory and local SQLite only, no live cloud, AI, SMTP or production resources.
- Limitations: evidence ranking is ordinal, not calibrated probability; no dependency graph, historical deployment correlation or full cross-service analysis. Two readiness observations are bounded verification, not a sustained health probe; slow rollouts may remain unconfirmed. Docker matching-read observation depends on timestamped logs and a compatible health check. Connection alerts use bounded background scans, not instant delivery; no AWS connection alerts or notifications when Relay itself is down. SMTP retries cannot guarantee exactly-once inbox delivery. Live infrastructure, browser UI and SMTP tests remain pending.
- Commit: this ledger entry is included with the implementation; use Git history for its immutable SHA.
- Next: REL-007 incident memory/RAG, then deployment and error correlation; continue isolated tests, defer paid or live infrastructure until approved.

## 2026-12-20 — CI/CD validation foundation (REL-015)
- Baseline: GitHub main `3bad9549531d1a8c426478676da6cb5b6e6ca905`; no existing workflow directory in its tree. Added `.github/workflows/relay-ci.yml`, read-only pinned checkout/Node setup, main push/PR triggers and manual dispatch, one Ubuntu runner with 15-minute timeout and per-ref cancellation. No deploys, image publishing, secrets, caches, artifacts, scheduled runs or real AI/SMTP/cloud calls.
- Checks: clean npm installs, configured lint scripts (none currently), backend JavaScript syntax checks, tests, frontend build, targeted tracked-file secret scanner and three scanner tests, isolated app/image smoke, Docker build, npm audit for backend/frontend/lab with high-severity gate. Image run uses network none; smoke app uses in-memory storage and injected unavailable providers.
- Locally verified after clean locked backend/frontend installs: 127/127 application tests, 3/3 scanner tests, tracked-file scan, JS syntax checks, frontend build and in-memory dashboard/asset/unauthenticated API smoke passed. npm audit of all three lockfiles reported zero advisories at audit time. Workflow YAML parsed and core configuration validated; Git diff check passed.
- Limitations: local workspace has no Docker engine or actionlint, so image build/container smoke and hosted GitHub execution remain unverified. Scanner is targeted, not a historical or comprehensive secrets audit; npm audit does not cover image OS vulnerabilities. No branch protection or billing settings changed. Private GitHub Actions usage can incur overage; verify allowance and enforced spending cap before hosted runs. Feature-branch-only publication without PR does not trigger the workflow.
- Commit: this entry is part of the CI foundation commit; use Git history for its immutable SHA.
- Next: enable/verify hosted checks within the included allowance, then REL-007 (incident memory/RAG). No production CD until deployment target and approval/rollback requirements are finalized.

## 2026-12-21 — Incident intelligence and application health (REL-007, REL-016–019)
- Baseline: GitHub main `65c384d0d613258e468afde415a42b0de9c787e9`. All 168 local tracked blob hashes matched current remote tree. Prior hosted CI run 50605399897 confirmed completed successfully. Existing monitoring, approval, notification, rate limit, database and team authorization code retained.
- REL-007: durable fixed-vocabulary incident observations independent of email; hashed resource references, exact log recovery proof matching, optional verified remediation observations. Local lexical embeddings, optional operator-managed local Ollama neural embeddings, optional authenticated self-hosted Qdrant; retrieval scoped by tenant/link/revision/allowed event IDs and revalidated against the authoritative scoped store. Local fallback. Explicit model-review opt-in for historical context; no raw logs or stored model outputs indexed.
- REL-016: manual read-only GitHub Deployment API import via fixed HTTPS host and bounded GETs, no redirects, no persisted token; only exact environment and affirmative successful status timestamp used. REL-017: first observed failure/error correlated to latest preceding successful deployment within 60 minutes, same connection revision; temporal association only. REL-018: new owner-only Incidents dashboard with deployment sync, incident/recovery/connector/remediation events, correlation, search and health configuration.
- REL-019: one opt-in HTTPS HEAD monitor per connection revision, exact operator hostname allowlist, public IPv4 resolution and connection pinning, TLS verification, no redirects/credentials/queries, policy blocks distinguished from outages, bounded deadlines, CAS cooldown, two consecutive observations and optional bounded background poller. No external service or monitoring agent deployed.
- Verified locally: backend `AI_PROVIDER=off npm --prefix backend test` 136 passed, 0 failed, 0 skipped (nine added tests); frontend production build passed; tracked-file secret scan, three scanner tests, in-memory runtime smoke, syntax and Git diff checks. Fixtures cover tenant isolation, owner/analyst authorization, token-free storage response, fixed read-only requests, scoped vector results and fallback, local embedding protocol, stale events, correlation, SSRF/DNS pinning, state transitions and model review opt-in. Existing mock AI tests use injected transports; no real AI, GitHub application API, SMTP, infrastructure, or paid services used during local tests.
- Added a disposable, authenticated Qdrant integration smoke step to Relay CI, internal Docker network only, no port publication, no external model. Docker engine unavailable locally; actual Qdrant, Docker image smoke, and hosted run of this commit require GitHub CI. The CI image is for disposable tests only, not a production security recommendation; the deployment overlay requires an operator-reviewed image choice.
- Limitations: local lexical fallback is not neural semantic search; actual model quality/live local Ollama not benchmarked. Manual deployment sync only, not commit diffs or webhooks; no exact error onset or causal attribution. Bounded timeline and 90-day visibility, not physical expiry or guaranteed index erasure. HTTPS HEAD only, no body checks, private/IPv6 endpoints, new health email alerts, or live restart/load testing. Owner-only UI. Qdrant stale vectors cannot be returned via Relay but operator cleanup remains pending. See `docs/INCIDENTS.md`.
- Commit: this entry accompanies the implementation; immutable SHA in Git history. Next: verify hosted CI including Qdrant smoke, then simplified Docker/VPS onboarding and isolated live end-to-end testing.

### Hosted CI result — 2026-12-21
- Feature commit: `42f44f204e58a1ab14b9599252199dd89aab28d9`, published directly to main. GitHub Actions [run #2 (50737475963)](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/50737475963) completed successfully: locked installs, configured lint/syntax, 136 backend tests, frontend build, scanner, local smoke, Docker build, isolated container smoke, real disposable authenticated Qdrant smoke (tenant filtering and client restart), and locked dependency audit all passed. No production resources or external model calls. This documentation-only result entry does not alter tested application code; skip redundant hosted compute. Live GitHub application API, Ollama neural embedding quality, public endpoint monitoring, MongoDB, production security and load testing remain pending.

## 2026-12-21 — Deployment-critical backend hardening
- Baseline: verified GitHub main `e80f696fe1bfb9340272bced7535140949a78c4f`; compared 81 backend, tests, config and documentation blobs with remote. Retained current API, monitoring, authentication, provider and approval flows.
- Workspace isolation: fresh session authorization before connection access, explicit scoped owner check, shared member/owner credential version and link revision rechecks before provider reads, no shared write agent methods, fresh run trace authorization and owner-only proposal/approval checks. Existing owner-delegated workspaces remain; no independent organization or database-per-tenant migration.
- Outbound SSRF hardening: direct Docker and delegated/direct Kubernetes TLS requests pin checked IPv4 DNS results, reject unsafe/mixed resolutions, private IPs require exact per-origin operator policy, local literal loopback requires explicit development-only opt-in. No redirect, certificate verification preserved, Azure platform address also excluded by health checks. IPv6 and non-allowlisted private addresses fail closed. Real deployment requires network egress restrictions and appropriate provider credentials.
- AI independence: optional model routing falls back to deterministic read-only investigation on disabled/unavailable/budget-exhausted provider, with explicit fallback marker; local monitoring/alerts and remediation approval remain independent of AI. Explicit model answers still report disabled/unavailable/quota status rather than fabricate output.
- Graceful lifecycle: signal-triggered HTTP draining, 503 for new API work, concurrent worker stop, tracked asynchronous handlers even if client disconnects, bounded timeout and forced failure on expiry; drains queued account mail before closing database. Durable incident email and backup leases resume using existing rules. Startup marks interrupted approvals failed/uncertain without retry; real account proposal records retain status for seven days but approval still expires at five minutes. Single-server deployment only; no distributed lease for action recovery.
- Verification: backend `AI_PROVIDER=off AWS_EC2_METADATA_DISABLED=true npm --prefix backend test`: **147 passed, 0 failed, 0 skipped** (11 added regression tests). Frontend production build, three scanner tests, tracked-file secret scan, in-memory runtime smoke, backend syntax checks and Git diff check passed. Actual local server SIGTERM exited cleanly. Existing AI fixtures inject mock transports; no live cloud, SMTP, external AI or paid service was called. Local Docker engine/live MongoDB/Qdrant/provider tests remain unavailable. See `backend/docs/deployment-hardening.md` for configuration and limitations. No production deployment or CI workflow changes.
- Commit: this entry accompanies the implementation; see Git history for its immutable SHA. Next: verify hosted CI and run controlled single-instance deployment/security validation before offering public access.

### Hosted CI result — 2026-12-21
- Deployment hardening feature commit: `a4758649e01932e6d84259aab4337cd5137bfc9c`, published directly to main with all 25 locally tested file blob hashes matching GitHub.
- GitHub Actions [run #3 (50864262839)](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/50864262839) completed successfully: tracked-file scanner, locked installs, configured lint/syntax, backend regression suite, frontend production build, runtime smoke, Docker image build, isolated container smoke, disposable authenticated Qdrant smoke and locked dependency audit all passed. No production deployments or external model calls. A prior account-wide billing inspection reported a $0 paid Actions budget and blocked overages; it was not re-inspected for this run.
- This documentation-only follow-up records the observed hosted result and skips duplicate hosted compute; no tested application code changed. Live customer infrastructure, production egress restrictions, MongoDB recovery/HA, live SMTP and load/penetration testing remain pending.

## 2026-12-23 — Pre-publication credential protection (history audit incomplete)
- Baseline: private GitHub main `6381a8e9279a1c92fef7159acaf5d992a6f9e30d`. Separate security-only working copy; existing unpublished frontend integration remains intact. No application source, runtime credential configuration, or history rewritten.
- Added read-only local reachable-history scanner, redacted findings, historical branch/deleted-file/annotated-tag fixture coverage, expanded SQLite/key ignore patterns and literal credential assignment rules. Added scanner regression to existing CI; see `docs/PUBLICATION_SECURITY.md` for complete mirror and publication workflow.
- Verification: five scanner tests, 147 backend tests (external AI off), production frontend build, tracked-file scan and local reconstructed snapshot history scan passed. These are not proof of cleanliness of the complete GitHub object history.
- Earlier remote review retrieved all 36 returned main commit diffs; three responses were file-count truncated and two commit messages indicate prior environment-file removal. Neither historical environment-file contents nor credential revocation could be verified. Three branch heads were observed; two secondary branch heads were among retrieved main commits. Remote tag enumeration could not be completed. Fresh authenticated mirror access unavailable: local Git client unauthenticated and TLS trust failed; no bypass attempted. Keep private pending mirror audit, rotation verification and inspection of non-Git surfaces.
- No secrets confirmed in current tracked source; no credentials deleted, revoked, or rotated by this change. No paid services, production changes, history rewrite or force-push. Publication approval must be separate from this preventive commit.

## 2026-12-23 — Manual remote history audit
- Added manual-only read-only Actions workflow using a single standard Ubuntu runner, 10-minute timeout, pinned existing actions, complete checkout and explicit remote branch/tag SHA comparison before and after inspection. No deployments, artifacts, or credentials in logs. History scanner executes only current main code; historical files are read as data. Raw paths are hashed except a small fixed allowlist of environment-file names; labels and commit IDs are retained.
- Preflight: GitHub Free, account Actions budget $0 with usage blocked; current included usage covered gross usage as observed. Local historical fixture and scanner regression tests passed. Hosted result pending dispatch; findings, skipped objects or unread binary contents block a passing result.

### Hosted audit result — 2026-12-23 (publication blocked)
- Manual run [#1 (51151269415)](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51151269415) on `389e7da397db8aec62797d51e209069b9680386d`: checkout and ref verification succeeded; audit completed with intended exit 1 on findings. Verified 3 remote branches, 0 tags, 38 reachable commits, 4 local refs, 3,885 file versions, 8 rule matches, 1 binary blob (path-only checked), 0 skipped by scanner. Before/after advertised ref sets matched.
- Matched historical `backend/src/.env` (path hash verified) at `10e92d95e118` and `66479b6cb03a`: sensitive path, Groq token format, nonempty credential assignment. Historical `README.md` at `1142ab5d18c0` and three other path hashes at `10e92d95e118` matched credential assignment rules; these may include illustrative values and need private review. No secret values retrieved from job logs. Eight rule matches are not eight distinct active credentials. Revocation/rotation and binary content checks remain unverified.
- GitHub Free and account-wide Actions $0 budget with usage blocked were verified before one manual dispatch. No paid usage enabled. Repository stays private. No history rewrite, secret rotation, or force-push performed. Next: revoke/rotate the historical Groq credential (or confirm prior revocation), privately review other matched historical paths, and plan a scoped history cleanup only after explicit approval.

### Historical cleanup verified — 2026-12-23 (private pending publication decision)
- User reported revocation of the historical Groq key and authorized requested cleanup. Rehearsal run [51152987175](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51152987175) verified all three tip trees unchanged after historical environment-file removal and identified the remaining unresolved assignments in historical vendored dependencies.
- Guarded cleanup run [51154059578](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51154059578) removed `backend/src/.env` and `backend/node_modules/` from all reachable history with git-filter-repo 2.47.0; it verified unchanged tip trees, absent removed paths, 41 commits and 597 file versions, 0 unresolved matches, 0 binary blobs and 0 skipped objects. One historical README match was verified as two illustrative placeholders. Atomic lease-checked push succeeded: main `8df54ae5acfce6bae8bad3ccd0162dff8858f9d6`, CI branch `02c5c86d07009b4ab77c0a59a43a5895eac3652b`, diagnostic branch `3c3ec901f72defe1f0b83309dd6375ba6bc138ed`. No branch protections bypassed. The unpublished frontend commit remains unchanged locally.
- Removed temporary write-enabled cleanup and rehearsal workflows from current source. Narrow README-only scanner exemption for the two exact historical placeholder values; no other key, path, or token-format exemption. Existing main code and CI retained.
- Important residual: an authenticated GitHub API lookup of the old now-unreachable commit SHA still serves the revoked Groq-token-format historical blob. No token value displayed. Reachable history is clean, but cached/unreachable server object purge is unverified. Keep repository private until user decides whether to accept residual exposure of a revoked string or arrange removal. Existing clones must re-clone or carefully reconcile; avoid merging old histories, which could reintroduce the secret.

### Independent post-rewrite audit
- Read-only [run 51154724526](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51154724526) passed on `03d96b217ace2d4aab9ec37d199c1cdc81a73eb7`: 3 remote branches, 0 tags, 42 reachable commits, 600 file versions, 0 findings, 0 binary objects and 0 skipped objects. Ref verification before/after passed. Six local scanner regressions passed. Current main no longer contains temporary write-enabled cleanup workflows.
- Repository remains private because the old revoked-token blob is still accessible using its historical commit SHA through the authenticated GitHub API. This is outside the rewritten reachable history. User confirmed the key was revoked; actual provider-side revocation was not independently checked. Publication requires an informed decision about residual cached content or a separate clean publication repository. No current application source or pending frontend integration was modified during the cleanup.

## 2026-12-23 — Frontend integration recovered onto sanitized source
- Recovered the exact frontend changes from the prior local integration commit `aa1aff3` by applying its file diff only, not merging or pushing its pre-rewrite commit ancestry. Base remote main `5491c2c93a1b84ec701f6ee3503ee3f9448b2708`; all 11 existing modified source/config blobs matched remote base. Preserved existing backend and credential-history cleanup.
- Integrated the original landing/dashboard templates with the real authentication, individual/shared workspace, infrastructure inventory, provider metrics, incident timeline/memory, deployment correlation, optional AI/local diagnostics, approvals, integrations, activity, notifications and account settings. No invented APIs. New public demo is explicitly illustrative, production account data is not mocked. Existing role and approval rules remain server-authorized. Added neutral saved themes, responsive navigation, TypeScript, Axios, TanStack Query, React Router, RHF/Zod and Recharts; preserved operational JSX views. No changes to backend source.
- Local regression results: 147 backend tests and 7 frontend tests passed, production TypeScript/Vite build passed. External AI disabled. Local Chrome executable missing; dedicated hosted browser smoke on a standard runner uses a disposable in-memory backend and provider fixtures only. Browser workflow initially targets verification branch and manual dispatch; never deploys. GitHub was already public at recovery; user explicitly directed keeping it public. No paid service or credential values used.
- Hosted browser verification: [run 51158333358](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51158333358) exposed a sign-out transition failure after all dashboard route checks. Fixed logout by replacing the authenticated URL and reloading the document to discard workspace/query state, suppressing competing automatic session reloads while logout completes. Added explicit session invalidation assertion.
- [Run 51158837451](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51158837451) passed on verification commit `34c9356e3012e014d7ab94b7a5fe45c76281aa86`: 204 tracked files scanned, 7 frontend regression tests, production build, real Chromium landing/theme/registration/onboarding/API access, 14 dashboard routes, sign-out/session invalidation/sign-in, no page errors and mobile overflow check. Only fixture infrastructure and the disposable memory store were used; live providers, production email delivery and production deployment were not tested. Vite reports a large JS chunk; code splitting remains follow-up work.
- User explicitly elected to keep the repository public. Previous reachable-history audit passed; cached/unreachable old objects are not guaranteed purged, and provider-side revocation was user-reported. New commits descend only from sanitized remote main; no old commit ancestry, force-push, paid service or production deployment.
- Main CI [51159087351](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51159087351) passed lint, all regression suites, production build, runtime smoke, container build and isolation smoke, and disposable Qdrant checks. Dependency audit alone failed (React Router and Zod high-severity advisories; backend and lab clean). Upgraded to React Router DOM 7.18.8, Zod 4.6.7 and compatible React Hook Form resolver 5.9.2; migrated the StaticRouter test import. Local frontend regression suite and production build passed; locked frontend audit reported zero vulnerabilities. Hosted browser verification is required before promoting the dependency patch.
- Dependency-patched [browser workflow 51159777876](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51159777876) passed on `570ad4952fd32899d99b74c0ec8520f3f955536f`, including locked install, secret scan, frontend regression tests, production build and real browser smoke. Promoted the tested dependency correction onto main without changing the security gate; follow-up main CI provides complete validation.

## 2026-12-25 — Standalone website monitoring and dashboard usability

- Reconciled the local clean checkout against GitHub main tree `34f0bbc1ca4cee94a22a929b05c5bd1b53ae13fd`: every tracked blob path and SHA matched. Existing provider routes and approval controls retained.
- Added standalone tenant-scoped website CRUD, fixed quota slots, generation-aware edits/deletes/checks, HTTPS HEAD with existing SSRF allowlist/IP pinning and deadlines, one-minute cooldown, bounded recent history and observed success percentage. Extended existing polling and durable verified-recipient email delivery with stale-generation cancellation; restore clears pending website outboxes. No external AI or production endpoint was called by tests.
- Dashboard Applications supports website registration, status, response latency, recorded checks, uptime sample history, failure/recovery events and edit/remove. Existing infrastructure monitoring remains available. Overview has a direct website registration link. Theme popup is neutral and offers saved Light/Dark/System choices; desktop collapse and explicit mobile close, backdrop and Escape controls added.
- Regression coverage includes API authorization, SSRF policy, owner isolation, CRUD without infrastructure, cooldown, quota contention, stale generation, background polling, and incident/recovery delivery with simulated transport. Updated browser smoke includes website CRUD, theme and desktop/mobile navigation.
- Verification: see final local test counts below; no live Render deployment or real SMTP/Atlas write tests performed. Browser launch blocked by missing Chromium executable in this environment; browser smoke assertions are not yet verified. Operator must configure allowed hostname and optionally enable background checks. Free instance sleep prevents reliable 24/7 monitoring. Website health checks remain owner-only.

Final local checks: 151/151 backend tests and 7/7 frontend tests passed; TypeScript/Vite production build passed (existing large-bundle warning). Tracked-file credential pattern scan passed over 210 files; this is not a new full-history credential audit. Browser smoke launch failed before navigation because the Chromium binary was missing. No paid resources or deployment changes were made.

## 2026-12-25 — Workspace selector and signup clarity

Replaced the native workspace selector with a neutral, keyboard-operable menu retaining personal/shared options and existing workspace-switch API behavior. Added thin theme-matched scrollbars without removing scroll access. The registration invite input is masked and explains the administrator-provided private-beta code; backend invite enforcement is unchanged. Frontend 8/8 tests and TypeScript/Vite production build passed (existing large-bundle warning). Browser smoke updated to exercise workspace selection and Escape dismissal. Live verification remains pending until deployment.

## 2026-12-25 — Browser tab branding

Added the existing three-chevron Relay mark as a monochrome SVG favicon and referenced it in the common app HTML, preserving the existing title. Vite emits a versioned asset; the standalone preview embeds the icon and inlines the correct stylesheet. Eight frontend tests, Vite production build and explicit generated asset/preview assertions passed.

## 2026-12-25 — Email delivery and account recovery

Added explicit Brevo HTTPS transactional email transport as an alternative to existing SMTP for hosts with restricted SMTP egress. Fixed provider destination, no redirects, bounded timeout, sanitized errors, existing sender/origin validation and durable incident message identifiers retained. Credential redaction and tracked-file scanner cover BREVO_API_KEY. No new dependencies. Added a direct resend-verification link on Forgot password; existing verified-email recovery, legacy current-password proof, invitation gates and session revocation remain intact. Updated account-security setup and disposable email smoke scripts.

Local verification: 154/154 backend tests (including mocked Brevo verification/reset lifecycle, request constraints and sanitized failures), 8/8 frontend tests, 5/5 secret-scanner tests, tracked-file scan of 212 files, and production build passed (existing bundle-size warning). Actual provider acceptance and inbox delivery remain unverified; keep the staging invite gate until both verification and recovery are demonstrated. No live credentials or paid services used in tests.

## 2026-12-25 — Team role dropdown

Replaced the native team-role select with a neutral, theme-aware popup supporting Viewer/Analyst selection, checkmarks, keyboard navigation, Escape, outside-click dismissal and disabled state during a grant/update. Selection never submits the form; the existing owner-authorized API and role values remain unchanged. Added static rendering regression and browser smoke coverage for keyboard selection and theme switching. Local: 9/9 frontend tests and production build passed; local browser launch blocked by missing Chromium binary. Hosted browser workflow remains the browser-verification gate.
- Hosted browser run 51824452523 passed locked install, credential scan, nine frontend tests and build, but exposed a registration/onboarding redirect race before reaching the new role menu. Made the authenticated redirect solely responsible for post-login navigation, preserving the intended onboarding target. Added provider-only email diagnostics with HTTP status/acceptance and no recipient, body, token or credential logging to help distinguish provider rejection from inbox non-delivery. 154 backend tests and 9 frontend tests plus production build passed; hosted browser rerun required. Brevo settings present on staging, but inbox delivery remains unverified; invite gate unchanged.
- Hosted rerun [51824800251](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51824800251) passed on verification commit 624741cb23c6ac310d1da16e0f46719660700483, including locked install, secret scan, nine frontend tests, production build and Chromium smoke of registration/onboarding, role menu, themes, authenticated routes, sign-out/login and mobile layout. No live provider calls by that workflow. Promoting the same tested code to main, with this ledger-only evidence update.

## 2026-12-25 — Clean hosted URLs

Hosted Relay now uses BrowserRouter with clean paths; the offline single-file preview retains HashRouter so it works without a server. Express serves the SPA shell only for known frontend routes after the existing API and static asset handlers. Existing hash bookmarks are migrated with replaceState, and the shared workspace query survives dashboard navigation and refresh. Email verification/reset secrets remain fragments until read into memory, then are removed before the router mounts; the backend email-link format and account policies are unchanged.

Local checks: 154 backend tests, 10 frontend tests, and TypeScript/Vite production build passed. The hosted browser smoke now checks direct routes, legacy bookmarks, missing API/asset errors, shared workspace navigation, reload, simulated verification/password reset and existing dashboard features. No external AI or live email is used. Browser workflow results recorded before promotion.
- Local HTTP smoke confirmed direct frontend routes and non-SPA missing API/asset responses; the standalone preview assembled successfully. The first two hosted runs exposed a test transition race (the login Email field was filled before the forgot form mounted), not a provider failure. The corrected [hosted Chromium run 51828733074](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51828733074) passed on `a149c0f126145d9fb7ec4df3df698718eb9c5959`, including actual mock-email verification, token scrubbing, reset, login, shared workspace preservation and direct refresh. Promoting identical tested code with this ledger-only update. Public signup and verification requirements remain unchanged.

## 2026-12-26 — Independent website dashboard (local; awaiting approval)

- Audited GitHub main `1e5753e8775f961e83da0ed156f97312e5167be3` (tree `2d45a791007c4058d8aa364d0424d6f8682228e4`); local base tree matched exactly. Standalone website CRUD, HEAD checks, bounded histories, background polling and verified-recipient email delivery already existed, but the dashboard pages were gated on infrastructure links.
- Workspace state now includes the existing bounded website presentation only for signed-in workspace owners, with background-monitoring status. Overview shows real website health and recorded check counts; Monitoring shows recorded latency, HTTP results, observed success and manual checks; Incidents shows confirmed website failure/recovery observations. No provider resource or synthetic metric is created for websites.
- Mixed workspaces can switch between website and infrastructure targets. Existing Docker/Kubernetes/AWS routes and inventory, metric, chat, diagnostic and approval behavior are retained. Infrastructure-directed monitoring and assistant actions explicitly select the infrastructure view. URL-only Assistant displays deterministic evidence and next checks, without AI or remediation. External model chat, incident RAG and internal resource/log access for URL-only targets are not implemented.
- Added manual read-only GitHub deployment imports for independent websites using the existing fixed GitHub API reader, tenant/owner authorization, per-account rate limits, bounded retention and generation/CAS checks. Tokens are not persisted. Successful imported deployments and confirmed website failures appear on the same timeline with preceding-deployment association within one hour, not proof of cause. Changing the URL clears the website's old observations and deployment association. No provider-native deployment feed, auto-sync or webhook integration.
- Notifications now displays website observations separately from real delivery records and identifies matching current website references. Existing verified-recipient durable email pipeline remains in use. Host allowlist, HTTPS HEAD, SSRF/IP pinning, one-minute cooldown and background scheduling behavior unchanged. Shared members and demo sessions are intentionally not granted website access.
- Local verification: 155/155 backend tests and 11/11 frontend tests passed (including separate authenticated website-only and website-plus-Docker fixture accounts, cross-tenant and shared-member denial, demo denial, failure/recovery, read-only deployment imports, stale generation and in-flight import races). TypeScript/Vite production build and compiled-asset/API runtime smoke passed. Six secret/history scanner tests and tracked-file credential scan passed (214 files; not a full historical audit). Existing large JS bundle warning remains. Browser smoke assertions extended for website-only pages and mixed target selection; actual Chromium launch failed because its executable is missing behind the installed launcher. Real browser verification remains pending. Tests used disposable storage and injected providers; no production data, external AI, real GitHub deployment imports or paid services used.
- No GitHub push, workflow dispatch, live environment change or redeployment performed. Review and explicit approval required before publication; hosted browser verification should precede staging deployment.

- Reconciled pending website update after Younes's PR #1 merged into main at `4b61c64110e950e4e80daf5ce956aa72d124a763`. Applied the exact two-file merge delta without losing either local website changes or the stale incident-search fix and browser regression. Rechecked 11 frontend tests, build, browser-script syntax and 214-file credential scan; all passed. Browser execution remains pending. The old verification branch is five commits ahead and three behind by history; direct tree comparison identifies only these two PR files and the ledger as different. No remote refs changed.
- Verification branch synchronized non-destructively with merged main at `098183d796772571436fe2cf5f18d8d22107f886`; identical trees. Hosted browser verification [51834464794](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51834464794) passed including Younes's incident-search regression, before the standalone website dashboard update. User authorized publishing the pending update after its hosted verification.
- Hosted browser verification [51835200088](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51835200088) passed on `bdc54121ebc9da7695c9612e3517c914be286e82`: locked install, credential scan, frontend regression tests, production build and Chromium smoke including website-only/mixed-workspace routes and merged PR #1. Promote identical application/test code with this ledger-only evidence update. Main CI remains the full backend/container verification gate; live Render deployment is separate.


## 2026-12-26 — Next improvement roadmap (planned, not implemented)

Baseline: main `eb45866c0141d7df1bdf4c2fe6f0759c7e9a69d1`; [full main CI](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51835365144) passed. Live redeployment is separate. Prior implementation and verification records above are retained.

| Priority | Improvement | Acceptance criteria |
| --- | --- | --- |
| P0 | Secure self-service website onboarding | Domain ownership verification, tenant quotas, abuse prevention, DNS/IP pinning and SSRF protections; no unrestricted outbound access. |
| P0 | Independent team workspaces | Explicit workspace membership and resource-scoped roles; migration and cross-tenant denial tests; preserve personal workspaces. |
| P0 | Continuous monitoring reliability | Detect stale checks, sleep and monitoring gaps; never represent missing samples as uptime; document free-host limitations. |
| P0 | Advanced health checks | Bounded GET/HEAD, configurable expected status, bounded response validation and TLS expiry checks; preserve egress protections. |
| P0 | Incident alert management | Configurable preferences, acknowledgement, deduplication and verified recipients; retain durable delivery and recovery alerts. |
| P1 | Automatic GitHub deployment tracking | Authenticated signed webhooks, replay protection, idempotency and repository/workspace binding; preserve manual import. |
| P1 | Evidence-based root cause analysis | Correlate available logs, metrics, deployments and configuration changes; distinguish association from causation. |
| P1 | Incident memory improvements | Improve historical matching, retention/deletion and stale vector cleanup; deterministic fallback without AI. |

Additional backlog:
- High: bounded historical log retention/search, Docker onboarding wizard, incident assignment/resolution, backup failure alerts, Relay self-monitoring.
- Medium: Discord/webhook notifications, opt-in public status pages, maintenance windows, dependency/service mapping, approval-controlled rollback, bring-your-own AI provider (verify credential scope).
- Future: OpenTelemetry integration.
- Frontend: global search, Ctrl+K command palette, interactive timelines, application detail dashboards, notification centre, onboarding guidance, code splitting and clear monitoring/AI availability indicators.

Recommended implementation order: (1) secure website onboarding, (2) independent team workspaces, (3) advanced health checks, (4) GitHub deployment webhooks, (5) configurable incident alerts. Address monitoring-gap visibility before claiming continuous coverage.

Guardrails: no paid services without approval; free Render sleep cannot guarantee 24/7 monitoring. AI remains optional. Preserve Docker/Kubernetes/AWS and website-only functionality, existing authentication, tenant isolation, SSRF controls and remediation approvals. No fake metrics. Test with external AI disabled, website-only and infrastructure/mixed accounts, cross-tenant negative cases, browser and CI verification. Record evidence and limitations for each completed item; do not mark planned work complete. No implementation or redeployment authorized by this roadmap entry alone.

## 2026-12-26 — Simplified infrastructure and hosting onboarding

Implemented on top of main `3c08519a7c38e0aacf102e94b5d66a0ef3e45408`, retaining all earlier website-only and infrastructure workflows.

- Docker: packaged connector Dockerfile and copyable remote-build/run commands; no manual repository checkout or host Node.js installation. Existing one-time pairing, encrypted scope, sanitized telemetry, account-bound 30-day connector sessions and revocation preserved. Docker socket access remains root-equivalent despite a read-only mount; this is disclosed in the UI. No public image was published; strict daemon read permissions require a customer authorization proxy/plugin.
- Kubernetes: outbound namespace-specific pod collector, reuse of the code/session protocol, fixed read-only pod inventory, projected token/cluster CA, readiness and known failure observations. Generated manifest includes a dedicated Role and ServiceAccount, hardened pod, resource limits and memory-backed session. No cluster-wide access, raw logs, CPU/memory or actions in outbound mode. Replacement pods and expired sessions require re-pairing. Existing direct credential flow preserved.
- AWS: downloadable CloudFormation read-only role template, account-specific external ID, regional policy and operator role binding. Existing STS trust probes, workload credentials and per-account role allowlist remain mandatory. Live AWS access is not verified and API usage can incur AWS charges.
- Render/Railway/Vercel: encrypted, tenant-scoped connections to fixed deployment read endpoints; latest 20 real deployment records and status, deterministic assistant context, no runtime health/telemetry fabrication or mutations. Provider tokens may grant wider rights than Relay uses; use narrowly scoped tokens and revoke on disconnect. Provider API polling/alerts and real credential tests remain pending.
- Websites: opt-in APP_HEALTH_SELF_SERVICE enables ownership challenge via exact DNS TXT or bounded public HTTPS file verification, 30-day owner/hostname lease, existing quotas and rate limits, DNS pinning and HEAD-only SSRF-protected probes preserved. Existing allowlisted sites still work. No unrestricted user-selected URLs or paid services.
- Verification: existing 155 backend tests plus first four onboarding tests passed in full suite (159/159); expanded onboarding suite (5/5) separately passed, including public DNS pinning, redirect refusal, tenant isolation, ownership expiry and provider reads. Frontend 12/12 passed including generated Kubernetes RBAC and existing website-only views; production build succeeded with existing bundle size warning. Scanner regressions 6/6 passed. Local Chromium executable missing; GitHub browser and Docker image build verification required before main promotion. No live provider credentials or infrastructure used. Free Render auto-deploy disabled; redeploy only after verification. User explicitly approved verification branch, main promotion and redeploy on existing free instance.
- Hosted verification passed on exact application commit `019034778755152c8ee9b1c485a93148a614d1fc`: [full CI 51963890811](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51963890811) passed locked installs, all 160 backend tests, 12 frontend tests, credential scanner, lint/syntax, production build, runtime smoke, application and Docker connector image builds, isolated container smoke, disposable Qdrant smoke and dependency security audit. [Browser 51963890833](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51963890833) passed Chromium against disposable real backend, including existing website-only/mixed-workspace behavior plus Docker setup command, Kubernetes setup text, AWS downloadable template, Render scoped connection and hosting deployment list with fixture provider responses. Promote identical application code plus this ledger-only evidence. Live provider credentials remain untested.

## 2026-12-26 — Shared dropdowns and persistent paired Docker scope

- Applied against GitHub main `01e442d47362bc58dc1c97459d567a9fae68da1c`.
- Replaced native selects and existing theme/workspace/role menus with a shared neutral keyboard-operable, searchable dropdown, with viewport-aware portal placement and light/dark theme support.
- Paired Docker scope supports all host containers or selected exact container IDs, including paused empty selection, saved in tenant-owned storage independently of the browser and connector session. Owner-only configuration and authenticated connector catalog polling. Protocol v2 fetches scope before stats/log collection and uses a generation to reject stale snapshots. Backend filters inventory, metrics/logs, incident timeline, retrieval, assistant history and notifications; excludes queued alert delivery outside scope. Prior history is retained, not falsified or deleted. Existing all-host mode and Kubernetes/direct credential behavior preserved. Legacy connectors in selected mode cannot submit telemetry until upgraded; reuse the active session volume. Exact IDs require reselection after recreation; bounded discovery is 100 containers. Docker socket privilege is not reduced by selection.
- Local verification and hosted CI evidence recorded separately after checks. No paid services, external AI, real Docker host or cloud credentials used in regression tests.

- Local verification: 162/162 backend, 12/12 frontend and 6/6 scanner tests passed; TypeScript/Vite production build, tracked-file credential scan (228 files) and compiled-asset/API runtime smoke passed. Browser and container builds pending hosted CI.

- 2026-12-27: Initial full CI passed ([51967667771](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51967667771)); browser CI ([51967667794](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51967667794)) caught team-role keyboard focus handling. Replaced delayed focus with synchronous layout focus and added explicit browser assertions for Viewer → Analyst keyboard navigation. Local frontend regression suite (12/12), build and tracked credential scan passed. Hosted re-verification required before deployment.

- Hosted verification passed on corrected application commit `895815e64a283ac08526d28545aa3d51589bdf3a`: [Relay CI 51993839463](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51993839463) and [browser smoke 51993839527](https://github.com/vedant-nage/Relay-AI_Devops_Assistant/actions/runs/51993839527) both succeeded. Browser checks included team-role keyboard focus, authenticated connector catalog, selected-container save, protocol-2 snapshot filtering, and dashboard inventory. Promote identical tested application code plus this documentation-only evidence to main; deploy to the existing free Render service separately.
