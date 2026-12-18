# Relay backend

Relay connects to Docker, Kubernetes and AWS to inspect application health,
diagnose failures and propose supported infrastructure changes for user approval.
The React client lives in the sibling [frontend directory](../frontend/README.md). Express can serve its compiled build.

## Quick start

From this directory, use Node.js 24.

```sh
npm ci
npm test
npm --prefix ../frontend ci
npm --prefix ../frontend run build
npm start
```

Open http://127.0.0.1:5000. See [local development and deployment](docs/local-development.md)
for configuration, credentials, demo mode and Docker Compose.

## Directory layout

| Path | Responsibility |
| --- | --- |
| `src/app.js` | Express application factory and middleware registration |
| `src/server.js` | Environment loading and HTTP server startup |
| `src/config/` | Session lifetime and provider credential validation |
| `src/routes/` | Authentication, workspace, connections, monitoring, assistant and action endpoints |
| `src/middleware/` | Session loading, workspace authorization, request traces and error handling |
| `src/providers/` | Docker, Kubernetes, AWS and shared HTTPS transport |
| `src/agents/` | Local investigation and intent handling |
| `src/diagnostics/` | Log analysis, root cause patterns, environment checks and redaction |
| `src/monitoring/` | Metrics conversion and execution traces |
| `src/services/` | Optional AI model integration |
| `src/storage/` | SQLite or MongoDB persistence and credential encryption |
| `src/demo/` | Simulated infrastructure and telemetry |
| `src/utils/` | Common request assertions |
| `tests/unit/` | Diagnostic rules and log decoding |
| `tests/integration/` | HTTP API and local TLS provider fixtures |
| `docs/` | Development and operational documentation |
| `legacy/` | Inactive earlier source and static UI preserved for reference |

All API paths are registered in `src/routes/` or the run-trace middleware.
The app factory controls their registration order. Provider implementations
share a narrow interface used by the routes and investigation agent.
The legacy directory is excluded from the running application and Docker build.

## Checks

```sh
npm test
npm --prefix ../frontend run build
npm --prefix ../frontend run preview
```

The third command generates an offline HTML demo. Build artifacts, installed
dependencies, local databases and secret configuration should remain untracked.

See [security boundaries](docs/security.md) for credential handling and deployment precautions.
