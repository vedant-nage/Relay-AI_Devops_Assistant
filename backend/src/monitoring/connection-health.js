const { hash } = require("../storage/store");
const idFor = (link) => "health-" + hash(link._id);
async function readHealth(space, link) {
  const row = await space.get("monitor-status", idFor(link));
  return row?.linkRev === link.rev ? row : null;
}
async function recordHealth(
  space,
  link,
  ok,
  at,
  interval = 60000,
  unhealthy = false,
) {
  const id = idFor(link);
  for (let i = 0; i < 3; i++) {
    if ((await space.get("link", link._id))?.rev !== link.rev) return;
    const old = await space.get("monitor-status", id);
    const current = old?.linkRev === link.rev ? old : null;
    if (current && current.checkedAt > at) return;
    const failures = ok ? 0 : Math.min(10, (current?.failures || 0) + 1);
    const next = {
      linkRev: link.rev,
      checkedAt: at,
      lastSeenAt: ok ? at : current?.lastSeenAt || null,
      failures,
      status: ok ? "online" : failures >= 2 ? "offline" : "degraded",
      nextCheckAt:
        at +
        (ok
          ? unhealthy
            ? Math.max(30000, interval / 2)
            : interval
          : Math.min(600000, interval * 2 ** Math.min(failures - 1, 4))),
    };
    if (old) {
      if (await space.update(old, next)) return;
    } else {
      try {
        await space.add("monitor-status", next, id);
        return;
      } catch (error) {
        if (!(await space.get("monitor-status", id))) throw error;
      }
    }
  }
}
async function statusFor(space, link, now = Date.now()) {
  const row = await readHealth(space, link);
  if (!row) return { status: "unknown", lastSeenAt: null };
  return {
    status:
      row.status === "online" && now > row.nextCheckAt + 120000
        ? "stale"
        : row.status,
    lastSeenAt: row.lastSeenAt,
    checkedAt: row.checkedAt,
  };
}
module.exports = { readHealth, recordHealth, statusFor, idFor };
