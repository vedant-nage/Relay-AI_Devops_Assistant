const { test } = require("node:test");
const assert = require("node:assert/strict");
const { diagnose } = require("../../src/diagnostics/analyze");
const { analyzeWindow } = require("../../src/diagnostics/window");
const { analyzeContainer } = require("../../src/providers/docker-logs");
const { investigate } = require("../../src/agents/investigate");
const event = (code, status = 500) =>
  JSON.stringify({
    err: { code },
    res: { statusCode: status },
    req: { method: "GET", url: "/private-route?token=hidden" },
    arbitrary: "private-value",
  });

test("structured error evidence outranks repeated weaker patterns without exposing logs", () => {
  const r = diagnose(
    ["OOMKilled", "OOMKilled", "OOMKilled", event("42P01")].join("\n"),
  );
  assert.equal(r.rootCause, "Database schema missing");
  assert.equal(r.assessment.status, "hypothesis");
  assert.deepEqual(
    r.findings.find((f) => f.title === "Memory pressure").observations,
    [{ source: "log-pattern", count: 3 }],
  );
  assert.deepEqual(
    r.findings.find((f) => f.title === "Database schema missing").observations,
    [{ source: "error-code", count: 1 }],
  );
  assert.doesNotMatch(JSON.stringify(r), /private-route|hidden|private-value/);
});
test("equally supported independent hypotheses remain ambiguous regardless of frequency or log order", () => {
  for (const text of [
    "OOMKilled\nECONNREFUSED\nOOMKilled",
    "ECONNREFUSED\nOOMKilled",
  ]) {
    const r = diagnose(text);
    assert.equal(r.rootCause, null);
    assert.equal(r.assessment.status, "ambiguous");
    assert.equal(r.assessment.candidates.length, 2);
  }
  const redis = diagnose("Redis ECONNREFUSED");
  assert.equal(redis.rootCause, "Redis connection refused");
  assert.equal(redis.findings.length, 1);
});
test("direct provider OOM observation is preserved even with unavailable logs", () => {
  const r = analyzeContainer({ State: { OOMKilled: true } }, null);
  assert.equal(r.rootCause, "Memory pressure");
  assert.equal(r.assessment.logsAvailable, false);
  assert.deepEqual(r.findings[0].observations, [
    { source: "provider-state", count: 1 },
  ]);
  assert.match(r.evidence, /Logs unavailable/);
});
test("rolling window keeps structured provenance, counts current observations, drops resolved observations", () => {
  const fault = event("42P01"),
    ok = JSON.stringify({
      req: { method: "GET", url: "/private-route?token=hidden" },
      res: { statusCode: 200 },
    });
  let r = analyzeWindow([fault, fault, "OOMKilled"].join("\n"));
  assert.equal(r.rootCause, "Database schema missing");
  assert.deepEqual(
    r.findings.find((f) => f.title === "Database schema missing").observations,
    [{ source: "error-code", count: 2 }],
  );
  r = analyzeWindow([fault, ok, "OOMKilled"].join("\n"));
  assert.equal(r.rootCause, "Memory pressure");
  assert.ok(
    !r.assessment.candidates.some((f) => f.title === "Database schema missing"),
  );
  assert.deepEqual(r.recoveries, ["Database schema missing"]);
});
test("request status and unquantified connector markers do not imply confirmed root cause", () => {
  const r = diagnose("HTTP 409\nHTTP 401");
  assert.equal(r.assessment.status, "request-only");
  assert.deepEqual(r.assessment.candidates, []);
  const marker = diagnose("OOMKilled", undefined, {
    source: "connector-marker",
  });
  assert.equal(marker.assessment.candidates[0].strength, "pattern-only");
  assert.match(marker.evidence, /Connector-reported signal/);
  assert.doesNotMatch(marker.evidence, /Connector-reported signal \(1\)/);
});
test("assistant explains competing hypotheses without implying execution", async () => {
  const result = await investigate({
    message: "inspect api",
    link: { name: "fixture", kind: "Docker" },
    agent: {
      inventory: async () => [{ id: "1", name: "api", issue: true }],
      inspect: async () => ({
        ...diagnose("OOMKilled\nECONNREFUSED"),
        signal: "unhealthy",
        steps: [],
      }),
    },
  });
  assert.match(result.text, /Multiple possible causes/);
  assert.doesNotMatch(result.text, /Leading hypothesis|executed/);
  assert.match(result.evidence, /equally supported/);
});

test("current metric context corroborates or qualifies memory evidence without proving causation", () => {
  const info = { State: { OOMKilled: true } };
  const near = analyzeContainer(info, "", {
    memory_stats: { usage: 95, limit: 100 },
  });
  assert.match(near.assessment.metricContext, /near the reported limit/);
  const low = analyzeContainer(info, "", {
    memory_stats: { usage: 10, limit: 100 },
  });
  assert.match(low.assessment.metricContext, /does not rule out/);
  assert.equal(low.rootCause, "Memory pressure");
  assert.equal(diagnose("PORT is missing", ["PORT=1234"]).rootCause, null);
});
