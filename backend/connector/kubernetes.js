// Runs inside one namespace. Uses the projected service account token and
// cluster CA; only one fixed GET operation. Never receives remote commands.
const fs = require("node:fs");
const https = require("node:https");
const { setTimeout: wait } = require("node:timers/promises");
const dir = "/var/run/secrets/kubernetes.io/serviceaccount";
async function pods() {
  const namespace = fs.readFileSync(dir + "/namespace", "utf8").trim();
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(namespace))
    throw Error("Invalid namespace");
  return new Promise((resolve, reject) => {
    const req = https.request(
      "https://kubernetes.default.svc/api/v1/namespaces/" +
        namespace +
        "/pods?limit=100",
      {
        method: "GET",
        ca: fs.readFileSync(dir + "/ca.crt"),
        agent: false,
        headers: {
          Authorization:
            "Bearer " + fs.readFileSync(dir + "/token", "utf8").trim(),
        },
        signal: AbortSignal.timeout(10000),
      },
      (res) => {
        const chunks = [];
        let size = 0;
        if (res.statusCode !== 200) {
          res.destroy();
          return reject(Error("Pod inventory unavailable"));
        }
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > 4 * 1024 * 1024) {
            res.destroy();
            reject(Error("Inventory too large"));
          } else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks)));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}
function collect(data) {
  if (!Array.isArray(data?.items)) throw Error("Unexpected inventory");
  return data.items.slice(0, 100).map((p) => {
    const state = [
      "Pending",
      "Running",
      "Succeeded",
      "Failed",
      "Unknown",
    ].includes(p.status?.phase)
      ? p.status.phase
      : "Unknown";
    const containers = [
      ...(p.status?.initContainerStatuses || []),
      ...(p.status?.containerStatuses || []),
    ];
    const reasons = containers.map(
      (c) => c.state?.waiting?.reason || c.state?.terminated?.reason,
    );
    const signals = [];
    if (reasons.includes("CrashLoopBackOff")) signals.push("CrashLoopBackOff");
    if (reasons.some((r) => ["ImagePullBackOff", "ErrImagePull"].includes(r)))
      signals.push("ImagePullBackOff");
    if (reasons.includes("OOMKilled")) signals.push("OOMKilled");
    const ready = p.status?.conditions?.some(
      (c) => c.type === "Ready" && c.status === "True",
    );
    const issue = state === "Failed" || signals.length > 0;
    return {
      id: p.metadata.uid,
      name: p.metadata.name,
      state,
      issue,
      health: issue
        ? "failed"
        : state === "Running" && ready
          ? "healthy"
          : "unknown",
      // Backend recognizes only fixed diagnostic markers, never raw pod spec/logs.
      signals: require("../src/diagnostics/markers").encodeMarkers(
        require("../src/diagnostics/analyze")
          .diagnose(signals.join("\n"))
          .findings.map((f) => f.title),
      ),
    };
  });
}
async function main() {
  const url = new URL(process.env.RELAY_ORIGIN);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error();
  const sessionFile = "/session/token";
  let token = fs.existsSync(sessionFile)
    ? fs.readFileSync(sessionFile, "utf8")
    : "";
  let code = token ? "" : fs.readFileSync("/pairing/code", "utf8").trim();
  if (token && !/^[a-f0-9]{48}$/.test(token)) throw Error();
  if (!token && !/^[a-f0-9]{48}$/.test(code)) throw Error();
  for (;;) {
    try {
      const rows = collect(await pods());
      const response = await fetch(
        url.origin + "/api/docker/" + (token ? "snapshot" : "claim"),
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(12000),
          headers: {
            "X-Copilot": "web",
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: JSON.stringify({ code: token ? undefined : code, rows }),
        },
      );
      if ([401, 403].includes(response.status)) {
        await response.body?.cancel();
        console.error(
          "Pairing expired or revoked; remove the collector and pair again.",
        );
        return;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw Error();
      }
      if (!token) {
        const result = await response.json();
        if (!/^[a-f0-9]{48}$/.test(result.token)) throw Error();
        token = result.token;
        fs.writeFileSync(sessionFile, token, { flag: "wx", mode: 0o600 });
        code = "";
        console.log("Connected to Relay in read-only namespace mode.");
      } else await response.body?.cancel();
      await wait(20000);
    } catch {
      console.error(
        "Cluster or Relay unavailable; retrying without stale data.",
      );
      await wait(30000);
    }
  }
}
if (require.main === module)
  main().catch(() => {
    console.error("Connector setup failed.");
    process.exitCode = 1;
  });
module.exports = { collect };
