const https = require("node:https");
const { step } = require("../monitoring/trace");
function call(c, path, method = "GET", body = null, plain = false) {
  return step(method + " " + path.split("?")[0], () =>
    transport(c, path, method, body, plain),
  );
}
function transport(c, path, method, body, plain) {
  const headers = c.token ? { authorization: "Bearer " + c.token } : {};
  if (body) headers["content-type"] = "application/merge-patch+json";
  return new Promise((resolve, reject) => {
    const req = https.request(
      c.endpoint + path,
      {
        method,
        headers,
        agent: false,
        rejectUnauthorized: true,
        ca: c.ca || undefined,
        cert: c.cert || undefined,
        key: c.key || undefined,
        signal: AbortSignal.timeout(12000),
      },
      (res) => {
        const chunks = [];
        let bytes = 0;
        res.on("error", reject);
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
  });
}
module.exports = { call };
