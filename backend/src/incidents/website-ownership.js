const { createHash } = require("node:crypto");
const dns = require("node:dns/promises");
const https = require("node:https");
const { ensure } = require("../utils/ensure");
const { publicIPv4 } = require("../security/ip-policy");
const { parseTarget } = require("./health");
const PATH = "/.well-known/relay-verification.txt";
const LEASE = 30 * 86400000;
let active = 0;
function challenge(owner, value) {
  const host = parseTarget(value).hostname;
  ensure(
    host.includes(".") && !host.endsWith("."),
    "Enter a public DNS hostname.",
  );
  const token =
    "relay-verification=" +
    createHash("sha256")
      .update(JSON.stringify(["relay-website-v1", owner, host]))
      .digest("hex");
  return {
    host,
    token,
    txtName: "_relay-verification." + host,
    fileUrl: "https://" + host + PATH,
  };
}
async function verify(
  ch,
  { txt = dns.resolveTxt, lookup = dns.lookup, request = https.request } = {},
) {
  ensure(active < 3, "Verification busy. Try again shortly.", 429);
  active++;
  let timer;
  const bound = (promise) =>
    Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("DNS timeout")), 3000);
      }),
    ]).finally(() => clearTimeout(timer));
  try {
    // TXT is an ownership assertion on the exact hostname. The actual health
    // probe independently resolves and pins a public address every time.
    try {
      const records = await bound(txt(ch.txtName));
      if (records.some((r) => r.join("") === ch.token)) return true;
    } catch {}
    const answers = await bound(lookup(ch.host, { all: true, family: 4 }));
    ensure(
      answers.length > 0 && answers.every((a) => publicIPv4(a.address)),
      "Verification hostname is unsafe.",
    );
    const pinned = answers[0].address;
    return await new Promise((resolve) => {
      const req = request(
        ch.fileUrl,
        {
          method: "GET",
          agent: false,
          family: 4,
          autoSelectFamily: false,
          lookup: (_, opts, cb) =>
            opts.all
              ? cb(null, [{ address: pinned, family: 4 }])
              : cb(null, pinned, 4),
          rejectUnauthorized: true,
          signal: AbortSignal.timeout(5000),
          headers: { "User-Agent": "Relay-Ownership" },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.destroy();
            return resolve(false);
          }
          let size = 0;
          const chunks = [];
          res.on("data", (chunk) => {
            size += chunk.length;
            if (size > 256) {
              res.destroy();
              resolve(false);
            } else chunks.push(Buffer.from(chunk));
          });
          res.on("end", () =>
            resolve(Buffer.concat(chunks).toString("utf8").trim() === ch.token),
          );
          res.on("error", () => resolve(false));
        },
      );
      req.on("error", () => resolve(false));
      req.end();
    });
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    active--;
  }
}
function probeEnv(row, env, now = Date.now()) {
  if (
    env.APP_HEALTH_SELF_SERVICE === "true" &&
    row.verifiedHost &&
    row.verifiedUntil > now &&
    parseTarget(row.url).hostname === row.verifiedHost
  )
    return {
      ...env,
      APP_HEALTH_HOSTS: [env.APP_HEALTH_HOSTS, row.verifiedHost]
        .filter(Boolean)
        .join(","),
    };
  return env;
}
async function authorize(owner, body, env, prior, verifier = verify) {
  const { config } = require("./websites");
  try {
    return { ...config(body, env), verifiedHost: null, verifiedUntil: null };
  } catch (error) {
    if (env.APP_HEALTH_SELF_SERVICE !== "true") throw error;
  }
  const ch = challenge(owner, body?.url);
  // Validate the full URL and name before any network I/O.
  const fields = config(body, { ...env, APP_HEALTH_HOSTS: ch.host });
  if (
    prior?.verifiedHost === ch.host &&
    prior.verifiedUntil > Date.now() &&
    body.renew !== true
  )
    return {
      ...fields,
      verifiedHost: ch.host,
      verifiedUntil: prior.verifiedUntil,
    };
  ensure(
    await verifier(ch),
    "Verify ownership using the TXT record or verification file before saving.",
    403,
  );
  return {
    ...fields,
    verifiedHost: ch.host,
    verifiedUntil: Date.now() + LEASE,
  };
}
module.exports = { challenge, verify, authorize, probeEnv, LEASE };
