# Relay · AI DevOps Copilot

## Run the full application

Use Node.js 24. From the repository's backend folder, run these commands.

    npm ci
    npm test
    npm --prefix ../frontend ci
    npm --prefix ../frontend run build
    npm start

Open http://127.0.0.1:5000 and choose **Explore demo workspace**. Use the numeric address because the server checks the Host header. After the first build you can use npm start. Rebuild with npm --prefix ../frontend run build after editing the React client. For hot reload, run npm run dev from backend and npm run dev from frontend in separate terminals, then open http://127.0.0.1:5173.

Follow **Needs attention → checkout-api → Investigate**. Ask “Restart it” and review or reject the simulated action. For Kubernetes select Production and ask “Scale orders to 3”. The simulator intentionally changes state to show verification. A restart in a real environment might leave the original cause unresolved.

For an offline browser-only walkthrough open frontend/Relay-preview.html from the repository. Regenerate it from backend with npm --prefix ../frontend run preview. This file runs entirely on sample data and resets on reload. No credentials or servers are used.

## Real connections

Register a separate account. The live dashboard starts empty. Copy ../.env.example to .env in backend and restart after changing settings. Never put secrets in chat or commit a populated configuration file. Remove legacy keys and settings you no longer use. In the browser choose Connections → Connect. Credentials stay on the backend after submission. Disconnect removes the stored connection, but the provider still owns the credential. Revoke it there as well.

- Docker requires an administrator-approved reachable HTTPS origin in DOCKER_ORIGINS and a valid client certificate, key and CA in PEM format. Only use a trusted environment. Docker credentials can grant extensive host permissions. Prefer an API proxy with restricted operations. No socket mount is used.
- Kubernetes requires an origin in KUBE_ORIGINS, a namespace, a scoped bearer token and optional custom CA. Use a service account with list/get rights for pods and deployments. Pod logs, nodes and services need separate access. Scaling needs patch permission on the chosen deployment. No arbitrary kubeconfig scripts are executed.
- Origins are comma-separated HTTPS origins with no trailing slash or path. Allow only endpoints under your control. Use stable hostnames. Private networks need secure connectivity to the server. There is no outbound connector bundled.
- AWS uses explicit credentials, including a session token where required. Choose a commercial region such as ap-south-1. Identity verification and EC2 inventory must succeed. “List buckets” also needs S3 list permission. This version is read-only for AWS. EC2 inventory reports instance states, not application health.

## How the assistant works

The selected connection determines the agent. Ask “Show running containers”, “List images”, “Why is checkout-api restarting?”, “Show unhealthy pods”, “List services”, “List nodes” or “List buckets”. Resource names are exact. Follow-ups such as “Restart it” refer to the previous target on that connection. Choose New chat for separate context. Recent threads are grouped from the latest 80 stored messages across the account. Normal requests run locally with rules. The only changes are an explicit Docker restart and Kubernetes deployment scaling to 1–20 replicas. Users must enable changes for the connection. Every proposal is scoped to a user, connection version and target, expires after five minutes and is consumed on approval or rejection. An immediate follow-up checks current state. Check Activity and refresh if readiness is pending. Approval by a second person is not implemented.

Set AI_PROVIDER=ollama and OLLAMA_MODEL to an installed model, or set AI_PROVIDER=groq with GROQ_MODEL and GROQ_API_KEY. Ollama must be reachable on the server loopback address at port 11434. The optional AI tool selection mode sends a redacted question only after confirmation. The model can choose from a small list of read intents. Use the separate explanation button to send the displayed diagnostic summary, capped at 2,400 characters. Raw Docker and Kubernetes log lines and event message text are withheld. Diagnostic labels and environment variable names (never values) may be included. Inspect manually entered questions and resource identifiers before sharing them. Secret detection is defense in depth and cannot identify every secret in arbitrary user text. Model output cannot execute operations. AI_CALL_LIMIT defaults to 10 attempts per user per process. AI_TOTAL_CALL_LIMIT defaults to 50 attempts across all users of a process. A ten-minute cache reuses responses. Model statistics and budgets reset on restart. See [optional incident analysis](ai-assistance.md) for the review workflow and limitations.

