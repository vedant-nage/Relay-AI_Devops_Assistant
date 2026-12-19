# Read-only connections

Run the API and frontend as described in the root README. Sign in with a real local account. Choose Connections, then Connect. Existing direct Docker and Kubernetes connections remain supported. AWS requires an approved IAM role. No external accounts are required for the fixture tests.

## Docker

Run `node backend/connector/docker.js` from the repository root on a machine with Docker CLI access. It uses the current Docker context. Review that context first. In Relay choose Docker, enter a name and generate a one-time code. Enter it at the connector prompt within five minutes. Use a private terminal. For a remote Relay server, pass its trusted HTTPS origin as the first argument. Refresh Connections after pairing.

The process runs fixed read-only Docker CLI operations. It sends container IDs, names, status, CPU and memory readings, and recognized error indicators. Avoid secrets in resource names. It sends no raw logs, environment values or Docker credentials. No Docker socket is mounted in Relay. The connector itself needs trusted Docker access. Up to 100 containers are sampled. The connector waits 20 seconds between healthy scans and 10 seconds when a failure signal is present; temporary failures retry with bounded exponential backoff. Snapshots older than one minute are unavailable. This mode has no restart, image, volume or network controls. Disconnect or change the account password to revoke. Unclaimed codes also expire on browser logout. Established read-only sessions survive browser logout and Relay restarts, and expire after 30 days. The server stores a token digest and sanitized snapshot, not the raw bearer token. A database restore deliberately invalidates all connector sessions. Remove stale links before pairing again. Use a single backend instance. To retain the token across connector process restarts, set RELAY_CONNECTOR_SESSION_FILE to a private, dedicated path before pairing. The file is created exclusively with mode 0600 on Unix; restrict ACLs on Windows. It is bound to the Relay origin and Docker context. Do not commit or share it. Without this setting the connector can reconnect to Relay while the process runs, but starting a new collector requires pairing.

## AWS

For local tests run `npm --prefix backend test`. Fixtures use mocked STS responses and make no AWS calls. Live CloudWatch reads can incur charges; do not connect a real AWS account during offline testing.

### Customer setup

1. Give the Relay backend a dedicated workload identity that can call `sts:AssumeRole` only for explicitly approved customer roles. Do not provide it with account administrator permissions.
2. Create a dedicated customer role and use the trust template in `deploy/aws/relay-reader-trust.json`. Replace both placeholders with the exact Relay workload role ARN and the Relay-generated account ID shown in Connections. Do not reuse the target role for another tenant.
3. Attach `deploy/aws/relay-reader-policy.json` to grant only the supported monitoring operations. CloudWatch and S3 listing may be omitted if not needed. The application also supplies a restrictive STS session policy; EC2 and CloudWatch reads are limited to the region selected in Relay. S3 bucket listing is account-wide; no bucket objects or contents are read.
4. Set `RELAY_AWS_ROLES` in the backend environment to map each Relay user ID to its permitted target role ARNs. Example with placeholders:

```json
{"RELAY_USER_UUID":["arn:aws:iam::123456789012:role/RelayReader"]}
```

Restart the backend after modifying the allowlist. Enter region and role ARN in Connections; long-lived customer access keys are no longer accepted. Existing access-key connections must be replaced or disconnected, and customers should revoke their old keys in AWS. Existing role connections must also be replaced before use to perform the new trust verification. On creation or replacement Relay rejects roles that accept absent or incorrect external IDs; an ambiguous probe error fails closed. It checks the actual assumed role/session identity and requests temporary 15-minute credentials. No AWS write operations or remediation are provided. The role configuration is encrypted at rest; session credentials remain in memory and are not sent to the browser. An already issued session may remain valid until expiration; revoke permissions/sessions in AWS if immediate remote revocation is needed.

References: [AWS third-party role trust](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_common-scenarios_third-party.html), [STS session policies](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_sts-comparison.html).

## Kubernetes

Use a trusted cluster and a namespace you administer. Replace team below as needed.

```sh
kubectl apply -n team -f deploy/kubernetes/relay-reader.yaml
kubectl create token relay-reader -n team --duration=30m
```

Set KUBE_ORIGINS on the backend to the approved HTTPS API origin. Enter that origin, namespace, temporary token and optional cluster CA in Connections. The token is encrypted in the vault. The cluster checks the signature and permissions during connection testing. Replace the token manually before expiry. Relay accepts tokens issued for at most an hour. The manifest grants namespace-scoped reads including pod logs. It grants no secret reads, cluster-wide listings or scaling. Relay also blocks Nodes, Namespaces and write operations for this authentication mode, even if the token has broader permissions. Check for additional bindings before use. Disconnect and remove the binding to end access.
