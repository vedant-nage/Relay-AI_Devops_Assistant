const { test } = require("node:test");
const assert = require("node:assert/strict");
const { prepareIncident } = require("../../src/agents/incident");
const { diagnose } = require("../../src/diagnostics/analyze");
const { createAI, createBudget } = require("../../src/services/model");

test("incident report uses bounded anonymous fixed evidence and tolerates failed inspections", async () => {
  const inspected = [];
  const report = await prepareIncident({
    async inventory() {
      return Array.from({ length: 5 }, (_, i) => ({
        id: "private-id-" + i,
        name: "private-name-" + i,
        issue: i < 4,
      }));
    },
    async inspect(row) {
      inspected.push(row.id);
      if (row.id.endsWith("1")) throw Error("private-provider-message");
      return {
        ...diagnose(
          "ECONNREFUSED\nHTTP 401\nMissing environment variable PRIVATE_TOKEN_NAME",
        ),
        status: "active",
        evidence: "raw secret-value",
      };
    },
  });
  assert.equal(inspected.length, 3);
  assert.match(report.evidence, /4 flagged/);
  assert.match(report.evidence, /Connection refused \(infrastructure\)/);
  assert.match(report.evidence, /API authentication failed \(request\)/);
  assert.match(report.evidence, /Inspection unavailable/);
  assert.match(report.evidence, /Other flagged resources were not inspected/);
  assert.doesNotMatch(
    report.evidence,
    /private-|secret-value|PRIVATE_TOKEN_NAME/,
  );
  assert.match(report.text, /private-name-0/);
});
test("no flagged resources is not a verified healthy environment", async () => {
  const report = await prepareIncident({
    async inventory() {
      return [{ name: "quiet", issue: false }];
    },
    async inspect() {
      throw Error("must not inspect");
    },
  });
  assert.match(report.text, /does not prove complete health/);
  assert.match(report.evidence, /Inspected 0/);
});
test("shared model budget counts external attempts across workspaces, but not cache hits", async () => {
  const env = {
    AI_PROVIDER: "groq",
    GROQ_API_KEY: "fake-key",
    GROQ_MODEL: "fixture",
    AI_CALL_LIMIT: "10",
    AI_TOTAL_CALL_LIMIT: "1",
  };
  const budget = createBudget(env);
  let requests = 0;
  const request = async (url, opt) => {
    requests++;
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(opt.headers.Authorization, "Bearer fake-key");
    return {
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "Inspect evidence" } }],
        usage: { prompt_tokens: 6, completion_tokens: 3 },
      }),
    };
  };
  const a = createAI(env, request, budget),
    b = createAI(env, request, budget);
  assert.equal(await a.explain("first"), "Inspect evidence");
  assert.equal(await a.explain("first"), "Inspect evidence");
  await assert.rejects(b.explain("second"), /budget/);
  assert.equal(requests, 1);
  assert.equal(a.stats.calls, 1);
  assert.equal(a.stats.hits, 1);
  assert.equal(b.stats.calls, 0);
  assert.equal(a.stats.inputTokens, 6);
});
test("failed provider attempt consumes budget and model never retries automatically", async () => {
  let calls = 0;
  const env = {
    AI_PROVIDER: "ollama",
    OLLAMA_MODEL: "fixture",
    AI_TOTAL_CALL_LIMIT: "1",
  };
  const model = createAI(env, async () => {
    calls++;
    throw Error("unavailable");
  });
  await assert.rejects(model.explain("testing"), /unavailable/);
  await assert.rejects(model.explain("testing"), /budget/);
  assert.equal(calls, 1);
});
