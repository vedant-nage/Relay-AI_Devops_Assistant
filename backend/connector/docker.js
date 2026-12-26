// Outbound only. No server-provided command, shell, log text or Docker credentials.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { dockerHealth } = require("../src/monitoring/health");
const { encodeMarkers } = require("../src/diagnostics/markers");
const { analyzeWindow } = require("../src/diagnostics/window");
const { setTimeout: wait } = require("node:timers/promises");
async function docker(...args) {
  const { stdout, stderr } = await promisify(execFile)("docker", args, {
    timeout: 8000,
    maxBuffer: 2000000,
  });
  return stdout + "\n" + (args[0] === "logs" ? stderr : "");
}
async function discover(run = docker) {
  const list = await run("ps", "-a", "--no-trunc", "--format", "{{json .}}");
  return list
    .trim()
    .split("\n")
    .filter(Boolean)
    .map(JSON.parse)
    .filter((x) => /^[a-f0-9]{12,64}$/.test(x.ID))
    .slice(0, 100);
}
async function collect(
  run = docker,
  discovered,
  scope = { mode: "all", ids: [] },
) {
  const list = (discovered || (await discover(run))).filter(
    (x) => scope.mode === "all" || scope.ids.includes(x.ID),
  );
  if (!list.length) return [];

  const stats = await run(
    "stats",
    "--no-stream",
    "--no-trunc",
    "--format",
    "{{json .}}",
    ...(scope.mode === "selected" ? list.map((x) => x.ID) : []),
  ).catch(() => "");
  const readings = new Map(
    stats
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const v = JSON.parse(line);
        return [v.ID, v];
      }),
  );
  const rows = [];
  let proofBudget = 400;
  for (const x of list) {
    if (!/^[a-f0-9]{12,64}$/.test(x.ID)) continue;
    const logs = await run("logs", "--timestamps", "--tail", "60", x.ID).catch(
      () => null,
    );
    const unhealthy = x.State !== "running" || /unhealthy/i.test(x.Status);
    const report = analyzeWindow(logs || "", undefined, {
      available: logs !== null,
      unhealthy,
    });
    // Forward fixed labels only, never arbitrary text, identifiers or URLs.
    const signals = encodeMarkers(report.findings.map((f) => f.title));
    const recoveredSignals = encodeMarkers(report.recoveries);
    const proofCount =
      report.alertEvidence.active.length +
      report.alertEvidence.recovered.length;
    const alertEvidence =
      proofCount <= 10 && proofCount <= proofBudget
        ? report.alertEvidence
        : undefined;
    if (alertEvidence) proofBudget -= proofCount;
    const point = {};
    if (x.State === "running") {
      const v = readings.get(x.ID);
      if (v) {
        point.cpu = parseFloat(v.CPUPerc);
        const m = v.MemUsage?.match(/^([\d.]+)([KMGT]?i?B)/i);
        if (m)
          point.memory =
            Number(m[1]) *
            { B: 1 / 1048576, KiB: 1 / 1024, MiB: 1, GiB: 1024, TiB: 1048576 }[
              m[2]
            ];
      }
    }
    rows.push({
      id: x.ID,
      name: x.Names,
      state: x.State,
      issue: /unhealthy/i.test(x.Status),
      health: dockerHealth(x.State, x.Status),
      signals,
      recoveredSignals,
      alertEvidence,
      logsAvailable: logs !== null,
      point,
    });
  }
  return rows;
}
async function main() {
  const origin = new URL(process.argv[2] || "http://127.0.0.1:5000");
  if (
    origin.username ||
    origin.password ||
    !(
      origin.protocol === "https:" ||
      (origin.protocol === "http:" && origin.hostname === "127.0.0.1")
    )
  )
    throw Error();
  const fs = require("node:fs");
  const { createHash } = require("node:crypto");
  const sessionFile = process.env.RELAY_CONNECTOR_SESSION_FILE;
  // Bind a saved token to the selected Relay server and Docker context.
  const binding = createHash("sha256")
    .update(
      JSON.stringify([
        origin.origin,
        (await docker("context", "show")).trim(),
        process.env.DOCKER_CONTEXT || "",
        process.env.DOCKER_HOST || "",
      ]),
    )
    .digest("hex");
  let token, code;
  if (sessionFile && fs.existsSync(sessionFile)) {
    const fd = fs.openSync(
      sessionFile,
      fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
    );
    try {
      const stat = fs.fstatSync(fd);
      if (
        !stat.isFile() ||
        stat.size > 4096 ||
        (process.platform !== "win32" && stat.mode & 0o077)
      )
        throw Error();
      const saved = JSON.parse(fs.readFileSync(fd, "utf8"));
      if (saved.binding !== binding || !/^[a-f0-9]{48}$/.test(saved.token))
        throw Error();
      token = saved.token;
    } finally {
      fs.closeSync(fd);
    }
  }
  if (!token) {
    const input = require("node:readline/promises").createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    code = (await input.question("One-time pairing code: ")).trim();
    input.close();
  }
  let delay = 5000;
  for (;;) {
    let rows, response;
    try {
      const discovered = await discover();
      const catalog = discovered.map((x) => ({ id: x.ID, name: x.Names }));
      const request = (path, body) =>
        fetch(origin.origin + "/api/docker/" + path, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(12000),
          headers: {
            "X-Copilot": "web",
            "Content-Type": "application/json",
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: JSON.stringify(body),
        });
      rows = [];
      if (!token)
        response = await request("claim", { code, protocol: 2, catalog, rows });
      else {
        response = await request("config", { catalog });
        if (response.ok) {
          const scope = await response.json();
          if (
            !["all", "selected"].includes(scope.mode) ||
            !Array.isArray(scope.ids) ||
            typeof scope.generation !== "string"
          )
            throw Error();
          rows = await collect(docker, discovered, scope);
          response = await request("snapshot", {
            rows,
            protocol: 2,
            scopeGeneration: scope.generation,
          });
        }
      }
    } catch {
      console.error(
        "Docker or Relay unavailable; retrying without sending stale data.",
      );
      await wait(delay);
      delay = Math.min(300000, delay * 2);
      continue;
    }
    if (
      response.status === 429 ||
      response.status === 409 ||
      response.status >= 500
    ) {
      const seconds = Number(response.headers.get("retry-after"));
      await response.body?.cancel();
      await wait(Math.min(3600, Math.max(delay / 1000, seconds || 0)) * 1000);
      delay = Math.min(300000, delay * 2);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw Error();
    }
    if (!token) {
      token = (await response.json()).token;
      if (!/^[a-f0-9]{48}$/.test(token)) throw Error();
      code = undefined;
      if (sessionFile) {
        const fd = fs.openSync(sessionFile, "wx", 0o600);
        try {
          fs.writeFileSync(fd, JSON.stringify({ binding, token }));
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
      }
      console.log("Connected read-only. Press Ctrl+C to stop.");
      continue;
    } else await response.body?.cancel();
    delay = 5000;
    // Healthy connections need much less frequent collection than the old 5s loop.
    await wait(
      rows.some((row) => row.issue || row.health === "failed" || row.signals)
        ? 10000
        : 20000,
    );
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      "Connector stopped. Verify Docker and Relay. If the token was revoked or expired, disconnect the old link, remove the saved session file, and pair again.",
    );
    process.exitCode = 1;
  });
module.exports = { collect, discover };
