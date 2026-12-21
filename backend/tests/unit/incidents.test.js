const { test } = require("node:test");
const assert = require("node:assert/strict");
const { database } = require("../../src/storage/store");
const {
  observeHistory,
  observeConnection,
  recordVerification,
  timeline,
  key,
} = require("../../src/incidents/history");
const { diagnose } = require("../../src/diagnostics/analyze");
const { createRetrieval, embed } = require("../../src/incidents/retrieval");
const {
  validateTarget,
  publicIPv4,
  probe,
  configure,
  runMonitor,
} = require("../../src/incidents/health");
const { readDeployments } = require("../../src/incidents/github");
const { EventEmitter } = require("node:events");
const env = { APP_HEALTH_HOSTS: "app.example.org" };
async function setup(t) {
  const db = await database({ MEMORY: "true" });
  t.after(() => db.close());
  const space = db.scope("tenant-a");
  const link = await space.add("link", { kind: "Docker" });
  return { db, space, link };
}
test("history stores fixed observations independent of email and deduplicates transitions, stale samples and tenant access", async (t) => {
  const { db, space, link } = await setup(t);
  const now = Date.now();
  const row = { id: "resource-private-value", health: "failed" };
  const report = diagnose("OOMKilled\nsecret=private-value");
  await observeHistory(db, "tenant-a", link, [{ row, report }], now - 4000);
  await observeHistory(db, "tenant-a", link, [{ row, report }], now - 3000);
  await observeHistory(
    db,
    "tenant-a",
    link,
    [{ row: { ...row, health: "healthy" } }],
    now - 2000,
  );
  await observeHistory(db, "tenant-a", link, [{ row }], now - 3000);
  await observeHistory(db, "tenant-b", link, [{ row, report }], now);
  await observeConnection(db, "tenant-a", link, "offline", now - 1500);
  await observeConnection(db, "tenant-a", link, "online", now - 1000);
  await recordVerification(space, link, row, "resource-ready");
  const events = await timeline(space, link);
  assert.equal(events.length, 6);
  assert.deepEqual(events.filter((e) => e.kind === "error")[0].signals, [
    "Memory pressure",
  ]);
  assert.equal(JSON.stringify(events).includes("private-value"), false);
  assert.deepEqual(await timeline(db.scope("tenant-b"), link), []);
  assert.deepEqual(await timeline(space, { ...link, rev: "changed" }), []);
});
test("correlation selects only earlier successes within an hour and the exact connection revision", async (t) => {
  const { db, space, link } = await setup(t);
  const at = Date.now() - 1000;
  await observeHistory(
    db,
    link.owner,
    link,
    [{ row: { id: "a", health: "failed" } }],
    at,
  );
  await space.add(
    "github-deployments",
    {
      events: [
        {
          id: "later",
          kind: "deployment",
          at: at + 100,
          sha: "a".repeat(40),
          signals: [],
        },
        {
          id: "earlier",
          kind: "deployment",
          at: at - 60000,
          sha: "b".repeat(40),
          signals: [],
        },
        {
          id: "old",
          kind: "deployment",
          at: at - 7200000,
          sha: "c".repeat(40),
          signals: [],
        },
      ],
    },
    key("github-deployments", link.owner, link._id, link.rev),
  );
  const failure = (await timeline(space, link)).find(
    (e) => e.kind === "failure",
  );
  assert.equal(failure.correlation.deploymentId, "earlier");
  assert.match(failure.correlation.basis, /not causal/);
});
test("Qdrant filters by owner, connection and revision, revalidates IDs, and falls back locally", async (t) => {
  const { db, space, link } = await setup(t);
  await observeHistory(
    db,
    link.owner,
    link,
    [{ row: { id: "a", health: "failed" }, report: diagnose("OOMKilled") }],
    Date.now(),
  );
  const events = await timeline(space, link),
    error = events.find((e) => e.kind === "error");
  const calls = [];
  const fake = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url: String(url), body });
    return Response.json(
      String(url).endsWith("/query")
        ? {
            result: {
              points: [
                { id: "foreign" },
                { id: error.id, payload: { secret: "bad" } },
                { id: error.id },
              ],
            },
          }
        : { result: true },
    );
  };
  const retrieve = createRetrieval({ QDRANT_URL: "http://qdrant:6333" }, fake);
  const result = await retrieve(link.owner, link, events, "memory pressure");
  assert.equal(result.source, "qdrant-local-lexical");
  assert.deepEqual(result.matches, [error]);
  assert.deepEqual(
    calls[2].body.filter.must.slice(0, 3).map((x) => x.match.value),
    [link.owner, link._id, link.rev],
  );
  assert.equal(calls[1].body.points[0].vector.length, 256);
  assert.equal(
    JSON.stringify(calls[1].body).includes("Memory pressure"),
    false,
  );
  const fallback = await createRetrieval(
    { QDRANT_URL: "http://qdrant:6333" },
    async () => {
      throw Error("offline");
    },
  )(link.owner, link, events, "memory pressure");
  assert.equal(fallback.source, "local-lexical-fallback");
  assert.ok(fallback.matches.some((e) => e.id === error.id));
  assert.deepEqual(embed("memory pressure"), embed("memory pressure"));
});
test("local model uses only local embed endpoint, validates vectors and separates collection dimension", async (t) => {
  const { db, space, link } = await setup(t);
  await observeHistory(
    db,
    link.owner,
    link,
    [{ row: { id: "a", health: "failed" } }],
    Date.now(),
  );
  const events = await timeline(space, link);
  const calls = [];
  const retrieve = createRetrieval(
    { LOCAL_EMBEDDINGS_MODEL: "fixture", QDRANT_URL: "http://qdrant:6333" },
    async (url, opts) => {
      const body = JSON.parse(opts.body);
      calls.push({ url: String(url), body });
      if (String(url).endsWith("/api/embed"))
        return Response.json({ embeddings: body.input.map(() => [1, 2, 3]) });
      if (String(url).endsWith("/query"))
        return Response.json({ result: { points: [{ id: events[0].id }] } });
      return Response.json({ result: true });
    },
  );
  assert.equal(
    (await retrieve(link.owner, link, events, "health")).source,
    "qdrant-local-model",
  );
  assert.equal(calls[0].url, "http://127.0.0.1:11434/api/embed");
  assert.equal(calls[1].body.vectors.size, 3);
  assert.throws(() =>
    createRetrieval({
      LOCAL_EMBEDDINGS_MODEL: "fixture",
      LOCAL_EMBEDDINGS_URL: "https://external.example",
    }),
  );
});
test("GitHub only GETs fixed API, rejects path injection and uses success status time not commit time", async () => {
  const calls = [];
  const at = new Date(Date.now() - 60000).toISOString();
  const token = "fixture" + "x".repeat(24);
  const fake = async (url, opts) => {
    calls.push({ url, opts });
    return Response.json(
      url.includes("/statuses")
        ? [
            {
              id: 123,
              state: "success",
              environment: "production",
              created_at: at,
            },
          ]
        : [
            {
              id: 12,
              sha: "a".repeat(40),
              environment: "production",
              created_at: "2020-01-01",
              description: "secret",
            },
            { id: "../other", sha: "a".repeat(40), environment: "production" },
          ],
    );
  };
  const result = await readDeployments(fake, "owner/repo", "production", token);
  assert.equal(result.length, 1);
  assert.equal(result[0].at, Date.parse(at));
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every(
      (c) =>
        c.url.startsWith("https://api.github.com/repos/owner/repo/") &&
        c.opts.method === "GET" &&
        c.opts.redirect === "error",
    ),
  );
  assert.equal(JSON.stringify(result).includes("secret"), false);
  await assert.rejects(readDeployments(fake, "../repo", "production", token));
  await assert.rejects(
    readDeployments(fake, "owner/repo?x", "production", token),
  );
});
test("health URL rejects credentials, private and special addresses, redirects, mixed DNS and unapproved hosts; pins allowed address", async () => {
  for (const ip of [
    "127.0.0.1",
    "10.0.0.2",
    "169.254.169.254",
    "100.64.0.1",
    "172.16.0.1",
    "192.168.0.1",
    "192.0.0.1",
    "198.18.0.1",
    "203.0.113.1",
    "224.1.1.1",
    "::1",
    "::ffff:8.8.8.8",
  ])
    assert.equal(publicIPv4(ip), false, ip);
  for (const url of [
    "http://app.example.org",
    "https://user:pass@app.example.org",
    "https://app.example.org:444",
    "https://app.example.org?x=1",
    "https://app.example.org#x",
    "https://unapproved.example",
    "https://127.0.0.1",
    "https://app.example.org@127.0.0.1",
  ])
    assert.throws(() => validateTarget(url, env), undefined, url);
  const resolve = async () => [
    { address: "8.8.8.8" },
    { address: "127.0.0.1" },
  ];
  await assert.rejects(
    probe("https://app.example.org/health", env, resolve, () =>
      assert.fail("unsafe network request"),
    ),
  );
  let count = 0;
  const fake = (url, opts, cb) => {
    count++;
    assert.equal(opts.method, "HEAD");
    assert.equal(opts.agent, false);
    opts.lookup(url.hostname, { all: true }, (err, answers) =>
      assert.deepEqual(answers, [{ address: "8.8.8.8", family: 4 }]),
    );
    const req = new EventEmitter();
    req.end = () => cb({ statusCode: 302, destroy() {} });
    return req;
  };
  const result = await probe(
    "https://app.example.org/health",
    env,
    async () => [{ address: "8.8.8.8" }],
    fake,
  );
  assert.equal(result.ok, false);
  assert.equal(count, 1);
});
test("health state needs two observations, suppresses duplicates and stops after connection removal", async (t) => {
  const { space, link } = await setup(t);
  let monitor = await configure(
    space,
    link,
    "https://app.example.org/health",
    env,
  );
  let calls = 0;
  async function sample(ok) {
    monitor = await space.get("app-monitor", monitor._id);
    await space.update(monitor, { nextAt: 0 });
    monitor = await space.get("app-monitor", monitor._id);
    await runMonitor(space, monitor, env, async () => {
      calls++;
      return { ok, status: ok ? 200 : 503, latency: 20 };
    });
    return space.get("app-monitor", monitor._id);
  }
  assert.equal((await sample(false)).health, "unknown");
  assert.equal((await sample(false)).health, "failed");
  assert.equal((await sample(false)).events.length, 1);
  assert.equal((await sample(true)).health, "failed");
  assert.equal((await sample(true)).health, "healthy");
  assert.deepEqual(
    (await timeline(space, link)).map((e) => e.kind),
    ["http-up", "http-down"],
  );
  await space.remove("link", link._id);
  await sample(false);
  assert.equal(calls, 5);
});
