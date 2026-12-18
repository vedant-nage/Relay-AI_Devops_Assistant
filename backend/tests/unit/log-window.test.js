const { test } = require("node:test");
const assert = require("node:assert/strict");
const { diagnose } = require("../../src/diagnostics/analyze");
const { analyzeWindow } = require("../../src/diagnostics/window");
const { collect } = require("../../connector/docker");
const log = (
  statusCode,
  { url = "/health", method = "GET", code, extra = {}, ...rest } = {},
) =>
  JSON.stringify({
    level: code ? 50 : 30,
    req: { method, url, headers: { authorization: "sensitive-value" } },
    res: { statusCode },
    ...(code ? { err: { code } } : {}),
    ...extra,
    ...rest,
  });
const lines = (...records) => records.join("\n");
test("structured PostgreSQL SQLSTATE and Pino HTTP errors are classified without payload disclosure", () => {
  const r = diagnose(
    lines(
      log(500, { code: "42P01", url: "/private-path?token=secret-123" }),
      log(401),
      log(409),
    ),
  );
  assert.equal(r.rootCause, "Database schema missing");
  assert.deepEqual(
    r.findings.map((f) => [f.title, f.category]),
    [
      ["Database schema missing", "infrastructure"],
      ["Application conflict (HTTP 409)", "request"],
      ["API authentication failed", "request"],
    ],
  );
  assert.doesNotMatch(
    JSON.stringify(r),
    /private-path|secret-123|sensitive-value/,
  );
  assert.equal(
    diagnose(log(500, { code: "28P01" })).rootCause,
    "Database authentication failed",
  );
});
test("arbitrary body, header and URL content cannot forge a diagnostic signal", () => {
  const r = diagnose(
    log(200, {
      url: "/ECONNREFUSED",
      extra: { body: "OOMKilled", secret: "AccessDenied" },
    }),
  );
  assert.equal(r.rootCause, null);
  assert.equal(diagnose('{"secret":"OOMKilled"').rootCause, null);
});
test("same successful read clears a recognized failure inside the rolling window", () => {
  const r = analyzeWindow(lines(log(500, { code: "ECONNREFUSED" }), log(200)));
  assert.equal(r.status, "recovered");
  assert.deepEqual(r.recoveries, ["Connection refused"]);
  assert.deepEqual(r.findings, []);
});
test("unrelated successes, silence, unhealthy state and write successes do not verify recovery", () => {
  const fault = log(500, { code: "42P01", url: "/products" });
  for (const text of [
    fault,
    lines(fault, log(200)),
    lines(fault, log(201, { method: "POST", url: "/products" })),
  ])
    assert.equal(analyzeWindow(text).status, "active");
  assert.equal(
    analyzeWindow(lines(fault, log(200, { url: "/products" })), undefined, {
      unhealthy: true,
    }).status,
    "active",
  );
  assert.equal(
    analyzeWindow("", undefined, { available: false }).status,
    "unknown",
  );
  assert.equal(analyzeWindow("").status, "no-signal");
  assert.equal(
    analyzeWindow(lines(fault, log("200", { url: "/products" }))).status,
    "active",
  );
});
test("a later failure reopens the signal and Docker timestamps restore chronology", () => {
  const fault = log(500, { code: "ECONNREFUSED" });
  assert.equal(analyzeWindow(lines(fault, log(200), fault)).status, "active");
  const r = analyzeWindow(
    lines(
      "2026-01-01T00:00:02.000000000Z " + log(200),
      "2026-01-01T00:00:01.000000000Z " + fault,
    ),
  );
  assert.equal(r.status, "recovered");
});
test("401 and 409 are request observations, not infrastructure outages or stock diagnosis", () => {
  const r = analyzeWindow(lines(log(401), log(409)));
  assert.equal(r.status, "observed");
  assert.ok(r.findings.every((f) => f.category === "request"));
  assert.doesNotMatch(
    JSON.stringify(r),
    /stock exhausted|inventory exhausted/i,
  );
});
test("connector emits fixed recovery markers and never forwards arbitrary route or secrets", async () => {
  const cmd = async (op) =>
    ({
      ps: JSON.stringify({
        ID: "a".repeat(64),
        Names: "order-service",
        State: "running",
        Status: "Up",
      }),
      stats: "",
      logs: lines(
        log(500, { code: "42P01", url: "/products?token=secret-123" }),
        log(200, { url: "/products" }),
      ),
    })[op];
  const [row] = await collect(cmd);
  assert.equal(row.signals, "");
  assert.equal(row.recoveredSignals, "SQLSTATE 42P01");
  assert.equal(row.logsAvailable, true);
  assert.doesNotMatch(
    JSON.stringify(row),
    /secret-123|sensitive-value|\/products/,
  );
  const [unavailable] = await collect(async (op) => {
    if (op === "logs") throw Error("private");
    return cmd(op);
  });
  assert.equal(unavailable.logsAvailable, false);
  assert.equal(unavailable.recoveredSignals, "");
});
