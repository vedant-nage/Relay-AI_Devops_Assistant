const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { setTimeout: sleep } = require("node:timers/promises");
const { createApp } = require("../../src/app");
const { analyzeWindow } = require("../../src/diagnostics/window");
const { encodeMarkers } = require("../../src/diagnostics/markers");
const { reference } = require("../../src/monitoring/notifications");

const email = "alert-owner@example.invalid";
const credentials = { email, password: "fixture-password-123" };
const failure = (timestamp, route = "/orders") =>
  timestamp +
  " " +
  JSON.stringify({
    level: 50,
    err: { code: "42P01" },
    req: { method: "GET", url: route },
    res: { statusCode: 500 },
    secret: "never-send-fixture-secret",
  });
const success = (timestamp, route = "/orders") =>
  timestamp +
  " " +
  JSON.stringify({
    req: { method: "GET", url: route },
    res: { statusCode: 200 },
  });
async function setup(t, adapter, overrides = {}) {
  const messages = [];
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      MAIL_FROM: "relay@example.invalid",
      MAIL_LINK_ORIGIN: "http://127.0.0.1:5000",
      INCIDENT_EMAIL_ALERTS: "true",
      ...overrides,
    },
    adapter,
    async () => {
      throw Error("No model calls allowed");
    },
    {
      async sendMail(m) {
        messages.push(m);
      },
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await app.locals.close();
  });
  function client() {
    let cookie = "";
    return async (path, body, status = 200, token) => {
      const res = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method: body ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            "X-Copilot": "web",
            cookie,
            ...(token ? { authorization: "Bearer " + token } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      if (res.headers.has("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      assert.equal(res.status, status);
      return res.json();
    };
  }
  const alerts = () =>
    messages.filter((m) =>
      /^Relay (incident detected|recovery observed)$/.test(m.subject),
    );
  async function waitUntil(fn) {
    for (let i = 0; i < 150; i++) {
      const value = fn();
      if (value) return value;
      await sleep(10);
    }
    assert.fail("Expected simulated delivery not observed");
  }
  async function verified(address = email) {
    const c = client(),
      account = { ...credentials, email: address };
    await c("auth/register", account, 202);
    const message = await waitUntil(() =>
      messages.find(
        (m) =>
          m.to.address === address && m.subject === "Verify your Relay email",
      ),
    );
    const token = message.text.match(/#verify=([a-f0-9]{64})/)[1];
    await c("auth/verify-email", {
      token,
      password: account.password,
      confirmPassword: account.password,
    });
    await c("auth/login", account);
    return c;
  }
  return { client, verified, alerts, waitUntil };
}

test("paired snapshots notify once per incident, require matching recovery evidence and keep credentials out of email", async (t) => {
  const { client, verified, alerts, waitUntil } = await setup(t);
  const user = await verified(),
    connector = client();
  const other = await verified("other@example.invalid");
  const { code } = await user("docker/pair", {
    name: "private-connection-label",
  });
  const row = {
    id: "a".repeat(64),
    name: "private-resource-label",
    state: "running",
    logsAvailable: true,
  };
  const f = failure("2026-01-01T00:00:01.000000000Z");
  const s = success("2026-01-01T00:00:02.000000000Z");
  function snapshot(logs, extra = {}) {
    const report = analyzeWindow(logs);
    return {
      ...row,
      signals: encodeMarkers(report.findings.map((f) => f.title)),
      recoveredSignals: encodeMarkers(report.recoveries),
      alertEvidence: report.alertEvidence,
      ...extra,
    };
  }
  const { token } = await connector("docker/claim", {
    code,
    rows: [snapshot(f)],
  });
  await waitUntil(() => alerts().length === 1);
  const send = async (r) => {
    await sleep(2);
    await connector("docker/snapshot", { rows: r ? [r] : [] }, 200, token);
  };
  await send(snapshot(f));
  await send(snapshot(""));
  await send(null);
  await send(snapshot(f + "\n" + s, { logsAvailable: false }));
  // A later success for a separate fault instance cannot close the old incident.
  await send(
    snapshot(
      failure("2026-01-01T00:00:03.000000000Z", "/other") +
        "\n" +
        success("2026-01-01T00:00:04.000000000Z", "/other"),
    ),
  );
  await sleep(30);
  assert.equal(alerts().length, 1);
  await send(snapshot(f + "\n" + s));
  await waitUntil(() => alerts().length === 2);
  await send(snapshot(f + "\n" + s));
  await send(snapshot(f)); // replay the already-resolved event
  await sleep(30);
  assert.equal(alerts().length, 2);
  await send(snapshot(failure("2026-01-01T00:00:05.000000000Z")));
  await waitUntil(() => alerts().length === 3);
  assert.deepEqual(
    alerts().map((m) => m.subject),
    [
      "Relay incident detected",
      "Relay recovery observed",
      "Relay incident detected",
    ],
  );
  assert.ok(alerts().every((m) => m.to.address === email));
  const state = await user("state");
  assert.equal(state.notificationEnabled, true);
  assert.equal(state.notifications.length, 3);
  assert.ok(
    state.notifications.every((n) => n.status === "sent" && n.attempts === 1),
  );
  assert.deepEqual((await other("state")).notifications, []);
  assert.doesNotMatch(
    JSON.stringify(state.notifications),
    /private-connection-label|private-resource-label|never-send-fixture-secret|accountKey|linkId|claimToken|alert-owner@example.invalid/,
  );
  const link = state.links[0];
  const inventory = await user("links/" + link._id);
  assert.ok(alerts()[0].text.includes(inventory.rows[0].alertRef));
  assert.doesNotMatch(
    JSON.stringify(alerts()),
    /private-connection-label|private-resource-label|never-send-fixture-secret|\/orders|\/other/,
  );
});

test("direct inventory emails require positive health evidence and never treat missing resources as recovered", async (t) => {
  let rows = [
    {
      id: "direct",
      name: "private",
      type: "Container",
      health: "failed",
      issue: true,
    },
  ];
  const { verified, alerts, waitUntil } = await setup(t, () => ({
    inventory: async () => rows,
  }));
  const c = await verified();
  const { id } = await c("links", {
    name: "Docker",
    kind: "Docker",
    credentials: { token: "fake-local-fixture" },
  });
  const path = "links/" + id;
  await c(path);
  await waitUntil(() => alerts().length === 1);
  await c(path);
  rows = [];
  await c(path);
  rows = [
    {
      id: "direct",
      name: "private",
      type: "Container",
      health: "unknown",
      state: "running",
    },
  ];
  await c(path);
  await sleep(20);
  assert.equal(alerts().length, 1);
  rows = [{ ...rows[0], health: "healthy" }];
  await sleep(2);
  const out = await c(path);
  await waitUntil(() => alerts().length === 2);
  assert.equal(out.rows[0].alertRef, reference({ _id: id }, rows[0]));
  assert.equal(alerts()[1].subject, "Relay recovery observed");
});

test("alerts are suppressed for unverified and demo accounts", async (t) => {
  const { client, alerts } = await setup(
    t,
    () => ({
      inventory: async () => [{ id: "x", type: "Container", health: "failed" }],
    }),
    { REQUIRE_EMAIL_VERIFICATION: "false" },
  );
  const c = client();
  await c("auth/register", credentials);
  const { id } = await c("links", {
    name: "Docker",
    kind: "Docker",
    credentials: {},
  });
  await c("links/" + id);
  const d = client();
  await d("auth/demo", {});
  for (const link of (await d("state")).links) await d("links/" + link._id);
  await sleep(30);
  assert.equal(alerts().length, 0);
});

test("direct Docker log alerts use inspected evidence without sending request-only failures", async (t) => {
  const row = {
    id: "log-id",
    type: "Container",
    name: "private",
    health: "unknown",
  };
  let logs = "";
  const { verified, alerts, waitUntil } = await setup(t, () => ({
    async inventory() {
      return [row];
    },
    async logAnalysis() {
      return analyzeWindow(logs);
    },
  }));
  const c = await verified();
  const { id } = await c("links", {
    name: "Docker",
    kind: "Docker",
    credentials: {},
  });
  const route = "log-analysis/" + id + "/" + row.id;
  logs = "2026-01-01T00:00:00.000000000Z HTTP 409";
  await c(route);
  await sleep(15);
  assert.equal(alerts().length, 0);
  logs = failure("2026-01-01T00:00:01.000000000Z");
  await c(route);
  await waitUntil(() => alerts().length === 1);
  logs += "\n" + success("2026-01-01T00:00:02.000000000Z");
  await c(route);
  await waitUntil(() => alerts().length === 2);
  assert.deepEqual(
    alerts().map((x) => x.subject),
    ["Relay incident detected", "Relay recovery observed"],
  );
});

test("SMTP configured alone does not enable incident notification or background polling", async (t) => {
  const { verified, alerts } = await setup(
    t,
    () => ({
      async inventory() {
        return [{ id: "disabled", type: "Container", health: "failed" }];
      },
    }),
    { INCIDENT_EMAIL_ALERTS: "false" },
  );
  const c = await verified();
  const { id } = await c("links", {
    name: "Docker",
    kind: "Docker",
    credentials: {},
  });
  await c("links/" + id);
  await sleep(30);
  assert.equal(alerts().length, 0);
});
