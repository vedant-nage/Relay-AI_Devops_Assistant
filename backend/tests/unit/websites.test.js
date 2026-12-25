const { test } = require("node:test");
const assert = require("node:assert/strict");
const { database } = require("../../src/storage/store");
const { accountId } = require("../../src/auth/password");
const {
  addWebsite,
  runWebsite,
  present,
  reset,
  TYPE,
} = require("../../src/incidents/websites");
const {
  createIncidentDelivery,
} = require("../../src/monitoring/incident-delivery");
const env = {
  MEMORY: "true",
  APP_HEALTH_HOSTS: "app.example.org",
  INCIDENT_EMAIL_ALERTS: "true",
};
const body = { name: "Website", url: "https://app.example.org/health" };

test("website state changes require consecutive samples; email delivery uses durable, generation-scoped outbox", async (t) => {
  const db = await database(env),
    space = db.scope("owner");
  const account = await db.scope("auth").add(
    "account",
    {
      user: { id: "owner", name: "owner@example.invalid" },
      emailVerifiedAt: 1,
    },
    accountId("owner@example.invalid"),
  );
  const mail = [];
  let now = 1000000;
  const delivery = createIncidentDelivery({
    db,
    enabled: true,
    auto: false,
    now: () => now,
    mail: { send: async (m) => mail.push(m) },
  });
  t.after(async () => {
    await delivery.close();
    await db.close();
  });
  const row = await addWebsite(space, "owner", body, env);
  const observe = async (ok) => {
    now += 60001;
    assert.equal(
      await runWebsite(
        space,
        await space.get(TYPE, row._id),
        env,
        account,
        async () => ({ ok, status: ok ? 200 : 503, latency: 12 }),
        () => now,
      ),
      true,
    );
    return await space.get(TYPE, row._id);
  };
  assert.equal((await observe(false)).health, "unknown");
  assert.equal((await observe(false)).health, "failed");
  await observe(false);
  await delivery.tick();
  assert.equal(mail.length, 1);
  assert.equal(mail[0].subject, "Relay incident detected");
  assert.ok(!mail[0].text.includes(body.url));
  assert.equal((await observe(true)).health, "failed");
  assert.equal((await observe(true)).health, "healthy");
  await delivery.tick();
  assert.equal(mail.length, 2);
  assert.equal(mail[1].subject, "Relay recovery observed");
  assert.equal(present(await space.get(TYPE, row._id)).uptime, 40);
  await observe(false);
  await observe(false);
  const current = await space.get(TYPE, row._id);
  assert.ok(current.outbox.length);
  await space.update(current, { ...reset(), url: body.url });
  await delivery.tick();
  assert.equal(mail.length, 2);
});

test("website capacity is bounded across concurrent creates and stale checks cannot overwrite a replacement", async (t) => {
  const db = await database(env),
    space = db.scope("owner");
  t.after(() => db.close());
  const results = await Promise.allSettled(
    Array.from({ length: 12 }, () => addWebsite(space, "owner", body, env)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 10);
  assert.equal((await space.all(TYPE)).length, 10);
  const row = results.find((r) => r.status === "fulfilled").value;
  let release, started;
  const gate = new Promise((r) => {
    release = r;
  });
  const ready = new Promise((r) => {
    started = r;
  });
  const run = runWebsite(space, row, env, null, async () => {
    started();
    await gate;
    return { ok: true, status: 200, latency: 2 };
  });
  await ready;
  const fresh = await space.get(TYPE, row._id);
  await space.update(fresh, reset());
  release();
  assert.equal(await run, false);
  assert.equal((await space.get(TYPE, row._id)).samples.length, 0);
  assert.ok(!(await space.removeIf(fresh)));
});

test("background poller scans website monitors and infrastructure monitor records and honors verification", async (t) => {
  const { createAppPoller, configure } = require("../../src/incidents/health");
  const db = await database(env),
    root = db.scope("auth"),
    space = db.scope("owner");
  await root.add("account", {
    user: { id: "owner", name: "owner@example.invalid" },
    emailVerifiedAt: 1,
  });
  await root.add("account", {
    user: { id: "unverified", name: "other@example.invalid" },
  });
  const separate = db.scope("unverified");
  const notAllowed = await addWebsite(separate, "unverified", body, env);
  const standalone = await addWebsite(space, "owner", body, env);
  const link = await space.add("link", { name: "infra" });
  await configure(space, link, body.url, env);
  let calls = 0;
  const worker = createAppPoller(
    db,
    { ...env, APP_HEALTH_BACKGROUND: "true" },
    true,
    async () => {
      calls++;
      return { ok: true, status: 200, latency: 5 };
    },
  );
  t.after(async () => {
    await worker.close();
    await db.close();
  });
  await worker.tick();
  assert.equal(calls, 2);
  assert.equal((await space.get(TYPE, standalone._id)).status, 200);
  assert.equal((await space.all("app-monitor"))[0].status, 200);
  assert.equal((await separate.get(TYPE, notAllowed._id)).checkedAt, null);
  await worker.tick();
  assert.equal(calls, 2);
});

test("website incident timeline correlates only retained previous deployments within one hour", () => {
  const now = Date.now();
  const deployment = (at, sha) => ({ id: sha, kind: "deployment", at, sha });
  const row = {
    _id: "fixture",
    generation: "g1",
    events: [
      { at: now - 60000, kind: "incident" },
      { at: now - 30000, kind: "recovery" },
      { at: now - 7200000, kind: "incident" },
    ],
    github: {
      repo: "owner/repo",
      environment: "production",
      syncedAt: now,
      events: [
        deployment(now, "f".repeat(40)),
        deployment(now - 120000, "a".repeat(40)),
        deployment(now - 180000, "b".repeat(40)),
        deployment(now - 2 * 3600000 - 3600001, "c".repeat(40)),
        deployment(now - 91 * 86400000, "d".repeat(40)),
      ],
    },
  };
  const result = present(row);
  assert.equal(result.events[0].correlation.sha, "a".repeat(40));
  assert.equal(result.events[0].correlation.minutes, 1);
  assert.equal(result.events[1].correlation, undefined);
  assert.equal(result.events[2].correlation, undefined);
  assert.equal(result.github.events.length, 4);
  assert.equal(
    present({ ...row, github: null }).events[0].correlation,
    undefined,
  );
});
