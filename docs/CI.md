# Relay validation pipeline

The GitHub Actions workflow at `.github/workflows/relay-ci.yml` is a CI and
container-build foundation, not an automated deployment pipeline.

## Triggers and safety

- Pushes to `main`, pull requests targeting `main`, and manual dispatch.
  Ordinary feature-branch pushes without an open PR do not trigger it.
- One standard Ubuntu runner, a 15-minute job deadline, and cancellation of
  superseded runs per workflow/ref. No scheduled runs, matrix, artifact uploads,
  dependency cache, registry pushes or production deployment.
- The checkout/setup actions are pinned to full commit SHAs; repository token
  access is read-only and checkout does not persist credentials.
- No repository secrets are supplied. AI, email alerts, background monitoring,
  scheduled backups and AWS instance metadata access are disabled; tests use
  their own local or injected fixtures. The image smoke test has no external
  network and explicitly creates an in-memory database with no provider access.
- The build downloads dependencies and a public Node base image. There are no
  paid-service integrations. A **private** repository's hosted runner usage
  consumes the owner's included GitHub Actions allowance and may incur charges
  if exhausted. Before enabling hosted runs, verify the remaining allowance
  and configure an enforced zero-overage spending limit in GitHub billing.
  A job timeout caps an individual job, not account-wide usage.

## Checks

1. Test the offline tracked-file credential scanner and scan the checkout.
2. Install backend and frontend dependencies with `npm ci`.
3. Run configured lint scripts (neither application currently declares one);
   also syntax-check active backend JavaScript and test files.
4. Run backend unit/integration tests and build the frontend.
5. Start an isolated in-memory application and verify the dashboard, built
   JavaScript asset and the unauthorized API response.
6. Build the production Dockerfile locally on the runner; run the same
   smoke test in an ephemeral container with networking disabled.
7. Audit the backend, frontend and disposable-lab lockfiles with `npm audit`,
   failing on high/critical advisories or audit service errors. Lower-severity
   findings are reported without failing the threshold.

The narrow built-in credential scan reports rule names and paths but never
matched values. It checks likely token formats, encryption keys and sensitive
tracked filenames. It does not scan historical commits, all possible secret
formats, binaries, or image OS vulnerabilities. Treat any findings as sensitive
and rotate exposed credentials; never add real credential material to tests.

## Reproduce locally

Run from a clean checkout with Node.js 24, npm and (for container checks)
Docker. No real infrastructure or production credentials are needed.

```sh
node --test scripts/ci/scan-secrets.test.cjs
node scripts/ci/scan-secrets.cjs
npm --prefix backend ci --no-audit --no-fund
npm --prefix frontend ci --no-audit --no-fund
npm --prefix backend run lint --if-present
npm --prefix frontend run lint --if-present
find backend/src backend/scripts backend/connector backend/tests -name '*.js' -type f -print0 | xargs -0 -r -n 1 node --check
AI_PROVIDER=off npm --prefix backend test
npm --prefix frontend run build
node backend/scripts/ci-smoke.js
docker build --tag relay-ci:local .
docker run --rm --network none --entrypoint node relay-ci:local scripts/ci-smoke.js
npm --prefix backend audit --package-lock-only --audit-level=high
npm --prefix frontend audit --package-lock-only --audit-level=high
npm --prefix lab audit --package-lock-only --audit-level=high
```

The hosted check is named **Tests, build and security checks**. Once a hosted
run has been verified, the repository owner can elect to require it in branch
protection/rulesets (subject to account capabilities). This change does not
modify repository settings, deploy infrastructure, publish images, or enable
live AWS/Kubernetes/Docker/SMTP integration tests. Staging, production release
approval, image scanning and rollback remain later work.
