const https = require("node:https");
const { providerNetwork } = require("../security/provider-network");
const { step } = require("../monitoring/trace");
function call(c, path, method = "GET", body = null, plain = false) {
  return step(method + " " + path.split("?")[0], () =>
    transport(c, path, method, body, plain),
  );
}
function transport(c, path, method, body, plain, timeoutMs = 12000) {
  // Do not let resource identifiers alter the configured origin or traverse
  // provider API paths. Private origins remain an explicit admin opt-in.
  const origin = new URL(c.endpoint);
  const target = new URL(c.endpoint + path);
  if (
    origin.protocol !== "https:" ||
    origin.origin !== c.endpoint ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    /%(?:2f|5c|00|25)/i.test(path.split("?")[0]) ||
    target.origin !== origin.origin ||
    target.hash ||
    path.split("?")[0] !== target.pathname
  )
    throw Error("Invalid provider request path");
  const headers = c.token ? { authorization: "Bearer " + c.token } : {};
  if (body) headers["content-type"] = "application/merge-patch+json";
  return (c.network || providerNetwork())(origin).then(
    (network) =>
      new Promise((resolve, reject) => {
        const req = https.request(
          target,
          {
            ...network,
            method,
            headers,
            agent: false,
            rejectUnauthorized: true,
            ca: c.ca || undefined,
            cert: c.cert || undefined,
            key: c.key || undefined,
            signal: AbortSignal.timeout(timeoutMs),
          },
          (res) => {
            const chunks = [];
            let bytes = 0;
            res.on("error", reject);
            res.on("aborted", () =>
              reject(Error("Incomplete provider response")),
            );
            res.on("close", () => {
              if (!res.complete) reject(Error("Incomplete provider response"));
            });
            res.on("data", (chunk) => {
              bytes += chunk.length;
              if (bytes > 4e6) res.destroy(new Error("Payload limit"));
              else chunks.push(chunk);
            });
            res.on("end", () => {
              if (res.statusCode < 200 || res.statusCode >= 300)
                return reject(Error("Provider status " + res.statusCode));
              const bytesRead = Buffer.concat(chunks);
              if (plain === "buffer") return resolve(bytesRead);
              const text = bytesRead.toString();
              try {
                resolve(plain ? text : text ? JSON.parse(text) : {});
              } catch (err) {
                reject(err);
              }
            });
          },
        );
        req.on("error", reject);
        req.end(body ? JSON.stringify(body) : undefined);
      }),
  );
}
module.exports = { call, transport };
