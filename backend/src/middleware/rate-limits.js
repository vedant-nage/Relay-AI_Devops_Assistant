const { ipKeyGenerator } = require("express-rate-limit");
const { isIP } = require("node:net");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const { validEmail } = require("../services/email");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function setting(env, name, fallback, max = 1_000_000) {
  const value = env[name];
  if (value === undefined || value === "") return fallback;
  if (
    !/^\d+$/.test(String(value)) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) < 1 ||
    Number(value) > max
  )
    throw Error("Invalid " + name);
  return Number(value);
}

// Explicit proxy addresses only. Never infer trust from PUBLIC_ORIGIN,
// arbitrary forwarded headers, a hop count, or an unrestricted subnet.
function configureProxyTrust(app, env) {
  const value = env.RELAY_TRUSTED_PROXY_CIDRS || "";
  const trusted = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  for (const entry of trusted) {
    const parts = entry.split("/");
    const family = isIP(parts[0]);
    const prefix = parts[1];
    if (
      !family ||
      parts.length > 2 ||
      (parts.length === 2 &&
        (!/^\d+$/.test(prefix) ||
          Number(prefix) < 1 ||
          Number(prefix) > (family === 4 ? 32 : 128)))
    )
      throw Error("Invalid RELAY_TRUSTED_PROXY_CIDRS");
  }
  app.set("trust proxy", trusted.length ? trusted : false);
}

// Every key has a fixed window beginning on its first hit. Expired entries
// can be discarded in insertion order because the clock is monotonic. At the
// cardinality ceiling, reject new keys until space frees up; eviction would
// let a rotating identity reset quotas. No timer or raw credentials stored.
function createBucket(
  limit,
  windowMs,
  maxKeys,
  clock = () => performance.now(),
) {
  const entries = new Map();
  return {
    take(key) {
      const now = clock();
      for (const [k, row] of entries) {
        if (row.until > now) break;
        entries.delete(k);
      }
      let row = entries.get(key);
      if (!row) {
        if (entries.size >= maxKeys)
          return {
            allowed: false,
            remaining: 0,
            reset: Math.max(
              1,
              Math.ceil((entries.values().next().value.until - now) / 1000),
            ),
          };
        row = { count: 0, until: now + windowMs };
        entries.set(key, row);
      }
      const allowed = row.count < limit;
      if (allowed) row.count++;
      return {
        allowed,
        remaining: Math.max(0, limit - row.count),
        reset: Math.max(1, Math.ceil((row.until - now) / 1000)),
      };
    },
  };
}

const digest = (key) => createHash("sha256").update(key).digest("hex");
const ipKey = (req) => ipKeyGenerator(req.ip || req.socket.remoteAddress || "");
const accountKey = (req) => req.user?.id || null;
const emailKey = (req) => {
  const value = req.body?.email;
  const normalized =
    typeof value === "string" ? value.trim().toLowerCase() : "";
  return validEmail(normalized) ? digest(normalized) : null;
};
const tokenKey = (req) => {
  const match = req.headers.authorization?.match(/^Bearer ([a-f0-9]{48})$/);
  return match ? digest(match[1]) : null;
};

