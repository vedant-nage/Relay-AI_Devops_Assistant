# Relay · AI DevOps Copilot

Relay helps developers inspect Docker, Kubernetes and AWS resources, identify
likely causes of failures and review supported corrective actions.

## Repository structure

- [backend/](backend/README.md) — Express API, infrastructure providers,
  diagnostics, monitoring, authentication and persistence.
- [frontend/](frontend/README.md) — React dashboard, assistant interface,
  monitoring views and offline demo.

Each project has its own package manifest and lockfile. Shared deployment files
(Dockerfile, docker-compose.yml and .env.example) are at the repository root.

## Local development

Use Node.js 24. From the repository root, install both projects.

```sh
npm --prefix backend ci
npm --prefix frontend ci
```

Start the API in one terminal.

```sh
npm --prefix backend run dev
```

Start the React development server in another terminal.

```sh
npm --prefix frontend run dev
```

Open http://127.0.0.1:5173. The development server proxies API requests to
http://127.0.0.1:5000 and keeps the backend's session and origin checks in place.

## Production-style local run

```sh
npm --prefix backend test
npm --prefix frontend run build
npm --prefix backend start
```

Open http://127.0.0.1:5000. Express serves the compiled frontend from
`frontend/dist/` alongside the API. The Docker Compose setup builds each
project independently and packages the static client with the backend in one
image. See [deployment and configuration](backend/docs/local-development.md).

## Docker Compose

From the repository root, copy `.env.example` to `.env`, set a unique
32-byte hex value for `VAULT_KEY`, `MONGO_ROOT_PASSWORD` and `MONGO_APP_PASSWORD` (three different values), then run:

```sh
docker compose up --build
```

The backend uses a dedicated database user with read/write access only to Relay. Existing unauthenticated MongoDB volumes need the migration described in [security documentation](backend/docs/security.md) before starting the updated Compose configuration. No volume should be deleted. The backend and MongoDB are run by Compose. The frontend is built in its
own build stage and served by the backend on port 5000. For a local backend
without Docker, copy the environment example to `backend/.env` if needed.

See [read-only connection setup](backend/docs/delegated-access.md) for Docker pairing, AWS roles and Kubernetes service accounts.

## Local testing lab

Run `node lab/start.js` with local Docker Compose for the [ten-scenario testing lab](lab/README.md).

See [diagnostics and recovery](backend/docs/diagnostics.md) for supported log formats, failure classification and verification limits.

See [optional AI-assisted incident analysis](backend/docs/ai-assistance.md) for the reviewed, bounded multi-resource workflow and model usage limits. AI remains off by default.

See [account verification and recovery](backend/docs/account-security.md) for SMTP configuration and the existing-account migration procedure.

See [database backup and recovery](backend/docs/database-backup.md) for encrypted
backups, retention and recovery into an isolated destination. Configure a
separate backup key and keep off-host copies before enabling production use.

See [API rate limiting](backend/docs/rate-limiting.md) for per-user and
per-IP request quotas, endpoint policies, and trusted reverse proxy configuration.

## Continuous integration

See [CI validation and safety limits](docs/CI.md) for the automated test,
security and container-build workflow. Production deployment is not automatic.

### Incident intelligence

See [incident timeline, GitHub deployment import, application health checks and optional self-hosted Qdrant](docs/INCIDENTS.md) for configuration and safety limits.

Deployment-critical backend configuration (workspace delegation, direct
provider network policy, AI fallback, and restart/shutdown behavior) is
documented in [backend/docs/deployment-hardening.md](backend/docs/deployment-hardening.md).
