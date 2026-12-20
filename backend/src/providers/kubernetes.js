const { kubePoint } = require("../monitoring/metrics");
const { diagnose, makeReport } = require("../diagnostics/analyze");
const { call } = require("./http-transport");
const { ensure } = require("../utils/ensure");
const enc = encodeURIComponent;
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
            detail: diagnose(
              x.reason + " · " + (x.message || ""),
            ).evidence.slice(0, 400),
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
            health:
              ready && p.status.phase === "Running"
                ? "healthy"
                : !ready && p.status.phase !== "Succeeded"
                  ? "failed"
                  : "unknown",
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
            health:
              ready === desired && desired > 0
                ? "healthy"
                : ready < desired
                  ? "failed"
                  : "unknown",
            detail: ready + "/" + desired + " ready",
            desired,
            ready,
            generationCurrent:
              Number.isInteger(p.metadata.generation) &&
              Number.isInteger(p.status.observedGeneration) &&
              p.status.observedGeneration >= p.metadata.generation,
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
        ensure(
          d.metadata.uid === r.id,
          "Deployment changed. Refresh the inventory.",
          409,
        );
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
        ...makeReport(
          [
            ...diagnose(
              [r.state, prev?.reason].filter(Boolean).join("\n"),
              undefined,
              { source: "provider-state" },
            ).findings,
            ...diagnose([...warnings, log].filter(Boolean).join("\n")).findings,
          ],
          (log || "").length,
          { available: log !== null },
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
module.exports = { kubernetes };
