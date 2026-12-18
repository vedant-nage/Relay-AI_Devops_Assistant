const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  decodeLogs,
  analyzeContainer,
} = require("../../src/providers/docker-logs");
const { diagnose } = require("../../src/diagnostics/analyze");
test("distinguishes empty, absent and configured variables without echoing values", () => {
  const report = diagnose(
    "Missing required environment variable: DATABASE_URL\nPORT is invalid\nAPI_KEY is not set\nDATABASE_URL=private-value",
    ["PORT=private-value", "API_KEY= "],
  );
  assert.match(report.rootCause, /DATABASE_URL.*absent/);
  assert.match(report.findings[1].title, /PORT.*present/);
  assert.match(report.findings[2].title, /API_KEY.*empty/);
  assert.doesNotMatch(JSON.stringify(report), /private-value/);
});
test("explicit Docker state takes precedence over log symptoms", () => {
  assert.equal(
    analyzeContainer({ State: { OOMKilled: true } }, "ECONNREFUSED").rootCause,
    "Memory pressure",
  );
  assert.equal(
    diagnose("CrashLoopBackOff\nEADDRINUSE").rootCause,
    "Port conflict",
  );
  assert.equal(diagnose("CrashLoopBackOff").rootCause, null);
  assert.equal(diagnose("healthy").rootCause, null);
});
test("reads multiplexed logs, raw TTY and rejects incomplete frames", () => {
  const frame = Buffer.from([1, 0, 0, 0, 0, 0, 0, 2, 65, 10]);
  assert.equal(decodeLogs(Buffer.concat([frame, frame]), false), "A\nA\n");
  assert.equal(decodeLogs(Buffer.from("plain"), true), "plain");
  assert.throws(() => decodeLogs(frame.subarray(0, 9), false));
});
