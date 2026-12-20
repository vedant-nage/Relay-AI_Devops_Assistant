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
  assert.equal(report.rootCause, null);
  assert.equal(report.assessment.status, "ambiguous");
  assert.match(report.findings[0].title, /DATABASE_URL.*absent/);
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

test("unstructured secrets never become diagnostic evidence, even without labels", () => {
  const report = diagnose(
    "ECONNREFUSED OOMKilled\nunknown-value-7dbcf8ac\npostgres://alice:unlabeled@database\nAuthorization: hidden",
  );
  assert.match(report.evidence, /OOMKilled/);
  assert.match(report.evidence, /Connection refused/);
  assert.doesNotMatch(
    JSON.stringify(report),
    /unknown-value|unlabeled|hidden|postgres:\/\//,
  );
});

test("a configured value cannot be reported as a variable name", () => {
  const report = diagnose("Missing environment variable: PRIVATE_VALUE_12345", [
    "API_KEY=PRIVATE_VALUE_12345",
  ]);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE_VALUE_12345/);
});

test("secret filter removes exact and encoded credentials from nested output", () => {
  const { createSecretFilter } = require("../../src/security/secrets");
  const filter = createSecretFilter({ GROQ_API_KEY: "synthetic-server-value" });
  filter.addCredentials({ token: "synthetic/connection+value" });
  const result = filter.scrub({
    message: "synthetic-server-value",
    nested: ["synthetic/connection+value", "synthetic%2Fconnection%2Bvalue"],
  });
  assert.doesNotMatch(JSON.stringify(result), /synthetic/);
  assert.equal(result.nested.length, 2);
});
