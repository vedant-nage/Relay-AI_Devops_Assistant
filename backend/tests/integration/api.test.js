const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../../src/app");
const { createAI } = require("../../src/services/model");
const { connect } = require("../../src/providers");
const { database } = require("../../src/storage/store");
const { diagnose } = require("../../src/diagnostics/analyze");
async function fixture(t, modelFetch, envOverrides = {}, integrations = {}) {
  let state = "restarting",
    writes = 0,
    inventoryHook;
  const adapter = () => ({
    async inventory() {
      const hook = inventoryHook;
      inventoryHook = undefined;
      if (hook) await hook();
      return [
        {
          id: "a1",
          type: "Container",
          name: "api",
          state,
          issue: state !== "running",
          health: state === "running" ? "healthy" : "failed",
          detail: "test",
        },
      ];
    },
    async logAnalysis() {
      return {
        ...diagnose("DATABASE_URL is missing", []),
        evidence: "private-value",
      };
    },
    async inspect() {
      return {
        steps: ["check"],
        evidence: "OOMKilled",
        findings: [],
        signal: "restart",
      };
    },
    async change() {
      writes++;
      state = "running";
    },
  });
  const app = await createApp(
    {
      MEMORY: "true",
      ...(modelFetch ? { AI_PROVIDER: "ollama", OLLAMA_MODEL: "fixture" } : {}),
      ...envOverrides,
    },
    adapter,
    modelFetch,
    undefined,
    integrations,
  );
  const srv = app.listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  t.after(() => {
    srv.close();
    app.locals.close();
  });
  function client() {
    let cookie = "";
    return async (path, body, code = 200, method, custom = {}) => {
      const r = await fetch(
        "http://127.0.0.1:" + srv.address().port + "/api/" + path,
        {
          headers: {
            cookie,
            "Content-Type": "application/json",
            "X-Copilot": "web",
            ...custom,
          },
          method: method || (body ? "POST" : "GET"),
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const out = await r.json();
      assert.equal(r.status, code, JSON.stringify(out));
      return out;
    };
  }
  const a = client(),
    b = client();
  const account = { email: "one@example.org", password: "applepear999" };
  await a("auth/register", account);
  await b("auth/register", { ...account, email: "two@example.org" });
  const entry = {
    kind: "Docker",
    name: "work",
    credentials: { token: "fixture-private" },
    writable: true,
  };
  const { id } = await a("links", entry);
  return {
    a,
    b,
    id,
    account,
    entry,
    client,
    writes: () => writes,
    onInventory: (hook) => {
      inventoryHook = hook;
    },
  };
}
test("session, isolation and logout", async (t) => {
  const { a, b, id, client, account } = await fixture(t);
  await client()("state", null, 401);
  await a("state", null, 403, "GET", { Origin: "https://example.com" });
  await b("links/" + id, null, 404);
  await b("links/" + id, null, 404, "DELETE");
  await b("chat", { id, message: "show running" }, 404);
  assert.doesNotMatch(
    JSON.stringify(await a("state")),
    /fixture-private|secret/,
  );
  await a("logout", {});
  await a("state", null, 401);
  await a("auth/login", account);
  assert.equal((await a("state")).links[0]._id, id);
});
test("inspection, contextual restart, owner approval, one-time use and verification", async (t) => {
  const { a, b, id, writes } = await fixture(t);
  await a("chat", { id, message: "Why is api restarting?" });
  const { proposal } = await a("chat", { id, message: "restart it" });
  assert.equal(writes(), 0);
  await b("actions/" + proposal, { decision: "approve" }, 409);
  const r = await a("actions/" + proposal, { decision: "approve" });
  assert.match(r.text, /Verified/);
  await a("actions/" + proposal, { decision: "approve" }, 409);
  assert.equal(writes(), 1);
  assert.equal((await b("state")).chat.length, 0);
});
test("reject and credential replacement invalidate proposals", async (t) => {
  const { a, id, entry, writes } = await fixture(t);
  const propose = () => a("chat", { id, message: "Restart api" });
  const p = await propose();
  await a("actions/" + p.proposal, { decision: "reject" });
  await a("actions/" + p.proposal, { decision: "approve" }, 409);
  const x = await propose();
  await a("links", { ...entry, id, writable: false });
  await a("actions/" + x.proposal, { decision: "approve" }, 409);
  assert.equal((await propose()).proposal, undefined);
  assert.equal(writes(), 0);
});
test("expired decision is refused", async (t) => {
  const { a, id, writes } = await fixture(t);
  const p = await a("chat", { id, message: "restart api" });
  const now = Date.now;
  try {
    Date.now = () => now() + 301000;
    await a("actions/" + p.proposal, { decision: "approve" }, 409);
  } finally {
    Date.now = now;
  }
  assert.equal(writes(), 0);
});
test("demo has no live access and scales only after review", async (t) => {
  const { client, writes } = await fixture(t);
  const demo = client();
  await demo("auth/demo", {});
  await demo("links", {}, 403);
  const id = (await demo("state")).links.find(
    (x) => x.kind === "Kubernetes",
  )._id;
  const req = await demo("chat", { id, message: "Scale orders to 4" });
  await demo("actions/" + req.proposal, { decision: "approve" });
  assert.equal(
    (await demo("links/" + id)).rows.find((x) => x.name === "orders").ready,
    4,
  );
  assert.equal(writes(), 0);
});
test("encrypted credential is bound to its connection", async () => {
  const db = await database({ MEMORY: "true" }),
    secret = db.seal({ value: "sample" }, "A");
  assert.equal(db.open(secret, "A").value, "sample");
  assert.throws(() => db.open(secret, "B"));
  db.close();
});
test("unapproved endpoints and missing credentials fail before connection", () => {
  assert.throws(() =>
    connect("Docker", { endpoint: "https://example.org" }, {}),
  );
  assert.throws(() =>
    connect(
      "Kubernetes",
      { endpoint: "https://example.org" },
      { KUBE_ORIGINS: "https://example.org" },
    ),
  );
  assert.throws(() => connect("AWS", {}, {}));
});
test("model classification caches repeated requests and rejects unknown operations", async () => {
  const ai = createAI(
    { AI_PROVIDER: "ollama", OLLAMA_MODEL: "fixture", AI_CALL_LIMIT: "1" },
    async () => ({
      ok: true,
      json: async () => ({
        message: { content: "restart" },
        eval_count: 3,
        prompt_eval_count: 5,
      }),
    }),
  );
  assert.equal(await ai.route("Docker", "question"), "unknown");
  await ai.route("Docker", "question");
  assert.equal(ai.stats.hits, 1);
  assert.equal(ai.stats.inputTokens, 5);
  await assert.rejects(ai.explain("new"), /budget/);
});
test("local diagnosis trims evidence and masks common secrets", () => {
  const report = diagnose("OOMKilled\nAuthorization: sample\nCrashLoopBackOff");
  assert.equal(report.findings.length, 2);
  assert.doesNotMatch(report.evidence, /sample/);
});
test("AI receives only reviewed evidence from this conversation", async (t) => {
  const requests = [];
  const { a, id, writes } = await fixture(t, async (url, opt) => {
    requests.push(JSON.parse(opt.body).messages[1].content);
    return {
      ok: true,
      json: async () => ({ message: { content: "Review memory limits." } }),
    };
  });
  const first = await a("chat", {
    id,
    message: "inspect api",
    thread: "initial",
  });
  assert.equal(requests.length, 0);
  await a(
    "chat",
    {
      id,
      message: "Why?",
      assist: "answer",
      contextId: first._id,
      thread: "other",
    },
    409,
  );
  const result = await a("chat", {
    id,
    message: "Why?",
    assist: "answer",
    contextId: first._id,
    thread: "initial",
  });
  assert.equal(result.model, "ollama");
  assert.match(requests[0], /OOMKilled/);
  await a("chat", { id, message: "Why?", assist: "answer", thread: "other" });
  assert.doesNotMatch(requests[1], /OOMKilled/);
  const next = await a("chat", { id, message: "restart it", thread: "other" });
  assert.equal(next.proposal, undefined);
  assert.equal(writes(), 0);
});
test("execution records visible only to the signed-in owner", async (t) => {
  const { a, b, id } = await fixture(t);
  const v = await a("chat", { id, message: "inspect api", runId: "trace123" });
  assert.ok(
    v.trace.some(
      (x) =>
        x.operation === "Inspect api" &&
        x.status === "Completed" &&
        x.duration >= 0,
    ),
  );
  assert.deepEqual((await a("runs/trace123")).trace, v.trace);
  assert.deepEqual((await b("runs/trace123")).trace, []);
  await b("metrics/" + id + "?minutes=15&resource=a1", null, 404);
  await b("resources/" + id + "/Images", null, 404);
});
test("monitor and inventory fixture APIs distinguish unavailable metrics", async (t) => {
  const { client } = await fixture(t);
  const d = client();
  await d("auth/demo", {});
  const { links } = await d("state");
  const k = links.find((l) => l.kind === "Kubernetes");
  const { points } = await d(
    "metrics/" + k._id + "?resource=worker-b68&minutes=15",
  );
  assert.equal(points.length, 16);
  assert.equal(points[0].network, null);
  assert.equal((await d("resources/" + k._id + "/Nodes")).items.length, 2);
  await d("metrics/" + k._id + "?resource=worker-b68&minutes=0", null, 400);
});
test("telemetry conversions and missing or reset counters", () => {
  const {
    dockerPoint,
    kubePoint,
    rates,
  } = require("../../src/monitoring/metrics");
  const pod = kubePoint({
    containers: [
      { usage: { cpu: "250m", memory: "1Gi" } },
      { usage: { cpu: "50000000n", memory: "256Mi" } },
    ],
  });
  assert.equal(pod.cpu, 30);
  assert.equal(pod.memory, 1280);
  const docker = dockerPoint({
    cpu_stats: {
      online_cpus: 2,
      cpu_usage: { total_usage: 25 },
      system_cpu_usage: 200,
    },
    precpu_stats: { cpu_usage: { total_usage: 5 }, system_cpu_usage: 100 },
  });
  assert.equal(docker.cpu, 40);
  assert.equal(docker.memory, null);
  const rows = rates([
    { at: 0, bytes: 0 },
    { at: 1000, bytes: 2048 },
    { at: 2000, bytes: 100 },
    { at: 500000, bytes: 10000 },
  ]);
  assert.deepEqual(
    rows.map((x) => x.network),
    [null, 2, null, null],
  );
});
test("live analysis restricts inventory and strips raw evidence", async (t) => {
  const { a, b, id } = await fixture(t);
  const route = "log-analysis/" + id + "/";
  await b(route + "a1", null, 404);
  await a(route + "other", null, 404);
  const result = await a(route + "a1");
  assert.match(result.rootCause, /DATABASE_URL.*absent/);
  assert.doesNotMatch(JSON.stringify(result), /private-value/);
});

test("known connection credential is removed from chat history and AI requests", async (t) => {
  const requests = [];
  const { a, id, entry } = await fixture(t, async (_url, options) => {
    requests.push(JSON.parse(options.body).messages[1].content);
    return {
      ok: true,
      json: async () => ({ message: { content: "fixture-private" } }),
    };
  });
  await a("links", {
    ...entry,
    name: "another",
    credentials: { token: "separate-value-482" },
  });
  const result = await a("chat", {
    id,
    assist: "answer",
    message: "Explain fixture-private and separate-value-482",
  });
  assert.doesNotMatch(
    JSON.stringify(result),
    /fixture-private|separate-value-482/,
  );
  assert.doesNotMatch(requests[0], /fixture-private|separate-value-482/);
  assert.doesNotMatch(
    JSON.stringify(await a("state")),
    /fixture-private|separate-value-482/,
  );
});

test("pairing is single-use, isolated, read-only and revocable", async (t) => {
  const { a, b, client } = await fixture(t);
  const cli = client();
  await cli("docker/pair", { name: "host" }, 401);
  const { code } = await a("docker/pair", { name: "host" });
  const rows = [
    {
      id: "aaaaaaaaaaaa",
      name: "worker",
      state: "running",
      signals: "OOMKilled",
      password: "never-export",
    },
  ];
  const { token } = await cli("docker/claim", { code, rows });
  await cli("docker/claim", { code, rows }, 403);
  const link = (await a("state")).links.find((l) => l.name === "host");
  assert.equal(link.writable, false);
  const route = "links/" + link._id;
  await b(route, null, 404);
  assert.doesNotMatch(JSON.stringify(await a(route)), /never-export/);
  assert.equal(
    (await a("log-analysis/" + link._id + "/aaaaaaaaaaaa")).rootCause,
    "Memory pressure",
  );
  const auth = { authorization: "Bearer " + token };
  const analysisRoute = "log-analysis/" + link._id + "/aaaaaaaaaaaa";
  await cli(
    "docker/snapshot",
    {
      rows: [
        {
          ...rows[0],
          signals:
            "HTTP 401\nHTTP 409\nMissing environment variable PRIVATE_VALUE_12345",
          logsAvailable: true,
        },
      ],
    },
    200,
    "POST",
    auth,
  );
  let observed = await a(analysisRoute);
  assert.equal(observed.status, "observed");
  assert.ok(observed.findings.every((f) => f.category === "request"));
  assert.doesNotMatch(JSON.stringify(observed), /PRIVATE_VALUE_12345/);
  assert.equal((await a(route)).rows[0].issue, false);
  await cli(
    "docker/snapshot",
    { rows: [{ ...rows[0], signals: "SQLSTATE 42P01", logsAvailable: true }] },
    200,
    "POST",
    auth,
  );
  assert.equal((await a(route)).rows[0].issue, true);
  await cli(
    "docker/snapshot",
    {
      rows: [
        {
          ...rows[0],
          signals: "",
          recoveredSignals: "SQLSTATE 42P01\nprivate-value",
          logsAvailable: true,
        },
      ],
    },
    200,
    "POST",
    auth,
  );
  observed = await a(analysisRoute);
  assert.equal(observed.status, "recovered");
  assert.deepEqual(observed.recoveries, ["Database schema missing"]);
  assert.doesNotMatch(JSON.stringify(observed), /private-value/);
  await cli(
    "docker/snapshot",
    {
      rows: [
        {
          ...rows[0],
          signals: "",
          recoveredSignals: "SQLSTATE 42P01",
          logsAvailable: false,
        },
      ],
    },
    200,
    "POST",
    auth,
  );
  observed = await a(analysisRoute);
  assert.equal(observed.status, "unknown");
  assert.deepEqual(observed.recoveries, []);
  await cli("docker/snapshot", { rows: [] }, 403);
  await cli("docker/snapshot", { rows: [] }, 200, "POST", auth);
  assert.equal((await a(route)).rows.length, 0);
  await a(route, null, 200, "DELETE");
  await cli("docker/snapshot", { rows }, 403, "POST", auth);
});

test("incident summary is prepared locally, reviewed before AI, isolated, and cannot execute writes", async (t) => {
  const requests = [];
  const { a, b, id, writes } = await fixture(t, async (_url, opt) => {
    requests.push(JSON.parse(opt.body).messages[1].content);
    return {
      ok: true,
      json: async () => ({
        message: { content: "Possible memory pressure. Inspect limits." },
      }),
    };
  });
  const report = await a("chat", { id, message: "Prepare incident report" });
  assert.equal(requests.length, 0);
  assert.match(report.evidence, /Memory pressure/);
  assert.doesNotMatch(report.evidence, /fixture-private|\bapi\b/);
  await b(
    "chat",
    { id, message: "Explain", assist: "answer", contextId: report._id },
    404,
  );
  await a(
    "chat",
    {
      id,
      thread: "different",
      message: "Explain",
      assist: "answer",
      contextId: report._id,
    },
    409,
  );
  const answer = await a("chat", {
    id,
    message: "Explain",
    assist: "answer",
    contextId: report._id,
  });
  assert.equal(answer.model, "ollama");
  assert.equal(requests.length, 1);
  assert.match(requests[0], /Memory pressure/);
  assert.doesNotMatch(requests[0], /fixture-private|private-value/);
  assert.equal(writes(), 0);
});
test("misconfigured model leaves local monitoring available without network calls", async (t) => {
  let calls = 0;
  const { a, id } = await fixture(
    t,
    async () => {
      calls++;
      throw Error("unexpected");
    },
    { AI_PROVIDER: "groq", GROQ_MODEL: "fixture", GROQ_API_KEY: "" },
  );
  const state = await a("state");
  assert.equal(state.usage.provider, "off");
  assert.equal(state.usage.configurationError, true);
  await a("chat", { id, message: "Prepare incident report" });
  await a("chat", { id, message: "Explain", assist: "answer" }, 400);
  assert.equal(calls, 0);
});
test("exhausted shared budget leaves deterministic checks available across accounts", async (t) => {
  let calls = 0;
  const { a, b, id, entry } = await fixture(
    t,
    async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({ message: { content: "Advice" } }),
      };
    },
    { AI_TOTAL_CALL_LIMIT: "1" },
  );
  const second = await b("links", entry);
  await a("chat", { id, message: "Explain", assist: "answer" });
  await b("chat", { id: second.id, message: "Explain", assist: "answer" }, 429);
  await b("chat", { id: second.id, message: "Prepare incident report" });
  assert.equal(calls, 1);
});

