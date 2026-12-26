const {
  scopeFor,
  allows,
  allowsReference,
} = require("../providers/docker-scope");
const { hash, uuid } = require("../storage/store");
const { diagnose } = require("../diagnostics/analyze");
const { encodeMarkers } = require("../diagnostics/markers");
const DAY = 86400000;
const labels = {
  failure: "Resource health failure",
  recovery: "Resource health recovered",
  error: "Diagnostic error observed",
  cleared: "Diagnostic recovery observed",
  "http-down": "Application HTTPS check failed",
  "http-up": "Application HTTPS check recovered",
  deployment: "GitHub deployment succeeded",
  "connector-offline": "Monitoring connection unavailable",
  "connector-online": "Monitoring connection restored",
  verified: "Remediation resource readiness verified",
  "verified-recovery": "Matching recovery observed after remediation",
};
const key = (...parts) => hash(JSON.stringify(parts));
const event = (kind, at, signals = [], extra = {}) => ({
  id: uuid(),
  kind,
  at,
  label: labels[kind],
  signals,
  ...extra,
});
const fixed = (report) =>
  diagnose(encodeMarkers((report?.findings || []).map((f) => f.title)))
    .findings.filter((f) => f.category !== "request")
    .map((f) => f.title);
async function mutate(space, type, id, change) {
  for (let i = 0; i < 5; i++) {
    const old = await space.get(type, id);
    const patch = change(old);
    if (!patch) return old;
    if (old) {
      if (await space.update(old, patch)) return { ...old, ...patch };
    } else {
      try {
        return await space.add(type, patch, id);
      } catch (e) {
        if (!(await space.get(type, id))) throw e;
      }
    }
  }
  throw Error("Concurrent history update");
}
function retain(events) {
  return events.filter((e) => e.at >= Date.now() - 90 * DAY).slice(-40);
}
async function observeHistory(db, owner, link, observations, at) {
  if (link.owner !== owner || !["Docker", "Kubernetes"].includes(link.kind))
    return;
  const space = db.scope(owner);
  if ((await space.get("link", link._id))?.rev !== link.rev) return;
  for (const { row, report } of observations.slice(0, 100)) {
    if (!allows(await scopeFor(space, link), row.id)) continue;
    if (typeof row.id !== "string" || row.id.length > 256) continue;
    const resource = key(link._id, row.id).slice(0, 16);
    const id = key(owner, link._id, link.rev, resource);
    const signals = fixed(report);
    await mutate(space, "incident-history", id, (old) => {
      let health = old?.health || "unknown",
        faults = old?.faults || [];
      let healthAt = old?.healthAt || 0,
        logsAt = old?.logsAt || 0;
      const events = [...(old?.events || [])];
      let unresolved = old?.unresolved || [],
        proofs = old?.proofs || [],
        retired = old?.retired || [];
      if (at > healthAt && ["healthy", "failed"].includes(row.health)) {
        if (
          row.health !== health &&
          (row.health === "failed" || health === "failed")
        )
          events.push(
            event(row.health === "failed" ? "failure" : "recovery", at),
          );
        health = row.health;
        healthAt = at;
      }
      if (report && at > logsAt) {
        // Only exact matching later log proofs can retire prior faults.
        const valid = (values) =>
          (Array.isArray(values) ? values.slice(0, 120) : []).filter(
            (x) =>
              typeof x?.id === "string" &&
              /^[a-f0-9]{64}$/.test(x.id) &&
              typeof x.title === "string",
          );
        const recovered = new Set(
          valid(report.alertEvidence?.recovered).map(
            (x) => x.title + ":" + x.id,
          ),
        );
        const active = valid(report.alertEvidence?.active).filter((x) =>
          signals.includes(x.title),
        );
        retired = [...new Set([...retired, ...recovered])].slice(-240);
        const known = new Map(
          proofs
            .filter((x) => !recovered.has(x.title + ":" + x.id))
            .map((x) => [x.title + ":" + x.id, x]),
        );
        for (const x of active)
          if (!retired.includes(x.title + ":" + x.id))
            known.set(x.title + ":" + x.id, { id: x.id, title: x.title });
        unresolved = [
          ...new Set([
            ...unresolved,
            ...signals.filter(
              (title) =>
                !active.some((x) => x.title === title) ||
                report.alertEvidence?.active?.length > 120,
            ),
          ]),
        ];
        proofs = [...known.values()].slice(0, 120);
        for (const x of [...known.values()].slice(120))
          if (!unresolved.includes(x.title)) unresolved.push(x.title);
        const next = [
          ...new Set([...unresolved, ...proofs.map((x) => x.title)]),
        ];
        const fresh = next.filter((s) => !faults.includes(s)),
          cleared = faults.filter((s) => !next.includes(s));
        if (fresh.length) events.push(event("error", at, fresh));
        if (cleared.length) events.push(event("cleared", at, cleared));
        faults = next;
        logsAt = at;
      }
      if (healthAt === (old?.healthAt || 0) && logsAt === (old?.logsAt || 0))
        return;
      return {
        linkId: link._id,
        linkRev: link.rev,
        resource,
        health,
        healthAt,
        logsAt,
        faults,
        unresolved,
        proofs,
        retired,
        events: retain(events),
      };
    });
  }
}
async function observeConnection(db, owner, link, status, at) {
  if (
    link.owner !== owner ||
    !["Docker", "Kubernetes"].includes(link.kind) ||
    !["online", "offline"].includes(status)
  )
    return;
  const space = db.scope(owner);
  if ((await space.get("link", link._id))?.rev !== link.rev) return;
  await mutate(
    space,
    "incident-history",
    key(owner, link._id, link.rev, "connector"),
    (old) => {
      if (old?.checkedAt >= at) return;
      const events = [...(old?.events || [])];
      if (
        old?.status !== status &&
        (status === "offline" || old?.status === "offline")
      )
        events.push(event("connector-" + status, at));
      return {
        linkId: link._id,
        linkRev: link.rev,
        resource: "connector",
        status,
        checkedAt: at,
        events: retain(events),
      };
    },
  );
}
async function recordVerification(space, link, target, status) {
  if (!["resource-ready", "recovery-observed"].includes(status)) return;
  const resource = key(link._id, target.id).slice(0, 16);
  const id = key(link.owner, link._id, link.rev, resource);
  await mutate(space, "incident-history", id, (old) => ({
    linkId: link._id,
    linkRev: link.rev,
    resource,
    events: retain([
      ...(old?.events || []),
      event(
        status === "resource-ready" ? "verified" : "verified-recovery",
        Date.now(),
      ),
    ]),
  }));
}
async function timeline(space, link) {
  // Bounded history; the authoritative store, never Qdrant payloads, supplies display data.
  const scope = await scopeFor(space, link);
  const rows = (await space.all("incident-history", 500)).filter(
    (r) =>
      r.linkId === link._id &&
      r.linkRev === link.rev &&
      allowsReference(scope, link, r.resource),
  );
  const monitor = await space.get(
    "app-monitor",
    key("app-monitor", link.owner, link._id, link.rev),
  );
  const deployments = await space.get(
    "github-deployments",
    key("github-deployments", link.owner, link._id, link.rev),
  );
  const events = [
    ...rows.flatMap((r) =>
      [...r.events].reverse().map((e) => ({ ...e, resource: r.resource })),
    ),
    ...[...(monitor?.events || [])].reverse(),
    ...(deployments?.events || []),
  ]
    .filter((e) => e.at >= Date.now() - 90 * DAY)
    .sort((a, b) => b.at - a.at);
  return events.slice(0, 200).map((e) => {
    if (!["failure", "error", "http-down"].includes(e.kind)) return e;
    const deploy = events.find(
      (d) => d.kind === "deployment" && d.at <= e.at && e.at - d.at <= 3600000,
    );
    return deploy
      ? {
          ...e,
          correlation: {
            deploymentId: deploy.id,
            sha: deploy.sha,
            minutes: Math.floor((e.at - deploy.at) / 60000),
            basis: "Temporal association only; not causal evidence.",
          },
        }
      : e;
  });
}
module.exports = {
  key,
  event,
  retain,
  mutate,
  observeHistory,
  timeline,
  recordVerification,
  observeConnection,
};
