# Relay Testing Lab

With Node.js 24 and Docker Compose running on your local machine, run from the repository root:

```sh
node lab/start.js
```

The launcher builds a disposable Node runner, starts PostgreSQL and Redis, and tears down its own randomly named project including temporary volumes. The first build downloads images and packages. Use a local Docker context. No cloud accounts, application .env file, host Docker socket mount or published ports are required.

The runner creates a separate in-memory Relay account, pairs a test connector and passes controlled application errors through the connector, snapshot API, diagnostic endpoint and chat. The Docker CLI responses are fixtures even inside Compose. This checks the data path without access to host containers. It does not test Docker Engine, real deployments, retained log windows or cloud integrations.

| Trigger | Expected outcome |
| --- | --- |
| Missing database configuration | DATABASE_URL warning |
| PostgreSQL client sent to a closed loopback port | Connection refused |
| Incorrect password on disposable PostgreSQL | Database authentication failure |
| Redis PING sent to a closed loopback port | Redis connection refused |
| Second listener on the app port | Port conflict |
| Invalid API bearer token | HTTP authentication failure |
| Missing Node module | Missing application module |
| Three child processes exit with errors | Restart-loop symptom, cause unknown |
| Local TCP server accepts but never answers | Dependency timeout |
| Synthetic OOMKilled marker | Memory pressure |

A healthy HTTP request checks PostgreSQL SELECT 1 and Redis PING before and after faults. The runner replaces each fault snapshot with a clean snapshot and checks for stale findings. It checks generated secret markers in connector rows, response bodies and workspace history. A marker leak, failed control or fewer than eight recognized scenarios fails the run. This is a controlled regression suite, not a production accuracy estimate or a guarantee of zero leakage. No real container is killed or exhausted.
