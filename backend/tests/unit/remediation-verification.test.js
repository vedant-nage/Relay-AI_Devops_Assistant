const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  verifyRemediation,
} = require("../../src/monitoring/remediation-verification");
const { analyzeWindow } = require("../../src/diagnostics/window");
const target = {
  id: "a",
  name: "api",
  type: "Container",
  state: "running",
  health: "healthy",
};
const check = (rows, report, extra = {}) =>
  verifyRemediation({
    agent: {
      inventory: async () => [rows.shift()],
      logAnalysis: async () => report,
    },
    target,
    startedAt: Date.now() - 1000,
    recheck: async () => {},
    pause: async () => {},
    ...extra,
  });
test("running without affirmative health or a transient ready state never verifies readiness", async () => {
  for (const rows of [
    [target, { ...target, health: "unknown" }],
    [{ ...target, health: "unknown" }, target],
    [target, { ...target, id: "b" }],
  ]) {
    assert.equal((await check(rows, {})).status, "unconfirmed");
  }
});
test("stable readiness is not application recovery without current matching positive evidence", async () => {
  assert.equal(
    (await check([target, target], { status: "no-signal" })).status,
    "resource-ready",
  );
  assert.equal(
    (await check([target, target], { status: "recovered", recoveryAt: 1 }))
      .status,
    "resource-ready",
  );
  assert.equal(
    (await check([target, target], { status: "active" })).status,
    "unconfirmed",
  );
  assert.equal(
    (
      await check([target, target], {
        status: "recovered",
        recoveryAt: Date.now(),
      })
    ).status,
    "recovery-observed",
  );
});
test("verification stops when authorization or connector revision changes", async () => {
  let n = 0;
  await assert.rejects(
    check(
      [target, target],
      {},
      {
        recheck: async () => {
          if (++n === 3) throw Error("revoked");
        },
      },
    ),
    /revoked/,
  );
});
test("only timestamped matching successful reads record recovery time", () => {
  const fault = JSON.stringify({
    err: { code: "42P01" },
    req: { method: "GET", url: "/api" },
    res: { statusCode: 500 },
  });
  const success = JSON.stringify({
    req: { method: "GET", url: "/api" },
    res: { statusCode: 200 },
  });
  const result = analyzeWindow(
    "2026-12-20T00:00:00Z " + fault + "\n2026-12-20T00:00:01Z " + success,
  );
  assert.equal(result.recoveryAt, Date.parse("2026-12-20T00:00:01Z"));
  assert.equal(analyzeWindow(fault + "\n" + success).recoveryAt, 0);
});

test("deployment scaling does not verify stale controller generation", async () => {
  const deployment = {
    ...target,
    type: "Deployment",
    desired: 3,
    ready: 3,
    generationCurrent: false,
  };
  const result = await check(
    [deployment, deployment],
    {},
    { target: deployment, replicas: 3 },
  );
  assert.equal(result.status, "unconfirmed");
});
