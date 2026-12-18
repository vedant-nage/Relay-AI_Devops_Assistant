const { test } = require("node:test");
const assert = require("node:assert/strict");
const { database } = require("../../src/storage/store");
const { accountId } = require("../../src/auth/password");
const {
  createIncidentNotifications,
} = require("../../src/monitoring/notifications");
const {
  createIncidentPoller,
} = require("../../src/monitoring/incident-poller");
const { dockerHealth } = require("../../src/monitoring/health");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const name = "verified@example.invalid",
  owner = "test-owner";
async function account(db) {
  await db
    .scope("auth")
    .add(
      "account",
      { user: { id: owner, name }, emailVerifiedAt: Date.now() },
      accountId(name),
    );
  return db
    .scope(owner)
    .add(
      "link",
      { kind: "Docker", secret: db.seal({}, owner + "test-link") },
      "test-link",
    );
}
const makeMail = () => {
  const jobs = [],
    sent = [];
  return {
    enabled: true,
    enqueue(fn) {
      jobs.push(fn);
      return true;
    },
    async send(message) {
      sent.push(message);
    },
    sent,
    async drain() {
      while (jobs.length) await jobs.shift()();
    },
  };
};
const env = { INCIDENT_EMAIL_ALERTS: "true" };
const row = { id: "resource", type: "Container", health: "failed" };

test("persistent state deduplicates concurrent, restarted and stale observations", async () => {
  const cwd = process.cwd(),
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "relay-alert-"));
  let db;
  try {
    process.chdir(tmp);
    const config = { VAULT_KEY: "1".repeat(64) };
    db = await database(config);
    const link = await account(db),
      mail = makeMail();
    let service = createIncidentNotifications({ db, mail, env });
    const user = { id: owner, name };
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        service.inventory(user, link, [row], 100 + i),
      ),
    );
    await mail.drain();
    assert.equal(mail.sent.length, 1);
    await db.close();
    db = await database(config);
    service = createIncidentNotifications({ db, mail, env });
    await service.inventory(user, link, [row], 200);
    await service.inventory(user, link, [{ ...row, health: "healthy" }], 150);
    await mail.drain();
    assert.equal(mail.sent.length, 1);
    await service.inventory(user, link, [{ ...row, health: "healthy" }], 300);
    await service.inventory(user, link, [row], 250);
    await mail.drain();
    assert.equal(mail.sent.length, 2);
    await service.inventory(user, link, [row], 400);
    await mail.drain();
    assert.equal(mail.sent.length, 3);
  } finally {
    await db?.close();
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("bounded background polling observes verified Docker and Kubernetes inventory but skips AWS, paired and unverified accounts", async () => {
  const db = await database({ MEMORY: "true" }),
    mail = makeMail();
  const direct = await account(db),
    space = db.scope(owner);
  for (const [id, kind, paired] of [
    ["kube", "Kubernetes", false],
    ["aws", "AWS", false],
    ["paired", "Docker", true],
  ])
    await space.add(
      "link",
      { kind, paired, secret: db.seal({}, owner + id) },
      id,
    );
  await db
    .scope("auth")
    .add(
      "account",
      { user: { id: "unverified", name: "unverified@example.invalid" } },
      accountId("unverified@example.invalid"),
    );
  await db
    .scope("unverified")
    .add(
      "link",
      { kind: "Docker", secret: db.seal({}, "unverified" + "unverified-link") },
      "unverified-link",
    );
  const reads = [];
  const notifications = createIncidentNotifications({ db, mail, env });
  const poller = createIncidentPoller({
    db,
    env,
    notifications,
    adapter: (kind) => ({
      async inventory() {
        reads.push(kind);
        return [{ ...row, type: kind === "Docker" ? "Container" : "Pod" }];
      },
    }),
  });
  try {
    await poller.tick();
    await mail.drain();
    assert.deepEqual(reads.sort(), ["Docker", "Kubernetes"]);
    assert.equal(mail.sent.length, 2);
    assert.equal((await space.get("link", direct._id)).rev, direct.rev);
  } finally {
    await poller.close();
    await db.close();
  }
});

test("Docker health does not mistake running, stopped, or starting for verified recovery", () => {
  assert.equal(dockerHealth("running", "Up (healthy)"), "healthy");
  assert.equal(dockerHealth("running", "Up (unhealthy)"), "failed");
  assert.equal(dockerHealth("running", "Up (health: starting)"), "unknown");
  assert.equal(dockerHealth("running", "Up"), "unknown");
  assert.equal(dockerHealth("exited", "Exited (0) 1 hour ago"), "unknown");
  assert.equal(dockerHealth("exited", "Exited (1) 1 hour ago"), "failed");
});