## AI Assistant and tool execution

Choose the environment in AI Assistant. Local checks use exact resource names, patterns and follow-up references. Ask AI is a separate question and answer mode. Review the question and optional latest evidence before submission. The latest evidence can be removed. Answers are advisory. Model routing is restricted to approved read operations. Live tool activity polls the server during a request and shows the operation, duration, status and a limited summary. Fast operations may first appear as completed. The latest evidence is labeled separately. Demo execution uses fixtures only.

## Resource management and monitoring

Docker includes containers, images, volumes and networks. Kubernetes includes pods, deployments, nodes, services, namespaces and recent events. Permissions for optional views are checked by the provider. Manage opens the selected resource. Follow Inspect and view logs to investigate, View metrics to chart a container or pod, and Preview for supported changes. Kubernetes events require list permission in the selected namespace. Node and namespace lists require additional cluster-level access.

Monitoring covers 15 minutes, one hour, one day and seven days. Docker and Kubernetes are sampled only for the selected resource while Monitoring is visible. Local samples are retained for seven days. There is no always-on collector or background notification service. Docker network and disk rates need two nearby samples. Disk I/O measures throughput, not free space. Kubernetes pods need metrics.k8s.io access for CPU and memory. CPU uses a single-core reference. AWS uses cloudwatch:GetMetricData for EC2 CPU and standard network and disk metrics. Missing values stay blank. A CPU indicator uses the latest recent reading, not a prediction. The offline preview uses illustrative series and resource states. A real connection requires a reachable remote endpoint or scoped AWS credentials. No local connector, GitHub or Linux agent is required.

## Storage and deployment

The default development store is SQLite with an automatically generated local .vault-key. Back up the key separately and protect both files. Keep the same key when restarting. To use MongoDB, set MONGO_URL and VAULT_KEY. Generate a fresh key once with this command and save its output as VAULT_KEY in .env.

    node -p "require('node:crypto').randomBytes(32).toString('hex')"

For a local Docker Compose installation, switch to the repository root, copy .env.example to .env, set unique VAULT_KEY, MONGO_ROOT_PASSWORD and MONGO_APP_PASSWORD values and run docker compose up --build. See [security boundaries](security.md) before upgrading an existing Compose database. The Compose database uses a named volume and has no published host port. This configuration is for local development. It does not migrate SQLite data automatically. Do not run multiple replicas with process-local limits.

## Limits and rollout

This is a development build. Keep it on a trusted workstation until reviewed. For a shared environment require HTTPS, set PUBLIC_ORIGIN to the exact HTTPS origin, restrict registrations using INVITE_CODE, disable demos with DEMO=false, secure database access, restrict network egress and set log retention. Use individual credentials for each account. Session cookies last eight hours. Connections use AES-256-GCM. Conversations and audit metadata, including diagnostic summaries, are readable in the database. Older database records may still contain previously saved excerpts. Review historical data and rotate credentials if exposure is suspected. History displays the latest 80 entries. Snapshots refresh every minute while the overview or connection view is visible. API and model calls have timeouts. Background monitoring and read-only paired Docker connectors are available. Automatic retries of changes, SSO, hosted deployment and a full production security assessment are not included.

## Docker log analysis

Open Docker → Containers → Manage. The panel reads the latest 60 lines on
open and five seconds after each response until closed. It is a rolling
snapshot, so high-volume logs can move out of view between reads. Demo
connections use simulated data. No log history is stored by the panel.

The analyzer checks explicit application errors against Docker Config.Env.
Only the variable name and status are shown. A present variable may still
have the wrong format. A Docker OOM kill takes priority, followed by
configuration errors and known failure patterns. A restart loop alone is
a symptom. Unknown failures have no inferred cause.

## Source layout

See the [backend README](../README.md) for the active module structure.
Historical files are preserved separately in [legacy](../legacy/README.md).