function createRateLimits(env = {}) {
  const maxKeys = setting(env, "RATE_LIMIT_MAX_KEYS", 4096, 50_000);
  function policy(name, fallback, key, windowMs = MINUTE) {
    const limit = setting(env, "RATE_LIMIT_" + name, fallback);
    const bucket = createBucket(limit, windowMs, maxKeys);
    return (req, res, next) => {
      const id = key(req);
      if (id === null) return next();
      const result = bucket.take(id);
      // For overlapping policies, expose the most constrained current quota.
      // On rejection always report the rejecting policy and its reset time.
      const previous = Number(res.getHeader("RateLimit-Remaining") ?? Infinity);
      if (!result.allowed || result.remaining <= previous) {
        res.set({
          "RateLimit-Limit": String(limit),
          "RateLimit-Remaining": String(result.remaining),
          "RateLimit-Reset": String(result.reset),
          "RateLimit-Policy": limit + ";w=" + windowMs / 1000,
        });
      }
      if (result.allowed) return next();
      return res
        .set("Cache-Control", "no-store")
        .set("Retry-After", String(result.reset))
        .status(429)
        .json({ error: "Too many requests. Try again later." });
    };
  }

  const ip = policy("IP_PER_MINUTE", 240, ipKey);
  const apiGlobal = policy("API_GLOBAL_PER_MINUTE", 6000, () => "all");
  const authGlobal = policy("AUTH_GLOBAL_PER_MINUTE", 120, () => "all");
  const account = policy("ACCOUNT_PER_MINUTE", 180, accountKey);
  const authIp = policy("AUTH_IP_PER_MINUTE", 15, ipKey);
  const authEmail = policy("AUTH_EMAIL_PER_MINUTE", 10, emailKey);
  const recoveryIp = policy("RECOVERY_IP_PER_MINUTE", 10, ipKey);
  const recoveryEmail = policy("RECOVERY_EMAIL_PER_HOUR", 10, emailKey, HOUR);
  const passwordIp = policy("PASSWORD_IP_PER_MINUTE", 8, ipKey);
  const passwordAccount = policy("PASSWORD_ACCOUNT_PER_MINUTE", 8, accountKey);
  const profileIp = policy("PROFILE_IP_PER_MINUTE", 20, ipKey);
  const profileAccount = policy("PROFILE_ACCOUNT_PER_MINUTE", 20, accountKey);
  const aiIp = policy("AI_IP_PER_MINUTE", 30, ipKey);
  const aiAccount = policy("AI_ACCOUNT_PER_MINUTE", 15, accountKey);
  const pairIp = policy("PAIR_IP_PER_MINUTE", 10, ipKey);
  const pairAccount = policy("PAIR_ACCOUNT_PER_MINUTE", 5, accountKey);
  const claimIp = policy("CLAIM_IP_PER_MINUTE", 10, ipKey);
  const snapshotIp = policy("SNAPSHOT_IP_PER_MINUTE", 120, ipKey);
  const snapshotToken = policy("SNAPSHOT_TOKEN_PER_MINUTE", 30, tokenKey);
  const connectionAccount = policy(
    "CONNECTION_ACCOUNT_PER_MINUTE",
    20,
    accountKey,
  );
  const actionAccount = policy("ACTION_ACCOUNT_PER_MINUTE", 15, accountKey);
  const recoveryRequest = [
    "/api/auth/forgot-password",
    "/api/auth/resend-verification",
  ];
  const recoveryConfirm = [
    "/api/auth/reset-password",
    "/api/auth/verify-email",
  ];
  const aiOnly = (middleware) => (req, res, next) =>
    req.body?.assist === true || req.body?.assist === "answer"
      ? middleware(req, res, next)
      : next();

  return {
    // Apply before parsing, authentication and database access.
    registerIP(app) {
      app.use("/api", ip, apiGlobal);
    },
    // Apply route policies after parsing, before authentication lookup.
    registerPublic(app) {
      // Login/register/demo are implemented by a parameterized route.
      // Match that route's decoded action value, so an encoded character
      // cannot bypass the more restrictive authentication policies.
      app.post("/api/auth/:action", (req, res, next) =>
        ["login", "register", "demo"].includes(req.params.action)
          ? authIp(req, res, next)
          : next(),
      );
      app.post("/api/auth/:action", (req, res, next) =>
        ["login", "register"].includes(req.params.action)
          ? authEmail(req, res, next)
          : next(),
      );
      app.post([...recoveryRequest, ...recoveryConfirm], recoveryIp);
      app.post(recoveryRequest, recoveryEmail);
      app.post("/api/auth/change-password", passwordIp);
      app.post("/api/auth/:action", (req, res, next) =>
        ["login", "register", "demo"].includes(req.params.action)
          ? authGlobal(req, res, next)
          : next(),
      );
      app.post(
        [...recoveryRequest, ...recoveryConfirm, "/api/auth/change-password"],
        authGlobal,
      );
      app.patch("/api/auth/profile", profileIp);
      app.post("/api/chat", aiOnly(aiIp));
      app.post("/api/explain/:id", aiIp);
      app.post("/api/docker/pair", pairIp);
      app.post("/api/docker/claim", claimIp);
      app.post("/api/docker/snapshot", snapshotIp);
      app.post("/api/docker/config", snapshotIp);
    },
    // Account keys use only verified session identity. Sessions and IP changes
    // don't reset these budgets. Invalid bearer tokens are filtered before
    // allocating a token bucket (see the authenticated connector handler).
    registerAccount(app) {
      app.use("/api", account);
      app.post("/api/auth/change-password", passwordAccount);
      app.patch("/api/auth/profile", profileAccount);
      app.post("/api/chat", aiOnly(aiAccount));
      app.post("/api/explain/:id", aiAccount);
      app.post("/api/docker/pair", pairAccount);
      app.put("/api/docker/scope/:id", pairAccount);
      app.post("/api/links", connectionAccount);
      app.post(
        [
          "/api/websites",
          "/api/websites/verification",
          "/api/websites/:id/check",
          "/api/websites/:id/github",
        ],
        connectionAccount,
      );
      app.patch("/api/websites/:id", connectionAccount);
      app.delete(
        ["/api/websites/:id", "/api/websites/:id/github"],
        connectionAccount,
      );
      app.delete("/api/links/:id", connectionAccount);
      app.post("/api/actions/:id", actionAccount);
    },
    snapshotToken,
  };
}

module.exports = { configureProxyTrust, createRateLimits, createBucket };
