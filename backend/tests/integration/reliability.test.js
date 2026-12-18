const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createApp } = require("../../src/app");
const { database, hash } = require("../../src/storage/store");
const { accountId } = require("../../src/auth/password");
const {
  createIncidentPoller,
} = require("../../src/monitoring/incident-poller");
const {
  statusFor,
  readHealth,
} = require("../../src/monitoring/connection-health");
const { createBackupScheduler } = require("../../src/storage/backup-scheduler");
const {
  verifyBackup,
  sanitizeRestoredDocument,
} = require("../../src/storage/backup");

async function temporary(fn) {
  const cwd = process.cwd(),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "relay-reliability-"));
  try {
    process.chdir(dir);
    await fn(dir);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const config = { VAULT_KEY: "a".repeat(64), BACKUP_KEY: "b".repeat(64) };
test("paired connector resumes after actual backend restart; stale snapshots are withheld and token is revoked on disconnect", async () => {
  await temporary(async () => {
    let app,
      server,
      cookie = "";
    async function start() {
      app = await createApp(config);
      server = app.listen(0, "127.0.0.1");
      await new Promise((r) => server.once("listening", r));
    }
    async function stop() {
      if (!server) return;
      await new Promise((r) => server.close(r));
      server = null;
      await app.locals.close();
    }
    async function call(route, body, status = 200, token, method) {
      const res = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + route,
        {
          method: method || (body ? "POST" : "GET"),
          headers: {
            "X-Copilot": "web",
            "Content-Type": "application/json",
            cookie,
            ...(token ? { Authorization: "Bearer " + token } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
        },
      );
      if (res.headers.has("set-cookie"))
        cookie = res.headers.get("set-cookie").split(";")[0];
      const result = await res.json();
      assert.equal(res.status, status, JSON.stringify(result));
      return result;
    }
    try {
      await start();
      await call("auth/register", {
        email: "connector@example.org",
        password: "testpassword32",
      });
      const { code } = await call("docker/pair", { name: "host" });
      const rows = [
        {
          id: "aaaaaaaaaaaa",
          name: "worker",
          state: "running",
          health: "healthy",
        },
      ];
      const { token } = await call("docker/claim", { code, rows });
      const state = await call("state");
      const link = state.links[0];
      assert.equal(link.connection.status, "online");
      assert.equal(JSON.stringify(state).includes(token), false);
      assert.equal(JSON.stringify(state).includes(hash(token)), false);
      await stop();
      const db = await database(config);
      try {
        const root = db.scope("auth");
        const stored = await root.get("connector-session", hash(token));
        assert.ok(stored);
        assert.equal(JSON.stringify(stored).includes(token), false);
        assert.equal(sanitizeRestoredDocument(stored), null);
        await root.update(stored, { at: Date.now() - 61000 });
      } finally {
        await db.close();
      }
      await start();
      assert.equal((await call("state")).links[0].connection.status, "offline");
      await call("links/" + link._id, null, 503);
      await call("docker/snapshot", { rows }, 200, token);
      assert.equal((await call("state")).links[0].connection.status, "online");
      assert.equal((await call("links/" + link._id)).rows[0].name, "worker");
      await call("links/" + link._id, null, 200, null, "DELETE");
      await call("docker/snapshot", { rows }, 403, token);
    } finally {
      await stop();
    }
  });
});

test("background monitoring works without SMTP, persists due times, detects disconnection and recovery without AWS calls", async () => {
  await temporary(async () => {
    let db = await database(config),
      now = Date.now(),
      attempts = 0,
      failing = true;
    const owner = "tenant-a",
      name = "monitor@example.org";
    let poller;
    const options = {
      env: { BACKGROUND_MONITORING: "true" },
      notifications: { enabled: false, inventory: async () => {} },
      requireVerified: false,
      auto: false,
      now: () => now,
      adapter(kind) {
        assert.equal(kind, "Docker");
        return {
          async inventory() {
            attempts++;
            if (failing) throw Error("private provider error");
            return [];
          },
        };
      },
    };
    try {
      await db
        .scope("auth")
        .add("account", { user: { id: owner, name } }, accountId(name));
      const space = db.scope(owner);
      const link = await space.add(
        "link",
        { kind: "Docker", secret: db.seal({}, owner + "direct") },
        "direct",
      );
      await space.add(
        "link",
        { kind: "AWS", secret: db.seal({}, owner + "aws") },
        "aws",
      );
      poller = createIncidentPoller({ db, ...options });
      await poller.tick();
      assert.equal((await statusFor(space, link, now)).status, "degraded");
      assert.equal(attempts, 1);
      await poller.close();
      await db.close();
      db = await database(config);
      poller = createIncidentPoller({ db, ...options });
      await poller.tick();
      assert.equal(attempts, 1);
      now += 60001;
      await poller.tick();
      assert.equal(
        (await statusFor(db.scope(owner), link, now)).status,
        "offline",
      );
      assert.equal(attempts, 2);
      assert.equal(
        JSON.stringify(await readHealth(db.scope(owner), link)).includes(
          "private provider error",
        ),
        false,
      );
      failing = false;
      now += 120001;
      await poller.tick();
      assert.equal(
        (await statusFor(db.scope(owner), link, now)).status,
        "online",
      );
      assert.equal(attempts, 3);
    } finally {
      await poller?.close();
      await db.close();
    }
  });
});

test("scheduled SQLite backups are encrypted, verified, and do not rerun after restart before due time", async () => {
  await temporary(async (dir) => {
    let db = await database(config),
      scheduler,
      now = Date.now();
    const env = {
      ...config,
      BACKUP_SCHEDULE_ENABLED: "true",
      BACKUP_INTERVAL_HOURS: "24",
      BACKUP_DIR: path.join(dir, "backups"),
    };
    const options = {
      env,
      now: () => now,
      auto: false,
      report: (m) => assert.fail(m),
    };
    try {
      await db.scope("tenant").add("note", { value: "private-backup-marker" });
      scheduler = createBackupScheduler({ db, ...options });
      await Promise.all([scheduler.tick(), scheduler.tick()]);
      const files = () =>
        fs
          .readdirSync(env.BACKUP_DIR)
          .filter((f) => f.endsWith(".relay-backup"));
      assert.equal(files().length, 1);
      const file = path.join(env.BACKUP_DIR, files()[0]);
      assert.equal(
        fs.readFileSync(file).includes(Buffer.from("private-backup-marker")),
        false,
      );
      assert.equal(verifyBackup(file, env).kind, "sqlite");
      assert.equal(
        (await db.scope("auth").get("backup-schedule", "scheduled-backup"))
          .status,
        "verified",
      );
      await scheduler.close();
      await db.close();
      db = await database(config);
      scheduler = createBackupScheduler({ db, ...options });
      await scheduler.tick();
      assert.equal(files().length, 1);
      now += 86400001;
      await scheduler.tick();
      assert.equal(files().length, 2);
    } finally {
      await scheduler?.close();
      await db.close();
    }
  });
});

test("scheduled backup failures retry after bounded delay and never log raw errors", async () => {
  const db = await database({ MEMORY: "true" });
  let now = Date.now(),
    attempts = 0;
  const messages = [];
  const scheduler = createBackupScheduler({
    db,
    env: { ...config, BACKUP_SCHEDULE_ENABLED: "true" },
    now: () => now,
    auto: false,
    report: (m) => messages.push(m),
    create: async () => {
      attempts++;
      throw Error("secret-password");
    },
  });
  try {
    await scheduler.tick();
    await scheduler.tick();
    assert.equal(attempts, 1);
    assert.equal(
      (await db.scope("auth").get("backup-schedule", "scheduled-backup"))
        .status,
      "failed",
    );
    now += 900001;
    await scheduler.tick();
    assert.equal(attempts, 2);
    assert.equal(
      messages.some((m) => m.includes("secret-password")),
      false,
    );
  } finally {
    await scheduler.close();
    await db.close();
  }
});
