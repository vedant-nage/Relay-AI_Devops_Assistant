// Single active Relay instance: approvals interrupted before dispatch are
// cancelled; an operation that may have reached a provider is never replayed.
async function recoverInterruptedActions(db) {
  const root = db.scope("auth");
  let after = "";
  for (;;) {
    const accounts = await root.page("account", after, 50);
    if (!accounts.length) return;
    for (const account of accounts) {
      after = account._id;
      if (!account.user?.id) continue;
      const space = db.scope(account.user.id);
      let cursor = "";
      for (;;) {
        const actions = await space.page("action", cursor, 50);
        if (!actions.length) break;
        for (const action of actions) {
          cursor = action._id;
          if (!["checking", "dispatching"].includes(action.status)) continue;
          const uncertain = action.status === "dispatching";
          if (
            await space.update(action, {
              status: uncertain ? "uncertain" : "failed",
            })
          )
            await space.add("audit", {
              action: uncertain
                ? "Change unconfirmed after restart"
                : "Change not dispatched before restart",
              label: "Interrupted approval",
              detail: "Review current resource state; no automatic retry.",
            });
        }
      }
    }
  }
}
module.exports = { recoverInterruptedActions };
