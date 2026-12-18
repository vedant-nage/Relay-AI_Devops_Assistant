const { createBackup, verifyBackup } = require("./backup");
const { uuid } = require("./store");
const DAY = 86400000;
const LEASE = 30 * 60000;
const RETRY = 15 * 60000;
const KEY = "scheduled-backup";
function createBackupScheduler({
  db,
  env,
  now = Date.now,
  auto = true,
  create = createBackup,
  verify = verifyBackup,
  report = console.error,
}) {
  const enabled = env.BACKUP_SCHEDULE_ENABLED === "true";
  const interval = Number(env.BACKUP_INTERVAL_HOURS || 24) * 3600000;
  if (
    enabled &&
    (!Number.isSafeInteger(interval) ||
      interval < 3600000 ||
      interval > 7 * DAY)
  )
    throw Error("BACKUP_INTERVAL_HOURS must be 1–168.");
  if (
    enabled &&
    (env.MEMORY === "true" || !/^[a-f0-9]{64}$/i.test(env.BACKUP_KEY || ""))
  )
    throw Error(
      "Scheduled backups require persistent storage and a separate BACKUP_KEY.",
    );
  const root = db.scope("auth");
  let timer,
    running,
    closed = false;
  async function run() {
    const at = now();
    let row = await root.get("backup-schedule", KEY);
    if (!row) {
      try {
        row = await root.add(
          "backup-schedule",
          { nextRunAt: at, status: "pending" },
          KEY,
        );
      } catch (error) {
        if (!(await root.get("backup-schedule", KEY))) throw error;
        return;
      }
    }
    if (row.nextRunAt > at || row.leaseUntil > at) return;
    const claim = uuid();
    if (
      !(await root.update(row, {
        claim,
        leaseUntil: at + LEASE,
        status: "running",
      }))
    )
      return;
    let success = false;
    try {
      const result = await create(env, {
        onlineSnapshot: Boolean(env.MONGO_URL),
      });
      await verify(result.file, env);
      success = true;
    } catch {
      // Never log credentials, connection URLs, or file contents.
      report(
        "Relay scheduled backup failed. Check backup storage, key and database configuration.",
      );
    }
    const fresh = await root.get("backup-schedule", KEY);
    if (fresh?.claim !== claim) return;
    await root.update(fresh, {
      status: success ? "verified" : "failed",
      leaseUntil: 0,
      nextRunAt: now() + (success ? interval : RETRY),
      lastAttemptAt: at,
      lastSuccessAt: success ? now() : fresh.lastSuccessAt || null,
    });
  }
  function tick() {
    if (!enabled || closed) return Promise.resolve();
    if (!running)
      running = run()
        .catch(() => report("Relay backup scheduler unavailable."))
        .finally(() => (running = null));
    return running;
  }
  if (enabled && auto) {
    timer = setInterval(tick, 60000);
    timer.unref();
    void tick();
  }
  return {
    tick,
    async close() {
      closed = true;
      clearInterval(timer);
      await running;
    },
  };
}
module.exports = { createBackupScheduler };
