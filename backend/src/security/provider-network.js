const dns = require("node:dns/promises");
const net = require("node:net");
const { ensure } = require("../utils/ensure");
const { publicIPv4 } = require("./ip-policy");

// Only public IPv4 or an exact operator-authorized RFC1918 destination.
// IPv6 is deliberately unsupported until equivalent policy is implemented.
function privateIPv4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  );
}

function providerNetwork(env = {}, resolve = dns.lookup) {
  let privateOrigins;
  try {
    privateOrigins = JSON.parse(env.RELAY_PROVIDER_PRIVATE_IPS || "{}");
    ensure(
      privateOrigins &&
        typeof privateOrigins === "object" &&
        !Array.isArray(privateOrigins) &&
        Object.values(privateOrigins).every(
          (ips) => Array.isArray(ips) && ips.every(privateIPv4),
        ),
      "Invalid private provider IP policy.",
    );
  } catch {
    ensure(false, "Invalid private provider IP policy.", 403);
  }
  return async (origin) => {
    const { hostname } = origin;
    const local =
      env.RELAY_ALLOW_LOCAL_PROVIDER === "true" &&
      !env.PUBLIC_ORIGIN &&
      (!env.BIND || env.BIND === "127.0.0.1") &&
      hostname === "127.0.0.1";
    const allowed = Object.hasOwn(privateOrigins, origin.origin)
      ? privateOrigins[origin.origin]
      : [];
    const safe = (ip) =>
      (local && ip === "127.0.0.1") ||
      (privateIPv4(ip) && allowed.includes(ip)) ||
      publicIPv4(ip);
    ensure(
      !hostname.startsWith("["),
      "IPv6 provider addresses are not supported.",
      403,
    );
    let timer;
    try {
      const answers = net.isIP(hostname)
        ? [{ address: hostname, family: net.isIP(hostname) }]
        : await Promise.race([
            resolve(hostname, { all: true, family: 4 }),
            new Promise((_, reject) => {
              timer = setTimeout(
                () => reject(Error("Provider DNS timeout")),
                3000,
              );
            }),
          ]);
      ensure(
        Array.isArray(answers) &&
          answers.length &&
          answers.every(
            (answer) => answer.family === 4 && safe(answer.address),
          ),
        "Provider resolved to an unsafe address.",
        403,
      );
      const address = answers[0].address;
      return {
        family: 4,
        autoSelectFamily: false,
        lookup: (_, opts, callback) =>
          opts.all
            ? callback(null, [{ address, family: 4 }])
            : callback(null, address, 4),
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
module.exports = { providerNetwork };
