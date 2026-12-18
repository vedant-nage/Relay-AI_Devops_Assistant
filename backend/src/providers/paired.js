const { hours } = require("../config/session");
const { randomBytes } = require("node:crypto");
const { hash, uuid } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { diagnose } = require("../diagnostics/analyze");
const { recoverable } = require("../diagnostics/window");
const { decodeMarkers } = require("../diagnostics/markers");
const { accountId, version } = require("../auth/password");
const random = () => randomBytes(24).toString("hex");
function normalize(rows) {
  ensure(Array.isArray(rows) && rows.length <= 100, "Invalid snapshot.");
  return rows.map((r) => {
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
    const report = diagnose(decodeMarkers(r.signals));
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
  const pending = new Map(),
    sessions = new Map();
  const root = db.scope("auth");
  async function validAccount(binding) {
    const account = await root.get("account", binding.accountKey);
    return (
      account?.user?.id === binding.owner &&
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
      ensure(
        typeof name === "string" && name.trim() && name.length < 50,
        "Enter a connection name.",
      );
      await req.assertSession();
      const code = random(),
        key = hash(code);
      pending.set(key, {
        owner: req.user.id,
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
      const rows = normalize(req.body.rows);
      const at = Date.now();
      const token = random(),
        id = uuid(),
        space = db.scope(request.owner);
      const link = await space.add(
        "link",
        { kind: "Docker", name: request.name, writable: false, paired: true },
        id,
      );
      const digest = hash(token);
      sessions.set(digest, {
        owner: request.owner,
        accountKey: request.accountKey,
        authVersion: request.authVersion,
        until: at + 8 * 3600000,
        id,
        rev: link.rev,
        rows,
        at,
      });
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
      setTimeout(() => sessions.delete(digest), 8 * 3600000).unref();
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
        const session = sessions.get(key);
        ensure(
          session && session.until > at && (await validAccount(session)),
          "Pair again.",
          403,
        );
        const link = await db.scope(session.owner).get("link", session.id);
        ensure(
          link?.paired && link.rev === session.rev,
          "Connection revoked.",
          403,
        );
        req.connectorSnapshot = { at, session, link };
        next();
      },
      snapshotLimit,
      async (req, res) => {
        const { at, session, link } = req.connectorSnapshot;
        const rows = normalize(req.body.rows);
        const fresh = await db.scope(session.owner).get("link", session.id);
        ensure(
          fresh?.paired &&
            fresh.rev === session.rev &&
            session.until > Date.now() &&
            (await validAccount(session)),
          "Connection revoked.",
          403,
        );
        if (at < session.at) return res.json({});
        session.rows = rows;
        session.at = at;
        await notifications?.observe(
          session.owner,
          session.accountKey,
          link,
          session.rows.map((x) => ({
            row: x.row,
            report: x.logsAvailable ? x.report : { status: "unknown" },
          })),
          at,
        );
        res.json({});
      },
    );
  }
  function agent(owner, link, authVersion) {
    const session = [...sessions.values()].find(
      (s) =>
        s.id === link._id &&
        s.owner === owner &&
        s.rev === link.rev &&
        s.authVersion === authVersion &&
        s.until > Date.now(),
    );
    ensure(
      session && Date.now() - session.at < 60000,
      "Connector offline. Reconnect or pair again.",
      503,
    );
    const get = (r) => session.rows.find((x) => x.row.id === r.id);
    const unavailable = () =>
      ensure(false, "This connector supports container monitoring only.");
    return {
      inventory: async () => session.rows.map((x) => x.row),
      metric: async (r) => get(r).point,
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
  return { register, receive, agent };
}
module.exports = { pairing };
