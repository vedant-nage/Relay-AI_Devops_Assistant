const { readHealth, recordHealth } = require("./connection-health");
const { accountId } = require("../auth/password");
// Opt-in background inventory checks. Bounded and non-overlapping; no AWS
// calls or AI calls. Pairing already delivers snapshots independently.
function createIncidentPoller({
  db,
  adapter,
  env,
  notifications,
  requireVerified = true,
  now = Date.now,
  auto = true,
}) {
  const explicit = env.BACKGROUND_MONITORING === "true";
  const enabled =
    env.BACKGROUND_MONITORING !== "false" &&
    (explicit || notifications.enabled);
  const verified = !explicit || requireVerified;
  const interval = Number(env.MONITOR_INTERVAL_SECONDS || 60) * 1000;
  if (!Number.isSafeInteger(interval) || interval < 30000 || interval > 3600000)
    throw Error("MONITOR_INTERVAL_SECONDS must be 30–3600.");

  let accountCursor = "",
    linkCursor = "",
    account = null;
  const root = db.scope("auth");
  let initialized = false;
  const cursorId = "monitor-cursor";
  let stopped = false,
    running = null,
    timer;
  async function poll() {
    // At most five infrastructure requests and twenty scanned records per tick.
    let calls = 0;
    if (!initialized) {
      const saved = await root.get("monitor-cursor", cursorId);
      if (saved) {
        accountCursor = saved.accountCursor || "";
        linkCursor = saved.linkCursor || "";
        account = saved.activeAccount
          ? await root.get("account", saved.activeAccount)
          : null;
      }
      initialized = true;
    }
    for (let scanned = 0; !stopped && scanned < 20 && calls < 5; scanned++) {
      if (!account) {
        [account] = await root.page("account", accountCursor, 1);
        if (!account) {
          accountCursor = "";
          break;
        }
        accountCursor = account._id;
        linkCursor = "";
        if (
          (verified && !account.emailVerifiedAt) ||
          !account.user?.id ||
          account._id !== accountId(account.user.name)
        ) {
          account = null;
          continue;
        }
      }
      const owner = account.user.id;
      const [link] = await db.scope(owner).page("link", linkCursor, 1);
      if (!link) {
        account = null;
        continue;
      }
      linkCursor = link._id;
      if (!["Docker", "Kubernetes"].includes(link.kind)) continue;
      const space = db.scope(owner);
      if (link.paired) {
        if (!link.connectorDigest) continue;
        // Observe only valid active sessions; revoked/expired sessions require
        // deliberate re-pairing rather than a misleading outage notification.
        const session = await root.get(
          "connector-session",
          link.connectorDigest,
        );
        const current = await root.get("account", account._id);
        const at = now();
        if (
          session &&
          current?.user?.id === owner &&
          session.tenant === owner &&
          session.accountKey === account._id &&
          session.linkId === link._id &&
          session.linkRev === link.rev &&
          session.authVersion ===
            require("../auth/password").version(current) &&
          session.until > at &&
          Number.isFinite(session.at)
        ) {
          await notifications.connection?.(
            owner,
            account._id,
            link,
            at - session.at >= 60000 ? "offline" : "online",
            at,
          );
        }
        continue;
      }
      const health = await readHealth(space, link);
      if (health?.nextCheckAt > now()) continue;
      calls++;
      const at = now();
      try {
        const current = await root.get("account", account._id);
        if (
          !current ||
          (verified && !current.emailVerifiedAt) ||
          current.user?.id !== owner ||
          accountId(current.user.name) !== account._id
        ) {
          account = null;
          continue;
        }
        if ((await db.scope(owner).get("link", link._id))?.rev !== link.rev)
          continue;
        const credentials = db.open(link.secret, owner + link._id);
        const agent = credentials.mode
          ? require("../providers/delegated").delegated(
              link.kind,
              credentials,
              owner,
              env,
            )
          : adapter(link.kind, credentials, env);
        const rows = await agent.inventory();
        if (!stopped)
          await recordHealth(
            space,
            link,
            true,
            at,
            interval,
            rows.some((r) => r.issue),
          );
        if (!stopped)
          await notifications.connection?.(
            owner,
            account._id,
            link,
            "online",
            at,
          );
        if (!stopped)
          await notifications
            .inventory(current.user, link, rows, at)
            .catch(() => {});
      } catch {
        // Provider failure is not evidence of an application incident.
        if (!stopped) {
          await recordHealth(space, link, false, at, interval);
          const state = await readHealth(space, link);
          if (state?.status === "offline")
            await notifications.connection?.(
              owner,
              account._id,
              link,
              "offline",
              state.checkedAt,
            );
        }
      }
    }
    const cursor = {
      accountCursor,
      linkCursor,
      activeAccount: account?._id || null,
    };
    const previous = await root.get("monitor-cursor", cursorId);
    if (!previous) {
      try {
        await root.add("monitor-cursor", cursor, cursorId);
      } catch (error) {
        if (!(await root.get("monitor-cursor", cursorId))) throw error;
      }
    } else if (Object.keys(cursor).some((k) => previous[k] !== cursor[k])) {
      await root.update(previous, cursor);
    }
  }
  function tick() {
    if (stopped || !enabled) return Promise.resolve();
    if (!running)
      running = poll()
        .catch(() => {})
        .finally(() => {
          running = null;
        });
    return running;
  }
  if (enabled && auto) {
    timer = setInterval(tick, 30000);
    timer.unref();
  }
  return {
    tick,
    async close() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
module.exports = { createIncidentPoller };
