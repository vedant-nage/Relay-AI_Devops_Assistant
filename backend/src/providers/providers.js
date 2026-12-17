const { decodeLogs, analyzeContainer } = require("./dockerLogs");
const { step } = require("../monitoring/trace");
const { cloud, dockerPoint, kubePoint } = require("../monitoring/metrics");
const https = require("node:https");
const { diagnose } = require("../diagnostics/analyze");
const { EC2Client, DescribeInstancesCommand } = require("@aws-sdk/client-ec2");
const { S3Client, ListBucketsCommand } = require("@aws-sdk/client-s3");
const { STSClient, GetCallerIdentityCommand } = require("@aws-sdk/client-sts");
const enc = encodeURIComponent;
const { ensure } = require("../utils/ensure");
function validate(kind, c, env) {
  ensure(
    c && typeof c === "object" && !Array.isArray(c),
    "Provide connection details.",
  );
  const keys = {
    AWS: ["region", "accessKeyId", "secretAccessKey", "sessionToken"],
    Docker: ["endpoint", "ca", "cert", "key"],
    Kubernetes: ["endpoint", "namespace", "ca", "token"],
  };
  ensure(
    Object.hasOwn(keys, kind) &&
      Object.keys(c).every(
        (k) => keys[kind].includes(k) && typeof c[k] === "string",
      ),
    "Invalid credential fields.",
  );
  const required = (k) =>
    ensure(
      typeof c[k] === "string" && c[k].trim() && c[k].length < 32000,
      "Check the " + k + " field.",
    );
  if (kind === "AWS") {
    for (const k of ["region", "accessKeyId", "secretAccessKey"]) required(k);
    ensure(/^[a-z]{2}-[a-z]+-\d$/.test(c.region), "Check the AWS region.");
    return;
  }
  ensure(["Docker", "Kubernetes"].includes(kind), "Unknown provider.");
  required("endpoint");
  let url;
  try {
    url = new URL(c.endpoint);
  } catch {
    ensure(false, "Enter an HTTPS origin.");
  }
  ensure(
    url.protocol === "https:" && url.origin === c.endpoint,
    "Use an HTTPS origin without a path or trailing slash.",
  );
  const key = kind === "Docker" ? "DOCKER_ORIGINS" : "KUBE_ORIGINS";
  ensure(
    (env[key] || "")
      .split(",")
      .map((s) => s.trim())
      .includes(url.origin),
    "This server has not enabled that endpoint. Check " + key + ".",
    403,
  );
  if (kind === "Docker") for (const k of ["ca", "cert", "key"]) required(k);
  else {
    required("token");
    required("namespace");
    ensure(/^[a-z0-9][a-z0-9-]{0,62}$/.test(c.namespace), "Invalid namespace.");
  }
}
function call(c, path, method = "GET", body = null, plain = false) {
  return step(method + " " + path.split("?")[0], () =>
    transport(c, path, method, body, plain),
  );
}
function transport(c, path, method, body, plain) {
  const headers = c.token ? { authorization: "Bearer " + c.token } : {};
  if (body) headers["content-type"] = "application/merge-patch+json";
  return new Promise((resolve, reject) => {
    const req = https.request(
      c.endpoint + path,
      {
        method,
        headers,
        agent: false,
        ca: c.ca || undefined,
        cert: c.cert || undefined,
        key: c.key || undefined,
        signal: AbortSignal.timeout(12000),
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        res.on("error", reject);
        res.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > 4e6) res.destroy(new Error("Payload limit"));
          else chunks.push(chunk);
        });
        res.on("end", () => {
          if (res.statusCode < 200 || res.statusCode >= 300)
            return reject(Error("Provider status " + res.statusCode));
          const bytesRead = Buffer.concat(chunks);
          if (plain === "buffer") return resolve(bytesRead);
          const text = bytesRead.toString();
          try {
            resolve(plain ? text : text ? JSON.parse(text) : {});
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("error", reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
function docker(c) {
  async function logs(path, info) {
    const data = await call(
      c,
      path + "/logs?stdout=1&stderr=1&tail=60",
      "GET",
      null,
      "buffer",
    );
    return decodeLogs(data, info.Config?.Tty);
  }
  return {
    async logAnalysis(r) {
      const path = "/containers/" + enc(r.id);
      const info = await call(c, path + "/json");
      return analyzeContainer(info, await logs(path, info));
    },
    metric: async (r) =>
      dockerPoint(
        await call(c, "/containers/" + enc(r.id) + "/stats?stream=false"),
      ),
    async group(tab) {
      if (tab === "Images")
        return (await call(c, "/images/json")).map((x) => ({
          name: x.RepoTags?.[0] || x.Id.slice(0, 18),
          detail: Math.round(x.Size / 1048576) + " MiB",
          state: "Image",
        }));
      if (tab === "Networks")
        return (await call(c, "/networks")).map((x) => ({
          name: x.Name,
          detail: x.Driver,
          state: x.Scope,
        }));
      if (tab === "Volumes")
        return ((await call(c, "/volumes")).Volumes || []).map((x) => ({
          name: x.Name,
          detail: x.Driver,
          state: x.Scope,
        }));
      ensure(false, "Unknown Docker view.");
    },
    async inventory() {
      const containers = await call(c, "/containers/json?all=true");
      return containers.map((x) => ({
        id: x.Id,
        name: x.Names?.[0]?.replace(/^\//, "") || x.Id.slice(0, 12),
        type: "Container",
        image: x.Image,
        ports: x.Ports?.map(
          (p) =>
            [p.PublicPort, p.PrivatePort].filter(Boolean).join("→") +
            "/" +
            p.Type,
        ).join(", "),
        created: x.Created ? x.Created * 1000 : null,
        state: x.State,
        detail: x.Status,
        issue:
          /unhealthy|restarting|dead/i.test(x.Status) ||
          ["dead", "restarting"].includes(x.State) ||
          /Exited \([1-9]/.test(x.Status),
      }));
    },
    async extra() {
      return (await call(c, "/images/json")).map(
        (x) => x.RepoTags?.[0] || x.Id.slice(0, 20),
      );
    },
    async inspect(r) {
      const path = "/containers/" + enc(r.id);
      const x = await call(c, path + "/json");
      const stats = await call(
        c,
        path + "/stats?stream=false&one-shot=true",
      ).catch(() => null);
      const usage = stats?.memory_stats?.usage;
      const limit = stats?.memory_stats?.limit;
      const memory =
        Number.isFinite(usage) && limit > 0
          ? Math.round(usage / 1048576) +
            " MiB of " +
            Math.round(limit / 1048576) +
            " MiB"
          : null;
      const current = stats?.cpu_stats,
        previous = stats?.precpu_stats;
      const cpuDelta =
        current?.cpu_usage?.total_usage - previous?.cpu_usage?.total_usage;
      const systemDelta =
        current?.system_cpu_usage - previous?.system_cpu_usage;
      const cpu =
        cpuDelta >= 0 && systemDelta > 0 && current.online_cpus
          ? (((100 * cpuDelta) / systemDelta) * current.online_cpus).toFixed(
              1,
            ) + "%"
          : null;
      const readings = [
        memory ? "Memory: " + memory : null,
        cpu ? "CPU: " + cpu : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const log = await logs(path, x).catch(() => null);
      return {
        steps: [
          "Inspected container state",
          readings || "Usage snapshot unavailable",
          log === null ? "Logs unavailable" : "Read up to 60 log lines",
        ],
        signal:
          "Exit " + x.State.ExitCode + " · " + x.RestartCount + " restarts",
        ...analyzeContainer(x, log || ""),
      };
    },
    change: (r) =>
      call(c, "/containers/" + enc(r.id) + "/restart?t=10", "POST"),
  };
}
function kubernetes(c) {
  const prefix = "/api/v1/namespaces/" + c.namespace;
  const apps = "/apis/apps/v1/namespaces/" + c.namespace + "/deployments";
  return {
    async metric(r) {
      const metric = await call(
        c,
        "/apis/metrics.k8s.io/v1beta1/namespaces/" +
          c.namespace +
          "/pods/" +
          enc(r.name),
      );
      return kubePoint(metric);
    },
    async group(tab) {
      const paths = {
        Nodes: "/api/v1/nodes",
        Services: prefix + "/services",
        Events: prefix + "/events?limit=100",
        Namespaces: "/api/v1/namespaces",
      };
      ensure(Object.hasOwn(paths, tab), "Unknown Kubernetes view.");
      const items = (await call(c, paths[tab])).items;
      return items.map((x) => {
        const name = x.metadata.name;
        if (tab === "Nodes")
          return {
            name,
            detail: x.status.nodeInfo?.kubeletVersion,
            state: x.status.conditions?.some(
              (k) => k.type === "Ready" && k.status === "True",
            )
              ? "Ready"
              : "NotReady",
          };
        if (tab === "Services")
          return {
            name,
            detail: x.spec.ports
              ?.map((p) => p.port + "/" + p.protocol)
              .join(", "),
            state: x.spec.type,
          };
        if (tab === "Events")
          return {
            name: x.involvedObject?.name || name,
            detail: require("../diagnostics/analyze")
              .redact(x.reason + " · " + (x.message || ""))
              .slice(0, 400),
            state: x.type,
          };
        return { name, detail: "Namespace", state: x.status.phase };
      });
    },
    async inventory() {
      const [pods, deploy] = await Promise.all([
        call(c, prefix + "/pods"),
        call(c, apps),
      ]);
      return [
        ...pods.items.map((p) => {
          const statuses = p.status.containerStatuses || [];
          const waiting = statuses.find((x) => x.state.waiting)?.state.waiting
            .reason;
          const ready = p.status.conditions?.some(
            (x) => x.type === "Ready" && x.status === "True",
          );
          return {
            id: p.metadata.uid,
            name: p.metadata.name,
            type: "Pod",
            state: waiting || p.status.phase,
            detail:
              statuses.reduce((n, x) => n + x.restartCount, 0) + " restarts",
            issue: !ready && p.status.phase !== "Succeeded",
          };
        }),
        ...deploy.items.map((p) => {
          const desired = p.spec.replicas ?? 1,
            ready = p.status.readyReplicas || 0;
          return {
            id: p.metadata.uid,
            name: p.metadata.name,
            type: "Deployment",
            state: ready === desired ? "Ready" : "Progressing",
            detail: ready + "/" + desired + " ready",
            desired,
            ready,
            issue: ready !== desired,
          };
        }),
      ];
    },
    async extra(what) {
      return (
        await call(c, what === "nodes" ? "/api/v1/nodes" : prefix + "/services")
      ).items.map((x) => x.metadata.name);
    },
    async inspect(r) {
      if (r.type === "Deployment") {
        const d = await call(c, apps + "/" + enc(r.name));
        return {
          steps: ["Checked rollout conditions"],
          signal: r.detail,
          ...diagnose(
            (d.status.conditions || []).map((x) => x.message).join("\n"),
          ),
        };
      }
      const path = prefix + "/pods/" + enc(r.name);
      const pod = await call(c, path);
      ensure(
        pod.metadata.uid === r.id,
        "Pod changed. Refresh the inventory.",
        409,
      );
      const events = await call(
        c,
        prefix +
          "/events?limit=20&fieldSelector=" +
          enc("involvedObject.uid=" + r.id),
      ).catch(() => null);
      const warnings =
        events?.items
          ?.filter((e) => e.type === "Warning")
          .slice(-4)
          .map((e) => e.reason + " " + e.message) || [];
      const statuses = pod.status.containerStatuses || [];
      const x = statuses.find((x) => !x.ready) || statuses[0];
      const prev = x?.lastState?.terminated;
      const log = await call(
        c,
        path +
          "/log?tailLines=60&limitBytes=16000&previous=" +
          Boolean(prev) +
          "&container=" +
          enc(x?.name || ""),
        "GET",
        null,
        true,
      ).catch(() => null);
      return {
        steps: [
          "Checked pod and termination status",
          events
            ? "Checked events · " + warnings.length + " recent warnings"
            : "Events unavailable",
          log === null
            ? "Logs unavailable"
            : prev
              ? "Read previous container logs"
              : "Read current container logs",
        ],
        signal: r.state + " · " + r.detail,
        ...diagnose(
          [r.state, prev?.reason, ...warnings, log].filter(Boolean).join("\n"),
        ),
      };
    },
    async change(r, replicas) {
      const path = apps + "/" + enc(r.name);
      const d = await call(c, path);
      ensure(
        d.metadata.uid === r.id && d.spec.replicas === r.desired,
        "Deployment changed. Review a new proposal.",
        409,
      );
      return call(c, path, "PATCH", {
        metadata: { resourceVersion: d.metadata.resourceVersion },
        spec: { replicas },
      });
    },
  };
}
function aws(c) {
  const config = {
    region: c.region,
    credentials: {
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
      sessionToken: c.sessionToken || undefined,
    },
    maxAttempts: 2,
    ignoreConfiguredEndpointUrls: true,
  };
  const send = (Client, cmd) =>
    step("AWS " + cmd.constructor.name, () =>
      new Client(config).send(cmd, { abortSignal: AbortSignal.timeout(15000) }),
    );
  return {
    metric: (r, minutes) => cloud(config, r, minutes),
    async inventory() {
      await send(STSClient, new GetCallerIdentityCommand({}));
      const rows = [];
      let NextToken;
      do {
        const result = await send(
          EC2Client,
          new DescribeInstancesCommand({ NextToken }),
        );
        for (const rs of result.Reservations || [])
          for (const i of rs.Instances || [])
            rows.push({
              id: i.InstanceId,
              name: i.InstanceId,
              type: "EC2",
              state: i.State.Name,
              detail: i.InstanceType,
              issue: false,
            });
        NextToken = result.NextToken;
      } while (NextToken);
      return rows;
    },
    async extra() {
      return (await send(S3Client, new ListBucketsCommand({}))).Buckets.map(
        (x) => x.Name,
      );
    },
    async inspect(r) {
      return {
        steps: ["Checked EC2 state"],
        signal: r.state + " · " + r.detail,
        findings: [],
        evidence: "",
      };
    },
  };
}
const providers = { Docker: docker, Kubernetes: kubernetes, AWS: aws };
function connect(kind, c, env) {
  validate(kind, c, env);
  return providers[kind](c);
}
module.exports = { connect, ensure };
