import React, { useState } from "react";

export function DockerSetup({ code }) {
  const origin = location.origin;
  // The one-time code is entered interactively, never in CLI arguments or env.
  const build =
    "docker build -t relay-connector:local -f Dockerfile.connector https://github.com/vedant-nage/Relay-AI_Devops_Assistant.git#main";
  const run =
    'docker run -it --name relay-connector --restart unless-stopped --read-only --cap-drop ALL --security-opt no-new-privileges --mount type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock,readonly --mount type=volume,src=relay-connector-session,dst=/session relay-connector:local "' +
    origin +
    '"';
  return (
    <div className="connector-setup">
      <p>
        Run these two commands on the Docker host (Docker Desktop in Linux
        container mode is supported). No local Relay checkout or Node.js
        installation is needed.
      </p>
      <p>1. Build the packaged connector from the public repository:</p>
      <pre>{build}</pre>
      <button
        type="button"
        onClick={() => navigator.clipboard.writeText(build)}
      >
        Copy build command
      </button>
      <p>2. Start the connector:</p>
      <pre>{run}</pre>
      <button type="button" onClick={() => navigator.clipboard.writeText(run)}>
        Copy run command
      </button>
      {code && (
        <>
          <p>3. Enter this one-time code when prompted:</p>
          <code>{code}</code>
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(code)}
          >
            Copy code
          </button>
          <p>
            Detach using Ctrl+P then Ctrl+Q. Keep Docker running. The saved
            session expires in 30 days.
          </p>
        </>
      )}
      {!code && (
        <p>
          Once the connector prompts for a code, generate it below. It expires
          after five minutes.
        </p>
      )}
      <p>
        <strong>Security:</strong> access to the Docker socket is effectively
        host-admin access, even with a read-only bind mount. Only install this
        trusted connector on a host you control; Relay sends no commands to it
        and receives sanitized observations only. Use your Docker authorization
        proxy when available.
      </p>
    </div>
  );
}
function download(name, content) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function createKubernetesManifest({ namespace, origin, code, script }) {
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(namespace))
    throw Error("Enter an existing Kubernetes namespace.");
  const parsed = new URL(origin);
  if (parsed.protocol !== "https:" || parsed.origin !== origin)
    throw Error("Use the deployed HTTPS Relay site.");
  if (!/^[a-f0-9]{48}$/.test(code))
    throw Error("Generate a valid pairing code.");
  if (script.length > 500000 || !script.includes("kubernetes.default.svc"))
    throw Error("Invalid connector bundle.");
  const name = "relay-collector",
    metadata = { name, namespace };
  const resources = [
    { apiVersion: "v1", kind: "ServiceAccount", metadata },
    {
      apiVersion: "rbac.authorization.k8s.io/v1",
      kind: "Role",
      metadata,
      rules: [{ apiGroups: [""], resources: ["pods"], verbs: ["get", "list"] }],
    },
    {
      apiVersion: "rbac.authorization.k8s.io/v1",
      kind: "RoleBinding",
      metadata,
      subjects: [{ kind: "ServiceAccount", name, namespace }],
      roleRef: {
        apiGroup: "rbac.authorization.k8s.io",
        kind: "Role",
        name,
      },
    },
    {
      apiVersion: "v1",
      kind: "ConfigMap",
      metadata,
      data: { "connector.cjs": script },
    },
    {
      apiVersion: "v1",
      kind: "Secret",
      metadata,
      type: "Opaque",
      stringData: { code },
    },
    {
      apiVersion: "apps/v1",
      kind: "Deployment",
      metadata,
      spec: {
        replicas: 1,
        strategy: { type: "Recreate" },
        selector: { matchLabels: { app: name } },
        template: {
          metadata: { labels: { app: name } },
          spec: {
            serviceAccountName: name,
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 1000,
              runAsGroup: 1000,
              fsGroup: 1000,
              seccompProfile: { type: "RuntimeDefault" },
            },
            containers: [
              {
                name: "collector",
                image: "node:24-bookworm-slim",
                command: ["node", "/connector/connector.cjs"],
                env: [{ name: "RELAY_ORIGIN", value: origin }],
                securityContext: {
                  allowPrivilegeEscalation: false,
                  readOnlyRootFilesystem: true,
                  capabilities: { drop: ["ALL"] },
                },
                resources: {
                  requests: { cpu: "20m", memory: "64Mi" },
                  limits: { cpu: "250m", memory: "256Mi" },
                },
                volumeMounts: [
                  { name: "code", mountPath: "/connector", readOnly: true },
                  {
                    name: "pairing",
                    mountPath: "/pairing",
                    readOnly: true,
                  },
                  { name: "session", mountPath: "/session" },
                ],
              },
            ],
            volumes: [
              { name: "code", configMap: { name } },
              {
                name: "pairing",
                secret: { secretName: name, defaultMode: 416 },
              },
              {
                name: "session",
                emptyDir: { medium: "Memory", sizeLimit: "1Mi" },
              },
            ],
          },
        },
      },
    },
  ];
  return { apiVersion: "v1", kind: "List", items: resources };
}

export function KubernetesSetup({ code }) {
  const [namespace, setNamespace] = useState("default");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function manifest() {
    setBusy(true);
    setError("");
    try {
      if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(namespace))
        throw Error("Enter an existing Kubernetes namespace.");
      if (location.protocol !== "https:")
        throw Error("Use the deployed HTTPS Relay site.");
      const response = await fetch("/connectors/kubernetes.cjs", {
        cache: "no-store",
        redirect: "error",
      });
      if (!response.ok)
        throw Error(
          "Connector bundle unavailable. Ask your Relay operator to deploy the current version.",
        );
      const script = await response.text();
      download(
        "relay-kubernetes.json",
        JSON.stringify(
          createKubernetesManifest({
            namespace,
            origin: location.origin,
            code,
            script,
          }),
          null,
          2,
        ),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="connector-setup">
      <p>
        Install a small outbound collector. It lists pods in a single namespace;
        no public Kubernetes API, kubeconfig, long-lived token or repository
        clone.
      </p>
      <label>
        Existing namespace
        <input
          value={namespace}
          onChange={(e) => setNamespace(e.target.value)}
        />
      </label>
      <button type="button" disabled={busy} onClick={manifest}>
        Download generated manifest
      </button>
      {error && <p role="alert">{error}</p>}
      <pre>kubectl apply -f relay-kubernetes.json</pre>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard.writeText(
            "kubectl apply -f relay-kubernetes.json",
          )
        }
      >
        Copy command
      </button>
      <p>
        Apply within five minutes using your own cluster credentials. The
        manifest contains a single-use code: keep it private, delete the
        downloaded file after installation. Pod readiness and failure status are
        supported; CPU, memory and logs are not collected yet.
      </p>
      <p>
        A replacement pod or expired session requires re-pairing. Remove the old
        manifest resources first. No inbound ports or cluster-wide permissions
        are needed.
      </p>
    </div>
  );
}
