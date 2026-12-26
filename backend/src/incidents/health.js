const https = require("node:https");
const dns = require("node:dns/promises");
const net = require("node:net");
const { ensure } = require("../utils/ensure");
const { key, event, retain, mutate } = require("./history");

const { publicIPv4 } = require("../security/ip-policy");
function parseTarget(value) {
  ensure(
    typeof value === "string" && value.length <= 512 && !/[\\\s?#]/.test(value),
    "Invalid health URL.",
  );
  let url;
  try {
    url = new URL(value);
  } catch {
    ensure(false, "Invalid health URL.");
  }
  ensure(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      !net.isIP(url.hostname) &&
      /^[a-z0-9.-]+$/.test(url.hostname) &&
      /^\/[a-zA-Z0-9_./-]*$/.test(url.pathname),
    "Health checks require a public HTTPS hostname without credentials, custom port or query.",
  );
  return url;
}
function validateTarget(value, env) {
  const url = parseTarget(value);
  const allowed = (env.APP_HEALTH_HOSTS || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  ensure(
    allowed.includes(url.hostname),
    "Health checks require an operator-allowlisted public HTTPS hostname.",
  );
  return url;
}
async function probe(
  value,
  env,
  resolve = dns.lookup,
  request = https.request,
) {
  const url = validateTarget(value, env);
  const started = Date.now();
  let timer;
  try {
    const answers = await Promise.race([
      resolve(url.hostname, { all: true, family: 4 }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("DNS timeout")), 3000);
      }),
    ]);
    ensure(
      answers.length > 0 && answers.every((a) => publicIPv4(a.address)),
      "Health host resolved to an unsafe address.",
    );
    const pinned = answers[0].address;
    return await new Promise((resolveResult) => {
      // No agent pooling, redirect, body consumption, or second DNS lookup.
      const req = request(
        url,
        {
          method: "HEAD",
          agent: false,
          family: 4,
          autoSelectFamily: false,
          lookup: (_, opts, cb) =>
            opts.all
              ? cb(null, [{ address: pinned, family: 4 }])
              : cb(null, pinned, 4),
          signal: AbortSignal.timeout(5000),
          rejectUnauthorized: true,
          headers: { "User-Agent": "Relay-Health" },
        },
        (res) => {
          const status = res.statusCode;
          res.destroy();
          resolveResult({
            ok: status >= 200 && status < 300,
            status,
            latency: Date.now() - started,
          });
        },
      );
      req.on("error", () =>
        resolveResult({
          ok: false,
          status: null,
          latency: Date.now() - started,
        }),
      );
      req.end();
    });
  } finally {
    clearTimeout(timer);
  }
}
const pending = new Set();
async function runMonitor(space, monitor, env, check = probe) {
  if (pending.has(monitor._id) || pending.size >= 5) return;
  pending.add(monitor._id);
  try {
    return await checkMonitor(space, monitor, env, check);
  } finally {
    pending.delete(monitor._id);
  }
}
async function checkMonitor(space, monitor, env, check) {
  const id = monitor._id;
  const current = await space.get("link", monitor.linkId);
  if (
    !current ||
    current.rev !== monitor.linkRev ||
    monitor.nextAt > Date.now()
  )
    return;
  // Claim before network I/O; stale claims can be recovered after the interval.
  const claim = Date.now();
  if (!(await space.update(monitor, { nextAt: claim + 60000, claim }))) return;
  let result;
  try {
    result = await check(monitor.url, env);
  } catch (error) {
    result = {
      ok: error.publicMessage ? null : false,
      status: null,
      latency: null,
    };
  }
  const fresh = await space.get("app-monitor", id);
  if (
    !fresh ||
    fresh.claim !== claim ||
    (await space.get("link", monitor.linkId))?.rev !== monitor.linkRev
  )
    return;
  if (result.ok === null) {
    await space.update(fresh, {
      lastOk: null,
      streak: 0,
      checkedAt: Date.now(),
      status: null,
      latency: null,
      blocked: true,
    });
    return;
  }
  const streak =
    fresh.lastOk === result.ok ? Math.min(2, (fresh.streak || 0) + 1) : 1;
  let health = fresh.health || "unknown";
  const events = [...(fresh.events || [])];
  if (streak >= 2) {
    const next = result.ok ? "healthy" : "failed";
    if (health !== next && (next === "failed" || health === "failed"))
      events.push(
        event(next === "failed" ? "http-down" : "http-up", Date.now()),
      );
    health = next;
  }
  await space.update(fresh, {
    blocked: false,
    lastOk: result.ok,
    streak,
    health,
    checkedAt: Date.now(),
    status: result.status,
    latency: result.latency,
    events: retain(events),
  });
}
async function configure(space, link, url, env) {
  const target = validateTarget(url, env).href;
  return mutate(
    space,
    "app-monitor",
    key("app-monitor", link.owner, link._id, link.rev),
    (old) =>
      old?.url === target
        ? null
        : {
            linkId: link._id,
            linkRev: link.rev,
            url: target,
            claim: null,
            nextAt: old?.nextAt || 0,
            streak: 0,
            lastOk: null,
            health: "unknown",
            checkedAt: null,
            blocked: false,
            status: null,
            latency: null,
            events: [],
          },
  );
}
function createAppPoller(db, env, requireVerified, check = probe) {
  let timer,
    running,
    stopped = false,
    accountCursor = "",
    monitorCursor = "",
    monitorType = "app-monitor",
    account;
  const root = db.scope("auth");
  async function scan() {
    for (
      let scanned = 0, calls = 0;
      !stopped && scanned < 20 && calls < 5;
      scanned++
    ) {
      if (!account) {
        [account] = await root.page("account", accountCursor, 1);
        if (!account) {
          accountCursor = "";
          break;
        }
        accountCursor = account._id;
        monitorCursor = "";
        monitorType = "app-monitor";
      }
      const fresh = await root.get("account", account._id);
      if (!fresh?.user?.id || (requireVerified && !fresh.emailVerifiedAt)) {
        account = null;
        continue;
      }
      const space = db.scope(fresh.user.id);
      const [monitor] = await space.page(monitorType, monitorCursor, 1);
      if (!monitor) {
        if (monitorType === "app-monitor") {
          monitorType = "website-monitor";
          monitorCursor = "";
        } else account = null;
        continue;
      }
      monitorCursor = monitor._id;
      if (monitor.nextAt > Date.now()) continue;
      calls++;
      if (monitorType === "website-monitor")
        await require("./websites").runWebsite(
          space,
          monitor,
          env,
          fresh,
          check,
        );
      else await runMonitor(space, monitor, env, check);
    }
  }
  function tick() {
    if (
      stopped ||
      (!env.APP_HEALTH_HOSTS && env.APP_HEALTH_SELF_SERVICE !== "true") ||
      env.APP_HEALTH_BACKGROUND !== "true"
    )
      return Promise.resolve();
    if (!running)
      running = scan().finally(() => {
        running = null;
      });
    return running;
  }
  if (
    (env.APP_HEALTH_HOSTS || env.APP_HEALTH_SELF_SERVICE === "true") &&
    env.APP_HEALTH_BACKGROUND === "true"
  ) {
    timer = setInterval(() => {
      tick().catch(() => {});
    }, 15000);
    timer.unref();
  }
  return {
    tick,
    async close() {
      stopped = true;
      clearInterval(timer);
      await running?.catch(() => {});
    },
  };
}
module.exports = {
  publicIPv4,
  validateTarget,
  parseTarget,
  probe,
  configure,
  runMonitor,
  createAppPoller,
};
