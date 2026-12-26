const { uuid, hash } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { probe, validateTarget } = require("./health");

const TYPE = "website-monitor";
const MAX_WEBSITES = 10;
const INTERVAL = 60000;
const MAX_SAMPLES = 500;
const pending = new Set();

function config(body, env) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  ensure(
    name && name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name),
    "Enter an application name (up to 80 characters).",
  );
  return { name, url: validateTarget(body?.url, env).href };
}
function reset() {
  return {
    generation: uuid(),
    claim: null,
    nextAt: 0,
    checkedAt: null,
    health: "unknown",
    blocked: false,
    lastOk: null,
    streak: 0,
    status: null,
    latency: null,
    samples: [],
    events: [],
    outbox: [],
    github: null,
  };
}
function present(row) {
  const {
    _id,
    name,
    url,
    health,
    blocked,
    checkedAt,
    nextAt,
    status,
    latency,
  } = row;
  const samples = row.samples || [];
  const observed = samples.filter((s) => s.ok !== null);
  const deployments = (row.github?.events || []).filter(
    (e) => e.at >= Date.now() - 90 * 86400000,
  );
  return {
    id: _id,
    generation: row.generation,
    name,
    url,
    health,
    blocked,
    checkedAt,
    nextAt,
    status,
    latency,
    verifiedUntil: row.verifiedUntil || null,
    reference: hash(row._id + ":" + row.generation).slice(0, 16),
    samples,
    events: (row.events || []).map((event) => {
      const deployment =
        event.kind === "incident" &&
        deployments.find((d) => d.at <= event.at && event.at - d.at <= 3600000);
      return deployment
        ? {
            ...event,
            correlation: {
              sha: deployment.sha,
              minutes: Math.floor((event.at - deployment.at) / 60000),
            },
          }
        : event;
    }),
    github: row.github
      ? {
          repo: row.github.repo,
          environment: row.github.environment,
          syncedAt: row.github.syncedAt,
          events: deployments,
        }
      : null,
    uptime: observed.length
      ? (100 * observed.filter((s) => s.ok).length) / observed.length
      : null,
  };
}
async function addWebsite(space, owner, body, env, authorized) {
  const fields = authorized || config(body, env);
  // Fixed tenant-specific slots make the capacity limit safe across requests
  // and instances; duplicate-key contention never creates an extra slot.
  for (let i = 0; i < MAX_WEBSITES; i++) {
    const id = hash(JSON.stringify([TYPE, owner, i]));
    if (await space.get(TYPE, id)) continue;
    try {
      return await space.add(TYPE, { ...fields, ...reset() }, id);
    } catch (error) {
      if (!(await space.get(TYPE, id))) throw error;
    }
  }
  ensure(false, "Website limit reached (10 per workspace).", 409);
}

async function runWebsite(
  space,
  row,
  env,
  account,
  check = probe,
  now = Date.now,
) {
  const key = row._id;
  if (pending.has(key) || pending.size >= 3) return false;
  pending.add(key);
  try {
    const at = now();
    if (row.nextAt > at) return false;
    const claim = uuid();
    if (!(await space.update(row, { claim, nextAt: at + INTERVAL })))
      return false;
    let result;
    try {
      result = await check(
        row.url,
        require("./website-ownership").probeEnv(row, env, at),
      );
    } catch (error) {
      result = {
        ok: error.publicMessage ? null : false,
        status: null,
        latency: null,
      };
    }
    const sample = {
      at: now(),
      ok: result.ok === null ? null : result.ok === true,
      status: result.status ?? null,
      latency: result.latency ?? null,
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await space.get(TYPE, key);
      if (
        !current ||
        current.generation !== row.generation ||
        current.claim !== claim
      )
        return false;
      const blocked = sample.ok === null;
      const streak = blocked
        ? 0
        : current.lastOk === sample.ok
          ? Math.min(2, current.streak + 1)
          : 1;
      const health =
        streak >= 2 ? (sample.ok ? "healthy" : "failed") : current.health;
      const transition =
        health !== current.health &&
        (health === "failed" || current.health === "failed");
      const events = [...current.events];
      const outbox = [...current.outbox];
      if (transition) {
        events.push({
          at: sample.at,
          kind: health === "failed" ? "incident" : "recovery",
        });
        if (
          env.INCIDENT_EMAIL_ALERTS === "true" &&
          account?.emailVerifiedAt &&
          account.user.id === current.owner &&
          outbox.length < 100
        ) {
          outbox.push({
            id: uuid(),
            createdAt: sample.at,
            accountKey: account._id,
            linkId: key,
            linkRev: current.generation,
            targetType: TYPE,
            kind: "Public website",
            reference: present(current).reference,
            event: health === "failed" ? "incident" : "recovery",
            reasons: [
              health === "failed"
                ? "Two consecutive HTTPS health checks failed."
                : "Two consecutive HTTPS health checks succeeded.",
            ],
          });
        }
      }
      if (
        await space.update(current, {
          checkedAt: sample.at,
          status: sample.status,
          latency: sample.latency,
          blocked,
          health,
          lastOk: sample.ok,
          streak,
          samples: [...current.samples, sample].slice(-MAX_SAMPLES),
          events: events.slice(-100),
          outbox,
        })
      )
        return true;
    }
    return false;
  } finally {
    pending.delete(key);
  }
}
module.exports = {
  TYPE,
  MAX_WEBSITES,
  config,
  reset,
  present,
  addWebsite,
  runWebsite,
};
