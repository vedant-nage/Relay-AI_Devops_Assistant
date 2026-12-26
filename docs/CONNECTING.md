# Connect an application to Relay

Use **Integrations → Connect** for infrastructure and deployment providers, or **Applications → Add application** for a public HTTPS endpoint. No AI provider is required.

| Provider | Setup | Data available in this version |
| --- | --- | --- |
| Public website | Enter URL. If not allowlisted, prove ownership with the displayed TXT record or verification file (requires operator enabling APP_HEALTH_SELF_SERVICE). | HTTP status, measured latency, observed success rate, incident/recovery and optional email alerts |
| Docker | Run the two displayed Docker build/run commands on the host, then enter the one-time pairing code. No host Node installation or manual checkout. | Container inventory, health, supported metric samples and locally derived log diagnostics |
| Kubernetes | Generate a code, download the namespace-specific manifest, review it, and run `kubectl apply -f relay-kubernetes.json` within five minutes. | Pod inventory, readiness/failure observations. No metrics, raw logs or remediation in outbound mode. Existing direct namespace-scoped credential mode remains available. |
| AWS | Upload the downloadable CloudFormation JSON template in your own account, provide the trusted Relay workload role ARN, your Relay external ID and region, then submit the stack's RoleArn output. | Existing EC2 and S3 inventory and CloudWatch metrics only once the operator identity and role binding are configured. |
| Render | Create a narrowly scoped workspace API key granting deployment reads, copy the deployed service ID (srv-…), and test/save. | Latest 20 provider deployment records, latest deployment status and deterministic diagnosis |
| Railway | Create an environment-scoped project token; copy project, environment and deployed service IDs from your project. | Latest 20 deployment records and latest deployment status |
| Vercel | Create a project-scoped token; copy project ID (prj_…), optional team ID for team context. | Latest 20 deployment records and latest deployment status |

Hosting connections make only fixed read operations (Railway uses a fixed GraphQL query) to official provider APIs, reject redirects, limit response size and deadline, and store tokens encrypted in the workspace. Do not use account-wide credentials. Some project-scoped tokens still permit mutations at the provider; use minimum scope and revoke them in the provider dashboard when disconnecting. Relay never sends provider write operations. These links do not yet supply runtime CPU, memory, logs, continuous provider polling, or deployment-failure emails. Successful deployment is not proof of uptime; add a public website monitor separately. At least one deployment must exist to verify a hosting connection.

## Docker security and lifecycle

The displayed build command obtains the public repository source as a Docker build context; no local clone or Node installation is needed. The connector image includes Docker CLI and the existing outbound-only collector. Build before generating the short-lived code. Run on the actual Docker host (including Linux-container mode of Docker Desktop). Keep the container running; detach with Ctrl+P then Ctrl+Q. Stop and remove the connector container to disconnect; remove its named session volume only when deliberately re-pairing. The 30-day session is revoked by disconnecting in Relay or changing account credentials.

Docker socket access itself is root-equivalent; a read-only filesystem bind mount is not an HTTP authorization boundary. Only run reviewed connector code on your own host. It executes fixed read CLI commands and never executes server-supplied commands. For strict daemon-level least privilege, use your own authorization proxy/plugin with read-only commands allowed. Do not expose port 2375. A pre-published registry image is not required and has not been published.

## Kubernetes security and lifecycle

Use an existing namespace and a kubeconfig with permission to install its ServiceAccount, Role, RoleBinding, ConfigMap, Secret and one Deployment. The collector's own service account can only get/list pods in that namespace and has no access to secrets, logs, writes, other namespaces or the cluster admin role. The projected service account token is read locally and never sent to Relay; the pod sends only normalized snapshots over TLS. Cluster policy must permit DNS, its Kubernetes API and outbound HTTPS to Relay. The temporary pairing file is a Kubernetes Secret; the downloaded manifest contains a one-time code, so do not commit or share it. The in-memory session volume survives a container restart in the same pod, not pod replacement. For re-pairing disconnect the old link and delete the namespace-scoped `relay-collector` Deployment, Secret, ConfigMap, RoleBinding, Role and ServiceAccount before installing a fresh manifest. No PVC or new cluster required. Namespace resource usage still depends on your existing cluster.

## AWS prerequisites

AWS integration deliberately retains the existing dedicated-role allowlist, external-ID negative trust probes, restricted STS session policy and read-only operation set. The operator must have a trusted AWS workload principal, configure source AWS credentials, and register your role ARN under your Relay account ID in RELAY_AWS_ROLES. CloudFormation does not establish those operator prerequisites. The template creates only an IAM role/policy, not EC2 instances. Existing AWS API calls such as CloudWatch metrics may incur charges according to your account. Do not test against a billable AWS account without approval.

### Docker monitoring scope (paired collector)

Choose **All host containers** or **Selected containers only** when generating a
Docker pairing code. After pairing, open Integrations → Manage monitored
containers. Search discovered container names, select the exact containers and
save. An empty selection pauses container monitoring. Discovery sends only
container IDs/names; selected mode runs stats and bounded logs exclusively for
the selected IDs. Recreated containers receive new IDs and must be selected
again. The selected scope is stored in the workspace, not only in the browser.
Changes invalidate prior connector snapshots and assistant conversations.

Existing Docker collectors continue all-host monitoring. For selected mode,
rebuild the connector using the current setup command, stop and remove only
the old connector container, and run again using the same
`relay-connector-session` named volume. Do not remove the volume; the active
token is retained until expiry or revocation. Legacy collector snapshots in
selected mode contain no accepted telemetry until the upgrade. Direct
credential Docker connections keep their original behavior; this feature
targets paired Docker collectors. Docker socket privileges remain unchanged.
