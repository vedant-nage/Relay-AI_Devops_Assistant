const { accountId } = require("../auth/password");
// Opt-in background inventory checks. Bounded and non-overlapping; no AWS
// calls or AI calls. Pairing already delivers snapshots independently.
function createIncidentPoller({ db, adapter, env, notifications }) {
  let accountCursor = "",
    linkCursor = "",
    account = null;
  let stopped = false,
    running = null,
    timer;
  async function poll() {
    // At most five infrastructure requests and twenty scanned records per tick.
    let calls = 0;
    const root = db.scope("auth");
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
          !account.emailVerifiedAt ||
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
      if (link.paired || !["Docker", "Kubernetes"].includes(link.kind))
        continue;
      calls++;
      try {
        const current = await root.get("account", account._id);
        if (
          !current?.emailVerifiedAt ||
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
        const at = Date.now();
        const rows = await agent.inventory();
        if (!stopped)
          await notifications.inventory(current.user, link, rows, at);
      } catch {
        /* unavailable provider is not application recovery or failure */
      }
    }
  }
  function tick() {
    if (stopped || !notifications.enabled) return Promise.resolve();
    if (!running)
      running = poll()
        .catch(() => {})
        .finally(() => {
          running = null;
        });
    return running;
  }
  if (notifications.enabled) {
    timer = setInterval(tick, 60000);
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
