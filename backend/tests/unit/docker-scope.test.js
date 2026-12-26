const { test } = require("node:test");
const assert = require("node:assert/strict");
const { collect } = require("../../connector/docker");
test("selected collector never reads stats or logs for excluded containers", async () => {
  const selected = "a".repeat(64),
    excluded = "b".repeat(64),
    calls = [];
  const inventory = [
    { ID: selected, Names: "api", State: "running", Status: "Up" },
    { ID: excluded, Names: "private", State: "running", Status: "Up" },
  ];
  const run = async (...args) => {
    calls.push(args);
    return "";
  };
  const rows = await collect(run, inventory, {
    mode: "selected",
    ids: [selected],
  });
  assert.deepEqual(
    rows.map((r) => r.id),
    [selected],
  );
  assert.ok(calls.find((args) => args[0] === "stats").includes(selected));
  assert.ok(!calls.flat().includes(excluded));
  calls.length = 0;
  assert.deepEqual(
    await collect(run, inventory, { mode: "selected", ids: [] }),
    [],
  );
  assert.deepEqual(calls, []);
});
