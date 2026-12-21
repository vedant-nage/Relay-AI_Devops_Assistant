const { test } = require("node:test");
const assert = require("node:assert/strict");
const { providerNetwork } = require("../../src/security/provider-network");
const { database } = require("../../src/storage/store");
const {
  recoverInterruptedActions,
} = require("../../src/storage/action-recovery");
const {
  gracefulShutdown,
  shutdownTimeout,
  trackRequests,
} = require("../../src/services/shutdown");

const origin = new URL("https://provider.example:6443");
const answer = (address) => ({ address, family: 4 });
test("direct provider DNS is pinned and rejects private, loopback, metadata, reserved and mixed results", async () => {
  let lookups = 0;
  const pinned = await providerNetwork({}, async () => {
    lookups++;
    return [answer("8.8.8.8"), answer("1.1.1.1")];
  })(origin);
  pinned.lookup("provider.example", { all: true }, (error, results) => {
    assert.equal(error, null);
    assert.deepEqual(results, [answer("8.8.8.8")]);
  });
  pinned.lookup("provider.example", {}, (error, address, family) => {
    assert.equal(error, null);
    assert.equal(address, "8.8.8.8");
    assert.equal(family, 4);
  });
  assert.equal(lookups, 1);
  for (const ip of [
    "127.0.0.1",
    "10.0.0.2",
    "169.254.169.254",
    "168.63.129.16",
    "100.100.100.200",
    "192.0.2.1",
    "224.0.0.1",
  ]) {
    await assert.rejects(
      providerNetwork({}, async () => [answer("8.8.8.8"), answer(ip)])(origin),
      /unsafe address/,
    );
  }
  await assert.rejects(providerNetwork({})(new URL("https://[::1]")), /IPv6/);
  await assert.rejects(
    providerNetwork({})(new URL("https://2130706433")),
    /unsafe address/,
  );
});

test("exact private origin and address opt-in cannot enable metadata or deployed loopback", async () => {
  const setting = {
    RELAY_PROVIDER_PRIVATE_IPS: JSON.stringify({
      [origin.origin]: ["10.0.0.2"],
    }),
  };
  await providerNetwork(setting, async () => [answer("10.0.0.2")])(origin);
  await assert.rejects(
    providerNetwork(setting, async () => [answer("10.0.0.3")])(origin),
    /unsafe address/,
  );
  await assert.rejects(
    providerNetwork(setting, async () => [answer("10.0.0.2")])(
      new URL("https://other.example:6443"),
    ),
    /unsafe address/,
  );
  assert.throws(
    () =>
      providerNetwork({
        RELAY_PROVIDER_PRIVATE_IPS:
          '{"https://example.org":["169.254.169.254"]}',
      }),
    /Invalid private/,
  );
  const loopback = new URL("https://127.0.0.1");
  await providerNetwork({ RELAY_ALLOW_LOCAL_PROVIDER: "true" })(loopback);
  await assert.rejects(
    providerNetwork({
      RELAY_ALLOW_LOCAL_PROVIDER: "true",
      PUBLIC_ORIGIN: "https://relay.example.org",
    })(loopback),
    /unsafe address/,
  );
  await assert.rejects(
    providerNetwork({ RELAY_ALLOW_LOCAL_PROVIDER: "true", BIND: "0.0.0.0" })(
      loopback,
    ),
    /unsafe address/,
  );
});

test("interrupted approvals recover per tenant without replay and are idempotent", async (t) => {
  const db = await database({ MEMORY: "true" });
  t.after(() => db.close());
  for (const owner of ["one", "two"]) {
    await db.scope("auth").add("account", { user: { id: owner } });
    const space = db.scope(owner);
    for (const status of ["checking", "dispatching", "pending", "submitted"])
      await space.add("action", { status }, owner + "-" + status);
  }
  await recoverInterruptedActions(db);
  await recoverInterruptedActions(db);
  for (const owner of ["one", "two"]) {
    const space = db.scope(owner);
    assert.equal(
      (await space.get("action", owner + "-checking")).status,
      "failed",
    );
    assert.equal(
      (await space.get("action", owner + "-dispatching")).status,
      "uncertain",
    );
    assert.equal(
      (await space.get("action", owner + "-pending")).status,
      "pending",
    );
    assert.equal(
      (await space.get("action", owner + "-submitted")).status,
      "submitted",
    );
    assert.equal((await space.all("audit")).length, 2);
    assert.equal(
      await space.get(
        "action",
        (owner === "one" ? "two" : "one") + "-dispatching",
      ),
      undefined,
    );
  }
});

