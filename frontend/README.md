# Relay frontend

The public landing, authentication, onboarding and authenticated dashboard use
React, Vite, TypeScript (with existing JSX components), Tailwind and local
shadcn-style primitives. The existing Express API remains the source of truth.

```sh
npm ci
npm run dev
```

With the backend running at http://127.0.0.1:5000, open
http://127.0.0.1:5173 for frontend development. Vite proxies relative API paths.
Production uses the same-origin compiled client served by the backend.

- `/#/` — public landing. The explicitly labelled product demonstration uses
  illustrative sample data, not customer records.
- `/#/login`, `/#/register`, `/#/forgot` — account flows use backend sessions and
  email routes; existing email links using `#verify=...` or `#reset=...` are
  captured before routing.
- `/#/app/overview` and other dashboard routes — actual inventory, metrics,
  connections, incidents, deployments, diagnostics, approvals and settings.
  Applications means existing per-connection health monitoring, not application
  CRUD. Team workspaces are delegated access to an owner's resources, not
  independent organizations. UI guards supplement, never replace, backend
  authorization. Network requests use session cookies and the existing workspace
  header; no API credentials are stored in the browser.
- `npm run build` — type-check new TypeScript and compile production assets.
- `npm test` — static component and routing regression tests plus real local
  HTTP API-client tests. Install backend dependencies as well before running.
- `npm run preview` — generate the existing standalone simulated
  `Relay-preview.html`; do not use it as the production client.

## Browser smoke test

With Playwright and Chromium available locally, run:

```sh
RELAY_PLAYWRIGHT_MODULE=/absolute/path/to/playwright npm run test:browser
```

If Playwright is already resolvable, omit the module override. Set
`RELAY_CHROMIUM_PATH` to use an installed compatible Chromium executable.
The script builds and serves the real frontend against a disposable in-memory
backend, uses fake provider adapters, disables external AI, and writes
screenshots to the OS temporary directory. No real provider credentials or
network services are required. This optional tool is not added to the production
dependency lock; the dedicated manual/verification-branch workflow installs it temporarily on a standard runner.
