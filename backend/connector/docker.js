// Outbound only. No server-provided command, shell, log text or Docker credentials.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { diagnose } = require("../src/diagnostics/analyze");
const { setTimeout: wait } = require("node:timers/promises");
const indicators = [
  "SQLSTATE 28P01",
  "HTTP 401",
  "MODULE_NOT_FOUND",
  "ETIMEDOUT",
  "Redis ECONNREFUSED",
  "OOMKilled",
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "FailedScheduling",
  "EADDRINUSE",
  "ECONNREFUSED",
  "ENOTFOUND",
  "cannot connect to the docker daemon",
  "npm ERR! code ERESOLVE",
  "AccessDenied",
];
async function docker(...args) {
  const { stdout, stderr } = await promisify(execFile)("docker", args, {
    timeout: 8000,
    maxBuffer: 2000000,
  });
  return stdout + "\n" + (args[0] === "logs" ? stderr : "");
}
async function collect(run = docker) {
  const list = await run("ps", "-a", "--no-trunc", "--format", "{{json .}}");
  const stats = await run(
    "stats",
    "--no-stream",
    "--no-trunc",
    "--format",
    "{{json .}}",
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
  for (const line of list.trim().split("\n").filter(Boolean).slice(0, 100)) {
    const x = JSON.parse(line);
    if (!/^[a-f0-9]{12,64}$/.test(x.ID)) continue;
    const logs = await run("logs", "--tail", "60", x.ID).catch(() => "");
    const findings = diagnose(logs).findings;
    // Forward fixed labels only, never arbitrary text from the host.
    const missingDb = findings.some((f) =>
      f.title.startsWith("Environment variable DATABASE_URL —"),
    );
    const signals = indicators
      .filter((i) =>
        findings.some(
          (f) =>
            f.title === diagnose(i).rootCause ||
            f.title === diagnose(i).findings[0]?.title,
        ),
      )
      .concat(missingDb ? ["Missing environment variable DATABASE_URL"] : [])
      .join("\n");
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
      signals,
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
  const input = require("node:readline/promises").createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  let code = (await input.question("One-time pairing code: ")).trim();
  input.close();
  let token;
  for (;;) {
    const rows = await collect();
    const response = await fetch(
      origin.origin + "/api/docker/" + (token ? "snapshot" : "claim"),
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(12000),
        headers: {
          "X-Copilot": "web",
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ code, rows }),
      },
    );
    if (!response.ok) throw Error();
    if (!token) {
      token = (await response.json()).token;
      code = undefined;
      console.log("Connected read-only. Press Ctrl+C to stop.");
    }
    await wait(5000);
  }
}
if (require.main === module)
  main().catch(() => {
    console.error(
      "Connector stopped. Check Docker, Relay and the pairing code.",
    );
    process.exitCode = 1;
  });
module.exports = { collect };
