# Read-only connections

Run the API and frontend as described in the root README. Sign in with a real local account. Choose Connections, then Connect. Existing direct connections remain supported. No external accounts are required for the fixture tests.

## Docker

Run `node backend/connector/docker.js` from the repository root on a machine with Docker CLI access. It uses the current Docker context. Review that context first. In Relay choose Docker, enter a name and generate a one-time code. Enter it at the connector prompt within five minutes. Use a private terminal. For a remote Relay server, pass its trusted HTTPS origin as the first argument. Refresh Connections after pairing.

The process runs fixed read-only Docker CLI operations. It sends container IDs, names, status, CPU and memory readings, and recognized error indicators. Avoid secrets in resource names. It sends no raw logs, environment values or Docker credentials. No Docker socket is mounted in Relay. The connector itself needs trusted Docker access. Up to 100 containers are sampled. The connector waits 20 seconds between healthy scans and 10 seconds when a failure signal is present; temporary failures retry with bounded exponential backoff. Snapshots older than one minute are unavailable. This mode has no restart, image, volume or network controls. Disconnect or change the account password to revoke. Unclaimed codes also expire on browser logout. Established read-only sessions survive browser logout and Relay restarts, and expire after 30 days. The server stores a token digest and sanitized snapshot, not the raw bearer token. A database restore deliberately invalidates all connector sessions. Remove stale links before pairing again. Use a single backend instance. To retain the token across connector process restarts, set RELAY_CONNECTOR_SESSION_FILE to a private, dedicated path before pairing. The file is created exclusively with mode 0600 on Unix; restrict ACLs on Windows. It is bound to the Relay origin and Docker context. Do not commit or share it. Without this setting the connector can reconnect to Relay while the process runs, but starting a new collector requires pairing.

## AWS

For local tests run `npm --prefix backend test`. The STS fixture makes no AWS calls. For live use, give the backend a dedicated AWS workload identity allowed to call sts:AssumeRole only on approved target roles. Configure the target trust policy to allow that principal with a StringEquals condition on sts:ExternalId matching the account ID displayed by Relay. Give the role ec2:DescribeInstances and optionally cloudwatch:GetMetricData or s3:ListAllMyBuckets. CloudWatch usage can incur charges.

Set RELAY_AWS_ROLES in the backend environment to a JSON object mapping each Relay user ID to its allowed role ARNs. For example, replace both placeholders in the following value.

```json
{"RELAY_USER_UUID":["arn:aws:iam::123456789012:role/RelayReader"]}
```

Restart the backend. Enter region and role ARN in Connections. Only that configuration is saved for role mode. STS issues 15-minute credentials on demand. The backend needs its own AWS identity even when using Compose.

## Kubernetes

Use a trusted cluster and a namespace you administer. Replace team below as needed.

```sh
kubectl apply -n team -f deploy/kubernetes/relay-reader.yaml
kubectl create token relay-reader -n team --duration=30m
```

Set KUBE_ORIGINS on the backend to the approved HTTPS API origin. Enter that origin, namespace, temporary token and optional cluster CA in Connections. The token is encrypted in the vault. The cluster checks the signature and permissions during connection testing. Replace the token manually before expiry. Relay accepts tokens issued for at most an hour. The manifest grants namespace-scoped reads including pod logs. It grants no secret reads, cluster-wide listings or scaling. Relay also blocks Nodes, Namespaces and write operations for this authentication mode, even if the token has broader permissions. Check for additional bindings before use. Disconnect and remove the binding to end access.