test("shutdown begins immediately, drains HTTP then closes resources exactly once", async () => {
  const calls = [];
  let done;
  const server = {
    close(cb) {
      calls.push("listen closed");
      done = cb;
    },
    closeIdleConnections() {
      calls.push("idle closed");
    },
  };
  const app = {
    locals: {
      beginShutdown() {
        calls.push("workers stopped");
      },
      async close() {
        calls.push("resources closed");
      },
    },
  };
  const stop = gracefulShutdown(server, app, 1000);
  const first = stop();
  assert.equal(stop(), first);
  assert.deepEqual(calls, ["workers stopped", "listen closed", "idle closed"]);
  done();
  await first;
  assert.equal(calls.at(-1), "resources closed");
  assert.equal(shutdownTimeout({}), 30000);
  assert.throws(() => shutdownTimeout({ SHUTDOWN_TIMEOUT_MS: "-1" }));
});

test("shutdown deadline closes connections instead of replaying active work", async () => {
  let forced = false,
    timedOut = false;
  const server = {
    close() {},
    closeAllConnections() {
      forced = true;
    },
  };
  const app = {
    locals: {
      beginShutdown() {},
      close() {
        assert.fail("active HTTP not drained");
      },
    },
  };
  await assert.rejects(
    gracefulShutdown(server, app, 10, () => {
      timedOut = true;
    })(),
    /deadline/,
  );
  assert.equal(forced, true);
  assert.equal(timedOut, true);
});

test("async request work remains tracked after client disconnect", async (t) => {
  const app = require("express")();
  const wait = trackRequests(app);
  let enter,
    release,
    finished = false;
  const started = new Promise((r) => {
    enter = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  app.get("/work", async (_req, res) => {
    enter();
    await gate;
    res.end();
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  const request = require("node:http").get(
    "http://127.0.0.1:" + server.address().port + "/work",
  );
  request.on("error", () => {});
  await started;
  request.destroy();
  const idle = wait().then(() => {
    finished = true;
  });
  await new Promise((r) => setImmediate(r));
  assert.equal(finished, false);
  release();
  await idle;
  assert.equal(finished, true);
});

test("draining Relay rejects new API work and repeated close shares a promise", async (t) => {
  const app = await require("../../src/app").createApp({
    MEMORY: "true",
    AI_PROVIDER: "off",
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(async () => {
    server.close();
    await app.locals.close();
  });
  app.locals.beginShutdown();
  const response = await fetch(
    "http://127.0.0.1:" + server.address().port + "/api/state",
    {
      headers: { "X-Copilot": "web" },
    },
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("retry-after"), "30");
  const close = app.locals.close();
  assert.equal(app.locals.close(), close);
  await close;
});

test("graceful account mail close drains accepted work and rejects new queue entries", async () => {
  const { createEmail } = require("../../src/services/email");
  let release,
    sent = 0,
    closed = 0;
  const waiting = new Promise((r) => {
    release = r;
  });
  const mail = createEmail(
    {
      MAIL_FROM: "fixture@example.org",
      MAIL_LINK_ORIGIN: "http://localhost:5173",
    },
    {
      async sendMail() {
        await waiting;
        sent++;
      },
      close() {
        closed++;
      },
    },
  );
  assert.equal(
    mail.enqueue(() =>
      mail.send({
        to: "recipient@example.org",
        subject: "Fixture",
        text: "Fixture",
      }),
    ),
    true,
  );
  const close = mail.close();
  assert.equal(mail.close(), close);
  assert.equal(
    mail.enqueue(() => assert.fail("must not enqueue")),
    false,
  );
  assert.equal(closed, 0);
  release();
  await close;
  assert.equal(sent, 1);
  assert.equal(closed, 1);
});
