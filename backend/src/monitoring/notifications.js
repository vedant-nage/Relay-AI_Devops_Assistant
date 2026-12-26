const {
  scopeFor,
  allows,
  allowsReference,
} = require("../providers/docker-scope");
const { randomUUID } = require("node:crypto");
const { createIncidentDelivery } = require("./incident-delivery");
const { hash } = require("../storage/store");
const { accountId } = require("../auth/password");
const { diagnose } = require("../diagnostics/analyze");
const { encodeMarkers } = require("../diagnostics/markers");
const { recoverable } = require("../diagnostics/window");

// Never put arbitrary provider metadata, names, logs or credentials into email.
const reference = (link, row) =>
  hash(JSON.stringify([link._id, row.id])).slice(0, 16);
const fixedSignals = (report) =>
  diagnose(encodeMarkers((report?.findings || []).map((f) => f.title)))
    .findings.filter((f) => f.category !== "request")
    .map((f) => f.title);
const kindOf = (link, row) =>
  link.kind === "Docker" && row.type === "Container"
    ? "Docker container"
    : link.kind === "Kubernetes" && row.type === "Pod"
      ? "Kubernetes pod"
      : link.kind === "Kubernetes" && row.type === "Deployment"
        ? "Kubernetes deployment"
        : null;

function createIncidentNotifications({
  db,
  mail,
  env,
  autoDelivery = true,
  now = Date.now,
}) {
  const enabled = mail.enabled && env.INCIDENT_EMAIL_ALERTS === "true";
  const root = db.scope("auth");
  const delivery = createIncidentDelivery({
    db,
    mail,
    enabled,
    auto: autoDelivery,
    now,
  });
  async function eligible(owner, key) {
    const account = await root.get("account", key);
    return account?.user?.id === owner &&
      accountId(account.user.name) === key &&
      account.emailVerifiedAt
      ? account
      : null;
  }

  async function observe(owner, key, link, observations, at = Date.now()) {
    if (
      !enabled ||
      !key ||
      link.owner !== owner ||
      !["Docker", "Kubernetes"].includes(link.kind)
    )
      return;
    const space = db.scope(owner);
    if (!(await eligible(owner, key))) return;
    if ((await space.get("link", link._id))?.rev !== link.rev) return;
    for (const { row, report } of observations.slice(0, 100)) {
      if (!allows(await scopeFor(space, link), row.id)) continue;
      const kind = kindOf(link, row);
      if (!kind || typeof row.id !== "string" || row.id.length > 256) continue;
      const id = hash(
        JSON.stringify(["incident", owner, link._id, link.rev, row.id]),
      );
      const health = ["healthy", "failed", "unknown"].includes(row.health)
        ? row.health
        : null;
      const logKnown =
        report &&
        ["active", "recovered", "observed", "no-signal"].includes(
          report.status,
        );
      const logObserved = logKnown || report?.status === "unknown";
      const faults = logKnown ? fixedSignals(report) : [];
      const proofs = (values, titles) =>
        Array.isArray(values)
          ? values
              .slice(0, 120)
              .filter(
                (x) =>
                  typeof x?.id === "string" &&
                  /^[a-f0-9]{64}$/.test(x.id) &&
                  titles.includes(x.title),
              )
              .map(({ id, title }) => ({ id, title }))
          : [];
      const activeProofs = logKnown
        ? proofs(report.alertEvidence?.active, faults)
        : [];
      const recoveredProofs =
        logKnown && ["active", "recovered"].includes(report.status)
          ? proofs(
              report.alertEvidence?.recovered,
              (report.recoveries || []).filter((t) => recoverable.has(t)),
            )
          : [];
      if (!health && !logObserved) continue;
      // Retry only storage contention, never an email send. Revision CAS also
      // prevents two server requests from claiming the same transition.
      for (let attempt = 0; attempt < 5; attempt++) {
        const old = await space.get("incident-state", id);
        const oldHealth = old?.health || false;
        const oldFaults = old?.faults || [];
        const next = {
          outbox: old?.outbox || [],
          health: oldHealth,
          faults: oldFaults,
          events: old?.events || [],
          unresolved: old?.unresolved || [],
          retired: old?.retired || [],
          healthAt: old?.healthAt || 0,
          logsAt: old?.logsAt || 0,
        };
        if (health && at > next.healthAt) {
          if (health !== "unknown") next.health = health === "failed";
          next.healthAt = at;
        }
        if (logKnown && at > next.logsAt) {
          // Absence of a signal is not recovery. A recognized later successful
          // read may clear only its matching fault; new faults take precedence.
          const resolved = new Set(
            recoveredProofs.map((x) => x.title + ":" + x.id),
          );
          const retired = new Set([...next.retired, ...resolved]);
          next.retired = [...retired].slice(-240);
          const events = new Map(
            next.events
              .filter((x) => !resolved.has(x.title + ":" + x.id))
              .map((x) => [x.title + ":" + x.id, x]),
          );
          for (const x of activeProofs)
            if (!retired.has(x.title + ":" + x.id))
              events.set(x.title + ":" + x.id, x);
          const unresolved = new Set(next.unresolved);
          for (const title of faults)
            if (
              report.alertEvidence?.active?.length > 120 ||
              !activeProofs.some((x) => x.title === title)
            )
              unresolved.add(title);
          // If evidence is too old, missing or exceeds the bound, leave that
          // diagnostic open rather than claim a recovery we cannot verify.
          next.events = [...events.values()].slice(0, 120);
          for (const x of [...events.values()].slice(120))
            unresolved.add(x.title);
          next.unresolved = [...unresolved];
          next.faults = [
            ...new Set([
              ...next.unresolved,
              ...next.events.map((x) => x.title),
            ]),
          ];
          next.logsAt = at;
        } else if (logObserved && at > next.logsAt) next.logsAt = at;
        if (
          next.healthAt === (old?.healthAt || 0) &&
          next.logsAt === (old?.logsAt || 0)
        )
          break;
        const wasOpen = oldHealth || oldFaults.length > 0;
        const open = next.health || next.faults.length > 0;
        if (open !== wasOpen) {
          next.outbox = [
            ...next.outbox,
            {
              id: randomUUID(),
              createdAt: now(),
              accountKey: key,
              linkId: link._id,
              linkRev: link.rev,
              kind,
              reference: reference(link, row),
              event: open ? "incident" : "recovery",
              reasons: [
                next.health
                  ? "Provider reported a health or readiness failure."
                  : "",
                ...next.faults,
              ].filter(Boolean),
            },
          ];
        }
        let saved;
        if (old) saved = await space.update(old, next);
        else {
          try {
            await space.add("incident-state", next, id);
            saved = true;
          } catch (e) {
            if (!(await space.get("incident-state", id))) throw e;
            saved = false;
          }
        }
        if (!saved) continue;
        if (open !== wasOpen) delivery.kick();
        break;
      }
    }
  }
  // Separate connection lifecycle from application incident state. A missed
  // heartbeat or failed inventory is never evidence of application failure.
  async function connection(owner, key, link, status, at) {
    if (
      !enabled ||
      !key ||
      link.owner !== owner ||
      !["Docker", "Kubernetes"].includes(link.kind) ||
      !["online", "offline"].includes(status)
    )
      return;
    const space = db.scope(owner);
    if (!(await eligible(owner, key))) return;
    const id = hash(
      JSON.stringify(["connection-incident", owner, link._id, link.rev]),
    );
    for (let i = 0; i < 5; i++) {
      if ((await space.get("link", link._id))?.rev !== link.rev) return;
      const old = await space.get("incident-state", id);
      if (old && old.checkedAt >= at) return;
      const offline = status === "offline";
      const changed = offline !== Boolean(old?.offline);
      const outbox = [...(old?.outbox || [])];
      if (changed)
        outbox.push({
          id: randomUUID(),
          createdAt: now(),
          accountKey: key,
          linkId: link._id,
          linkRev: link.rev,
          kind: link.kind + " connection",
          reference: hash(JSON.stringify([link._id, link.rev])).slice(0, 16),
          event: offline ? "connector-offline" : "connector-online",
          reasons: [
            offline
              ? "Monitoring access is unavailable."
              : "Monitoring access has resumed.",
          ],
        });
      const next = { connectionEvent: true, offline, checkedAt: at, outbox };
      if (old) {
        if (!(await space.update(old, next))) continue;
      } else {
        try {
          await space.add("incident-state", next, id);
        } catch (e) {
          if (!(await space.get("incident-state", id))) throw e;
          continue;
        }
      }
      if (changed) delivery.kick();
      return;
    }
  }
  // Notifications must never make monitoring or connector submissions fail.
  async function safeObserve(...args) {
    try {
      const [owner, , link, observations, at = Date.now()] = args;
      await require("../incidents/history").observeHistory(
        db,
        owner,
        link,
        observations,
        at,
      );
    } catch {
      /* History must not break monitoring. */
    }
    try {
      await observe(...args);
    } catch {
      /* no raw provider or SMTP errors */
    }
  }
  return {
    enabled,
    flush: delivery.tick,
    close: delivery.close,
    observe: safeObserve,
    async connection(...args) {
      try {
        const [owner, , link, status, at] = args;
        await require("../incidents/history").observeConnection(
          db,
          owner,
          link,
          status,
          at,
        );
      } catch {
        /* History must not break monitoring. */
      }
      try {
        await connection(...args);
      } catch {
        /* monitoring continues */
      }
    },
    async inventory(user, link, rows, at) {
      if (user.demo || link.paired) return;
      await safeObserve(
        user.id,
        accountId(user.name),
        link,
        rows.map((row) => ({ row })),
        at,
      );
    },
    async logs(user, link, row, report, at) {
      if (user.demo || link.paired) return;
      await safeObserve(
        user.id,
        accountId(user.name),
        link,
        [{ row, report }],
        at,
      );
    },
  };
}
module.exports = { createIncidentNotifications, reference };