test("all resource and evidence routes reject cross-tenant identifiers and owner injection", async (t) => {
  const { a, b, id, entry, writes, client } = await fixture(t);
  const ownState = await a("state");
  const owner = ownState.history[0].owner;
  const other = await b("links", { ...entry, owner, name: "other" });
  const evidence = await a("chat", { id, message: "Why is api restarting?" });
  const { proposal } = await a("chat", { id, message: "restart api" });
  await b("links", { ...entry, id, owner }, 404);
  await b("resources/" + id + "/Images", null, 404);
  await b("metrics/" + id + "?minutes=15&resource=a1", null, 404);
  await b("log-analysis/" + id + "/a1", null, 404);
  await b("explain/" + evidence._id, {}, 404);
  await b("actions/" + proposal, { decision: "reject", owner }, 409);
  await b("actions/" + proposal, { decision: "approve", owner }, 409);
  const state = await b("state");
  assert.deepEqual(
    state.links.map((l) => l._id),
    [other.id],
  );
  assert.equal(state.chat.length, 0);
  assert.equal(state.actions.length, 0);
  assert.equal(
    state.history.some((e) => e.owner === owner),
    false,
  );
  assert.equal(writes(), 0);
  const demo = client();
  await demo("auth/demo", {});
  await demo("links/" + id, null, 404);
  await demo("actions/" + proposal, { decision: "approve" }, 409);
  await a("actions/" + proposal, { decision: "approve" });
  assert.equal(writes(), 1);
});

