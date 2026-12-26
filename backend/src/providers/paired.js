const { hours } = require("../config/session");
const { randomBytes } = require("node:crypto");
const { hash, uuid } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { diagnose, makeReport } = require("../diagnostics/analyze");
const { recoverable } = require("../diagnostics/window");
const { decodeMarkers } = require("../diagnostics/markers");
const { accountId, version } = require("../auth/password");
const random = () => randomBytes(24).toString("hex");
const SESSION_MS = 30 * 86400000;
const STALE_MS = 60000;
function normalize(rows, kind = "Docker") {
  ensure(Array.isArray(rows) && rows.length <= 100, "Invalid snapshot.");
  return rows.map((r) => {
    if (kind === "Kubernetes") {
      ensure(
        r &&
          typeof r.id === "string" &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
            r.id,
          ) &&
          typeof r.name === "string" &&
          /^[a-z0-9][a-z0-9.-]{0,252}$/.test(r.name) &&
          ["Pending", "Running", "Succeeded", "Failed", "Unknown"].includes(
            r.state,
          ) &&
          typeof r.issue === "boolean",
        "Invalid pod snapshot.",
      );
      const issue = r.issue || r.state === "Failed";
      const health = issue
        ? "failed"
        : r.state === "Running" && r.health === "healthy"
          ? "healthy"
          : "unknown";
      const point = {
        at: Date.now(),
        cpu: null,
        memory: null,
        bytes: null,
        io: null,
      };
      const report = diagnose(decodeMarkers(r.signals), undefined, {
        source: "connector-marker",
      });
      return {
        row: {
          id: r.id,
          name: r.name,
          type: "Pod",
          state: r.state,
          detail:
            health === "healthy"
              ? "Ready"
              : issue
                ? "Pod warning"
                : "Readiness unconfirmed",
          issue,
          health,
        },
        point,
        report,
        logsAvailable: false,
      };
    }
    ensure(
      /^[a-f0-9]{12,64}$/.test(r.id) &&
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        /^[\w.-]{1,128}$/.test(r.name) &&
        [
          "running",
          "paused",
          "created",
          "exited",
          "restarting",
          "dead",
          "removing",
        ].includes(r.state),
      "Invalid container.",
    );
    const point = { at: Date.now() };
    for (const k of ["memory", "cpu", "bytes", "io"])
      point[k] = Number.isFinite(r.point?.[k]) ? r.point[k] : null;
    // Legacy snapshots continue to work, but only a new collector may claim
    // observed recovery. Re-diagnose allowlisted markers; never echo raw values.
    const report = diagnose(decodeMarkers(r.signals), undefined, {
      source: "connector-marker",
    });
    Object.assign(
      report,
      makeReport(report.findings, report.originalChars, {
        available: r.logsAvailable === true,
      }),
    );
    const unhealthy = r.state !== "running" || r.issue === true;
    const recoveries =
      !unhealthy && r.logsAvailable === true
        ? diagnose(decodeMarkers(r.recoveredSignals))
            .findings.map((f) => f.title)
            .filter(
              (t) =>
                recoverable.has(t) &&
                !report.findings.some((f) => f.title === t),
            )
        : [];
    const active =
      unhealthy || report.findings.some((f) => f.category !== "request");
    report.recoveries = recoveries;
    const proofList = (values, titles) =>
      Array.isArray(values) && values.length <= 120
        ? values
            .filter(
              (x) =>
                typeof x?.id === "string" &&
                /^[a-f0-9]{64}$/.test(x.id) &&
                titles.includes(x.title),
            )
            .map(({ id, title }) => ({ id, title }))
        : [];
    report.alertEvidence = {
      active: proofList(
        r.alertEvidence?.active,
        report.findings.map((f) => f.title),
      ),
      recovered: proofList(r.alertEvidence?.recovered, recoveries),
    };
    if (recoveries.length)
      report.evidence +=
        "\nLater successful read observed: " + recoveries.join(", ");
    report.status =
      r.logsAvailable === false
        ? "unknown"
        : active
          ? "active"
          : recoveries.length
            ? "recovered"
            : report.findings.length
              ? "observed"
              : "no-signal";
    return {
      row: {
        id: r.id,
        name: r.name,
        type: "Container",
        state: r.state,
        detail: r.state,
        issue: active,
        health:
          r.state === "running" && r.issue !== true && r.health === "healthy"
            ? "healthy"
            : ["dead", "restarting"].includes(r.state) ||
                r.issue === true ||
                r.health === "failed"
              ? "failed"
              : "unknown",
      },
      point,
      report,
      logsAvailable: r.logsAvailable === true,
    };
  });
}
function pairing(
  db,
  notifications,
  snapshotLimit = (_req, _res, next) => next(),
  requireVerified = false,
) {
  const pending = new Map();
  const root = db.scope("auth");
  async function validAccount(binding) {
    const account = await root.get("account", binding.accountKey);
    return (
      account?.user?.id === (binding.tenant || binding.owner) &&
      version(account) === binding.authVersion &&
      (!requireVerified || account.emailVerifiedAt)
    );
  }
  async function validClaim(binding) {
    const session = await root.get("session", binding.sid);
    return (
      session?.user?.id === binding.owner &&
      Date.now() - session.time < hours &&
      (session.authVersion || null) === binding.authVersion &&
      (await validAccount(binding))
    );
  }
  function register(app) {
    app.post("/api/docker/pair", async (req, res) => {
      ensure(!req.user.demo, "Sign in with a real account.", 403);
      const name = req.body?.name;
      const kind = req.body?.kind ?? "Docker";
      ensure(
        ["Docker", "Kubernetes"].includes(kind),
        "Invalid connector type.",
      );
      ensure(
        typeof name === "string" && name.trim() && name.length < 50,
        "Enter a connection name.",
      );
      await req.assertSession();
      const code = random(),
        key = hash(code);
      pending.set(key, {
        owner: req.user.id,
        kind,
        accountKey: accountId(req.user.name),
        authVersion: req.authVersion,
        sid: req.sid,
        name: name.trim(),
        until: Date.now() + 300000,
      });
      setTimeout(() => pending.delete(key), 300000).unref();
      res.json({ code });
    });
  }
  function receive(app) {
    app.post("/api/docker/claim", async (req, res) => {
      const key = hash(String(req.body?.code || ""));
      const request = pending.get(key);
      pending.delete(key);
      ensure(
        request && request.until > Date.now() && (await validClaim(request)),
        "Pairing code expired or already used.",
        403,
      );
      const rows = normalize(req.body.rows, request.kind);
      const at = Date.now();
      const token = random(),
        id = uuid(),
        space = db.scope(request.owner);
      const digest = hash(token);
      const link = await space.add(
        "link",
        {
          kind: request.kind,
          name: request.name,
          writable: false,
          paired: true,
          connectorDigest: digest,
        },
        id,
      );
      try {
        await root.add(
          "connector-session",
          {
            tenant: request.owner,
            accountKey: request.accountKey,
            authVersion: request.authVersion,
            until: at + SESSION_MS,
            linkId: id,
            linkRev: link.rev,
            rows,
            at,
          },
          digest,
          SESSION_MS,
        );
      } catch (error) {
        await space.remove("link", id);
        throw error;
      }
      await notifications?.observe(
        request.owner,
        request.accountKey,
        link,
        rows.map((x) => ({
          row: x.row,
          report: x.logsAvailable ? x.report : { status: "unknown" },
        })),
        at,
      );
      res.json({ token });
    });
    app.post(
      "/api/docker/snapshot",
      async (req, _res, next) => {
        const at = Date.now();
        const key = hash(
          req.headers.authorization?.match(/^Bearer ([a-f0-9]{48})$/)?.[1] ||
            "",
        );
        const session = await root.get("connector-session", key);
        ensure(
          session && session.until > at && (await validAccount(session)),
          "Pair again.",
          403,
        );
        const link = await db.scope(session.tenant).get("link", session.linkId);
        ensure(
          link?.paired &&
            link.rev === session.linkRev &&
            link.connectorDigest === key,
          "Connection revoked.",
          403,
        );
        req.connectorSnapshot = { at, session, link };
        next();
      },
      snapshotLimit,
      async (req, res) => {
        const { at, session, link } = req.connectorSnapshot;
        const rows = normalize(req.body.rows, link.kind);
        const fresh = await db
          .scope(session.tenant)
          .get("link", session.linkId);
        ensure(
          fresh?.paired &&
            fresh.rev === session.linkRev &&
            fresh.connectorDigest === session._id &&
            session.until > Date.now() &&
            (await validAccount(session)),
          "Connection revoked.",
          403,
        );
        // Compare-and-swap across processes: older heartbeats cannot replace a
        // newer snapshot or resurrect a revoked session.
        let current = session;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (at < current.at) return res.json({});
          if (await root.update(current, { rows, at })) break;
          current = await root.get("connector-session", session._id);
          ensure(current && current.until > Date.now(), "Pair again.", 403);
          if (attempt === 2) ensure(false, "Retry snapshot.", 409);
        }
        await notifications?.observe(
          session.tenant,
          session.accountKey,
          link,
          rows.map((x) => ({
            row: x.row,
            report: x.logsAvailable ? x.report : { status: "unknown" },
          })),
          at,
        );
        res.json({});
      },
    );
  }
  async function sessionFor(owner, link, authVersion) {
    if (!link.connectorDigest) return null;
    const session = await root.get("connector-session", link.connectorDigest);
    return session &&
      session.tenant === owner &&
      session.linkId === link._id &&
      session.linkRev === link.rev &&
      session.authVersion === authVersion &&
      session.until > Date.now() &&
      (await validAccount(session))
      ? session
      : null;
  }
  async function status(owner, link, authVersion) {
    const session = await sessionFor(owner, link, authVersion);
    return {
      status: !session
        ? "pair-again"
        : Date.now() - session.at >= STALE_MS
          ? "offline"
          : "online",
      lastSeenAt: session?.at || null,
    };
  }
  async function agent(owner, link, authVersion) {
    const session = await sessionFor(owner, link, authVersion);
    ensure(
      session && Date.now() - session.at < STALE_MS,
      "Connector offline. Reconnect or pair again.",
      503,
    );
    const get = (r) => session.rows.find((x) => x.row.id === r.id);
    const unavailable = () =>
      ensure(false, "This connector supports resource snapshots only.");
    return {
      inventory: async () => session.rows.map((x) => x.row),
      metric: async (r) => {
        ensure(
          link.kind === "Docker",
          "Pod runtime metrics are not available from this collector.",
        );
        return get(r).point;
      },
      inspect: async (r) => ({
        ...get(r).report,
        signal: r.state,
        steps: ["Read sanitized connector snapshot"],
      }),
      logAnalysis: async (r) => get(r).report,
      extra: unavailable,
      group: unavailable,
    };
  }
  return { register, receive, agent, status };
}
module.exports = { pairing };