test("password changes revoke proposals, pending pairing codes and connector tokens", async (t) => {
  const { a, b, client, account, id, writes } = await fixture(t);
  const cli = client();
  const rows = [{ id: "aaaaaaaaaaaa", name: "worker", state: "running" }];
  const { proposal } = await a("chat", { id, message: "restart api" });
  const { code: pending } = await a("docker/pair", { name: "pending" });
  const { code } = await a("docker/pair", { name: "active" });
  const { token } = await cli("docker/claim", { code, rows });
  const link = (await a("state")).links.find((l) => l.name === "active");
  const { code: otherCode } = await b("docker/pair", { name: "other" });
  const { token: otherToken } = await cli("docker/claim", {
    code: otherCode,
    rows,
  });
  const password = "newapplepear999";
  await a("auth/change-password", {
    currentPassword: account.password,
    password,
    confirmPassword: password,
  });
  await a("auth/login", { ...account, password });
  await a("actions/" + proposal, { decision: "approve" }, 409);
  assert.equal(writes(), 0);
  assert.equal((await a("state")).actions.length, 0);
  await cli("docker/claim", { code: pending, rows }, 403);
  await cli("docker/snapshot", { rows }, 403, "POST", {
    authorization: "Bearer " + token,
  });
  await a("links/" + link._id, null, 503);
  await cli("docker/snapshot", { rows }, 200, "POST", {
    authorization: "Bearer " + otherToken,
  });
});

test("logout revokes unclaimed pairing codes without interrupting an established read-only connector", async (t) => {
  const { a, client, account } = await fixture(t);
  const cli = client();
  const { code: pending } = await a("docker/pair", { name: "pending" });
  const { code } = await a("docker/pair", { name: "active" });
  const { token } = await cli("docker/claim", { code, rows: [] });
  await a("logout", {});
  await cli("docker/claim", { code: pending, rows: [] }, 403);
  await cli("docker/snapshot", { rows: [] }, 200, "POST", {
    authorization: "Bearer " + token,
  });
  await a("auth/login", account);
  assert.ok((await a("state")).links.some((l) => l.name === "active"));
});

test("revoking a connection while approval checks inventory prevents dispatch", async (t) => {
  const { a, id, entry, writes, client, account, onInventory } =
    await fixture(t);
  const otherSession = client();
  await otherSession("auth/login", account);
  const { proposal } = await a("chat", { id, message: "restart api" });
  let entered, release;
  const started = new Promise((r) => {
    entered = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  onInventory(async () => {
    entered();
    await gate;
  });
  const approval = a("actions/" + proposal, { decision: "approve" }, 409);
  await started;
  try {
    await otherSession("links", { ...entry, id, writable: false });
  } finally {
    release();
  }
  await approval;
  assert.equal(writes(), 0);
});

test("team membership is owner controlled, isolated, role checked and immediately revocable", async (t) => {
  const { a, b, id, entry, client, writes } = await fixture(t);
  const owner = (await a("session")).user.id;
  const member = (await b("session")).user.id;
  const shared = { "X-Relay-Workspace": owner };
  const c = client();
  await c("auth/register", {
    email: "third@example.org",
    password: "applepear999",
  });
  await b("state", null, 404, "GET", shared);
  await a(
    "team/members",
    { memberId: member, role: "owner", label: "Team" },
    400,
  );
  await a("team/members", { memberId: member, role: "viewer", label: "Team" });
  assert.equal((await b("team")).shared[0].owner, owner);
  assert.equal((await c("team")).shared.length, 0);
  await c("links/" + id, null, 404, "GET", shared);
  const state = await b("state", null, 200, "GET", shared);
  assert.equal(state.workspaceRole, "viewer");
  assert.equal(state.links[0]._id, id);
  assert.equal(state.links[0].writable, false);
  assert.doesNotMatch(JSON.stringify(state), /fixture-private|secret/);
  await b("links/" + id, null, 200, "GET", shared);
  await b("links/" + id, null, 403, "DELETE", shared);
  await b("links", { ...entry, id }, 403, "POST", shared);
  await b("docker/pair", { name: "host" }, 403, "POST", shared);
  await b("chat", { id, message: "show resources" }, 403, "POST", shared);
  const { proposal } = await a("chat", { id, message: "restart api" });
  await b("actions/" + proposal, { decision: "approve" }, 403, "POST", shared);
  assert.equal(writes(), 0);
  // A team request header cannot make a member manage someone else's grants.
  await b("team/members/" + member, null, 404, "DELETE", shared);
  await a("team/members", { memberId: member, role: "analyst", label: "Team" });
  const result = await b(
    "chat",
    { id, message: "restart api" },
    200,
    "POST",
    shared,
  );
  assert.equal(result.proposal, undefined);
  await b(
    "chat",
    { id, message: "show resources", assist: true },
    403,
    "POST",
    shared,
  );
  const investigation = await b(
    "chat",
    { id, message: "show resources" },
    200,
    "POST",
    shared,
  );
  assert.equal(investigation.actor, member);
  assert.equal((await b("state")).chat.length, 0);
  assert.equal(
    (await a("state")).chat.some((r) => r.actor === member),
    true,
  );
  await a("team/members/" + member, null, 200, "DELETE");
  await b("state", null, 404, "GET", shared);
  assert.equal((await b("team")).shared.length, 0);
  await a("actions/" + proposal, { decision: "approve" });
  assert.equal(writes(), 1);
});

test("revoking shared access during a resource read withholds the response", async (t) => {
  const { a, b, id, onInventory } = await fixture(t);
  const owner = (await a("session")).user.id;
  const member = (await b("session")).user.id;
  await a("team/members", { memberId: member, role: "viewer", label: "Team" });
  let entered, release;
  const started = new Promise((r) => {
    entered = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  onInventory(async () => {
    entered();
    await gate;
  });
  const reading = b("links/" + id, null, 403, "GET", {
    "X-Relay-Workspace": owner,
  });
  await started;
  try {
    await a("team/members/" + member, null, 200, "DELETE");
  } finally {
    release();
  }
  await reading;
});

test("owner can cancel a claimed remediation before provider dispatch", async (t) => {
  const { a, id, account, client, onInventory, writes } = await fixture(t);
  const other = client();
  await other("auth/login", account);
  const { proposal } = await a("chat", { id, message: "restart api" });
  let entered, release;
  const started = new Promise((r) => {
    entered = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  onInventory(async () => {
    entered();
    await gate;
  });
  const approval = a("actions/" + proposal, { decision: "approve" }, 409);
  await started;
  try {
    assert.equal(
      (await other("state")).actions.find((x) => x._id === proposal).status,
      "checking",
    );
    await other("actions/" + proposal, { decision: "reject" });
  } finally {
    release();
  }
  await approval;
  assert.equal(writes(), 0);
  await other("actions/" + proposal, { decision: "approve" }, 409);
});

test("AWS API rejects direct keys before invoking a provider and cannot accept user-supplied role external IDs", async (t) => {
  const { a } = await fixture(t);
  await a(
    "links",
    {
      kind: "AWS",
      name: "unsafe",
      credentials: {
        region: "ap-south-1",
        accessKeyId: "synthetic",
        secretAccessKey: "synthetic",
      },
      writable: true,
    },
    403,
  );
  await a(
    "links",
    {
      kind: "AWS",
      name: "unsafe",
      credentials: {
        mode: "role",
        region: "ap-south-1",
        roleArn: "arn:aws:iam::123456789012:role/RelayReader",
        externalId: "other",
      },
    },
    400,
  );
  const state = await a("state");
  assert.doesNotMatch(JSON.stringify(state), /unsafe|synthetic/);
});

test("incident APIs isolate tenants and roles; GitHub sync and probe use fixtures without external AI", async (t) => {
  const calls = [];
  const now = new Date(Date.now() - 5000).toISOString();
  const { a, b, id, client } = await fixture(
    t,
    undefined,
    {
      AI_PROVIDER: "off",
      APP_HEALTH_HOSTS: "app.example.org",
      APP_HEALTH_BACKGROUND: "false",
    },
    {
      github: async (url, opts) => {
        calls.push([url, opts.method]);
        return Response.json(
          url.includes("/statuses")
            ? [
                {
                  id: 22,
                  environment: "production",
                  state: "success",
                  created_at: now,
                },
              ]
            : [{ id: 11, environment: "production", sha: "a".repeat(40) }],
        );
      },
      probe: async () => ({ ok: false, status: 503, latency: 42 }),
    },
  );
  const path = "incidents/" + id;
  await client()(path, null, 401);
  await a("links/" + id);
  await a("log-analysis/" + id + "/a1");
  const token = "fixture" + "x".repeat(24);
  await a(path + "/github", {
    repo: "owner/repo",
    environment: "production",
    token,
  });
  await a(path + "/health", { url: "https://app.example.org/health" });
  await a(path + "/check", {});
  await a(path + "/check", {});
  const data = await a(path);
  assert.equal(data.github.repo, "owner/repo");
  assert.equal(data.monitor.status, 503);
  assert.equal(data.monitor.health, "unknown");
  assert.ok(data.events.some((e) => e.kind === "deployment"));
  assert.ok(
    data.events.some(
      (e) => e.kind === "failure" && e.correlation?.sha === "a".repeat(40),
    ),
  );
  assert.ok(
    (await a(path + "/search", { query: "resource health failure" })).matches
      .length,
  );
  assert.doesNotMatch(
    JSON.stringify(data),
    /fixture-private|private-value|fixturex/,
  );
  assert.equal(calls.length, 2);
  await b(path, null, 404);
  await b(path + "/search", { query: "failure" }, 404);
  await b(
    path + "/github",
    { repo: "owner/repo", environment: "production" },
    404,
  );
  await b(path + "/health", { url: "https://app.example.org/health" }, 404);
  await b(path + "/check", {}, 404);
  await b(path + "/health", null, 404, "DELETE");
  await a(path + "/health", { url: "https://127.0.0.1" }, 400);
  const owner = (await a("session")).user.id,
    member = (await b("session")).user.id;
  await a("team/members", { memberId: member, role: "analyst", label: "Team" });
  await b(path, null, 403, "GET", { "X-Relay-Workspace": owner });
  await a(path + "/health", null, 200, "DELETE");
  await a(path + "/github", null, 200, "DELETE");
  assert.equal((await a(path)).monitor, null);
  assert.equal((await a(path)).github, null);
  await a("links/" + id, null, 200, "DELETE");
  await a(path, null, 404);
});

test("historical context is opt-in and sent only as fixed incident observations to mock model", async (t) => {
  const prompts = [];
  const { a, id, writes } = await fixture(t, async (_url, opt) => {
    prompts.push(JSON.parse(JSON.parse(opt.body).messages[1].content));
    return {
      ok: true,
      json: async () => ({ message: { content: "Check the resource." } }),
    };
  });
  await a("links/" + id);
  await a("chat", { id, message: "resource health failure", assist: "answer" });
  await a("chat", {
    id,
    message: "resource health failure",
    assist: "answer",
    includeIncidentMemory: true,
  });
  assert.deepEqual(prompts[0].historicalIncidents, []);
  assert.ok(prompts[1].historicalIncidents.some((e) => e.kind === "failure"));
  assert.doesNotMatch(
    JSON.stringify(prompts[1].historicalIncidents),
    /fixture-private|private-value|resource-private/,
  );
  assert.equal(writes(), 0);
});

test("AI-assisted routing degrades to local read-only diagnostics when off or unavailable", async (t) => {
  let calls = 0;
  const off = await fixture(t, undefined, { AI_PROVIDER: "off" });
  const failed = await fixture(t, async () => {
    calls++;
    throw Error("simulated model offline");
  });
  for (const { a, id, writes } of [off, failed]) {
    const answer = await a("chat", {
      id,
      message: "show resources",
      assist: true,
    });
    assert.equal(answer.aiUnavailable, true);
    assert.match(answer.steps[0], /local diagnostics/);
    assert.match(answer.text, /1 matching resources/i);
    const change = await a("chat", {
      id,
      message: "restart api",
      assist: true,
    });
    assert.equal(change.proposal, undefined);
    assert.equal(writes(), 0);
    // Explicit local requests still follow normal owner approval.
    const local = await a("chat", { id, message: "restart api" });
    assert.ok(local.proposal);
  }
  assert.equal(calls, 2);
});

test("rotating the workspace owner's password during shared inventory withholds stale results", async (t) => {
  const { a, b, id, onInventory, account } = await fixture(t);
  const owner = (await a("session")).user.id;
  const member = (await b("session")).user.id;
  await a("team/members", { memberId: member, role: "viewer", label: "Team" });
  let entered, release;
  const started = new Promise((r) => {
    entered = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  onInventory(async () => {
    entered();
    await gate;
  });
  const shared = { "X-Relay-Workspace": owner };
  const reading = b("links/" + id, null, 403, "GET", shared);
  await started;
  try {
    await a("auth/change-password", {
      currentPassword: account.password,
      password: "new-password-fixture",
      confirmPassword: "new-password-fixture",
    });
  } finally {
    release();
  }
  await reading;
  const state = await b("state", null, 200, "GET", shared);
  assert.equal(state.workspaceRole, "viewer");
});

test("AI routing budget exhaustion falls back without a model call", async (t) => {
  let calls = 0;
  const { a, id } = await fixture(
    t,
    async () => {
      calls++;
      throw Error("must not call");
    },
    { AI_CALL_LIMIT: "0" },
  );
  const result = await a("chat", {
    id,
    message: "show resources",
    assist: true,
  });
  assert.equal(result.aiUnavailable, true);
  assert.equal(calls, 0);
});

test("Docker scope persists, filters telemetry and rejects stale or cross-tenant selection", async (t) => {
  const { a, b, client } = await fixture(t);
  const cli = client();
  const catalog = [
    { id: "aaaaaaaaaaaa", name: "selected-api" },
    { id: "bbbbbbbbbbbb", name: "excluded-worker" },
  ];
  const rows = catalog.map((c) => ({
    ...c,
    state: "restarting",
    issue: true,
    logsAvailable: true,
    signals: "OOMKilled",
  }));
  const { code } = await a("docker/pair", { name: "scoped", mode: "selected" });
  const { token } = await cli("docker/claim", {
    code,
    protocol: 2,
    catalog,
    rows,
  });
  const auth = { authorization: "Bearer " + token };
  const link = (await a("state")).links.find((l) => l.name === "scoped");
  const path = "docker/scope/" + link._id,
    inventory = "links/" + link._id;
  assert.deepEqual((await a(inventory)).rows, []);
  assert.equal((await a(path)).mode, "selected");
  await b(path, null, 404);
  await b(path, { mode: "all", ids: [] }, 404, "PUT");
  await a(path, { mode: "selected", ids: ["cccccccccccc"] }, 400, "PUT");
  const before = await cli("docker/config", { catalog }, 200, "POST", auth);
  await a(path, { mode: "selected", ids: [catalog[0].id] }, 200, "PUT");
  await cli(
    "docker/snapshot",
    { protocol: 2, scopeGeneration: before.generation, rows },
    409,
    "POST",
    auth,
  );
  const config = await cli("docker/config", { catalog }, 200, "POST", auth);
  assert.deepEqual(config.ids, [catalog[0].id]);
  await cli(
    "docker/snapshot",
    { protocol: 2, scopeGeneration: config.generation, rows },
    200,
    "POST",
    auth,
  );
  assert.deepEqual(
    (await a(inventory)).rows.map((r) => r.id),
    [catalog[0].id],
  );
  await a("log-analysis/" + link._id + "/" + catalog[1].id, null, 404);
  await a(
    "metrics/" + link._id + "?minutes=15&resource=" + catalog[1].id,
    null,
    404,
  );
  const chat = await a("chat", { id: link._id, message: "show resources" });
  assert.doesNotMatch(JSON.stringify(chat), /excluded-worker/);
  const history = await a("incidents/" + link._id);
  const selectedRef = require("../../src/storage/store")
    .hash(JSON.stringify([link._id, catalog[0].id]))
    .slice(0, 16);
  assert.ok(history.events.length > 0);
  assert.ok(history.events.every((e) => e.resource === selectedRef));
  const old = await a(path);
  assert.deepEqual(old.ids, [catalog[0].id]);
  await cli("docker/snapshot", { rows }, 200, "POST", auth);
  assert.deepEqual((await a(inventory)).rows, []); // legacy collector must upgrade
  await a(path, { mode: "all", ids: [] }, 200, "PUT");
  const all = await cli("docker/config", { catalog }, 200, "POST", auth);
  await cli(
    "docker/snapshot",
    { protocol: 2, scopeGeneration: all.generation, rows },
    200,
    "POST",
    auth,
  );
  assert.equal((await a(inventory)).rows.length, 2);
  assert.ok(!(await a("state")).chat.some((c) => c._id === chat._id));
});
