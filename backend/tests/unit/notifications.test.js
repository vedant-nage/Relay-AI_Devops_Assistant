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
    let service = createIncidentNotifications({
      db,
      mail,
      env,
      autoDelivery: false,
    });
    const user = { id: owner, name };
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        service.inventory(user, link, [row], 100 + i),
      ),
    );
    await service.flush();
    assert.equal(mail.sent.length, 1);
    await db.close();
    db = await database(config);
    service = createIncidentNotifications({
      db,
      mail,
      env,
      autoDelivery: false,
    });
    await service.inventory(user, link, [row], 200);
    await service.inventory(user, link, [{ ...row, health: "healthy" }], 150);
    await service.flush();
    assert.equal(mail.sent.length, 1);
    await service.inventory(user, link, [{ ...row, health: "healthy" }], 300);
    await service.inventory(user, link, [row], 250);
    await service.flush();
    assert.equal(mail.sent.length, 2);
    await service.inventory(user, link, [row], 400);
    await service.flush();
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
  const notifications = createIncidentNotifications({
    db,
    mail,
    env,
    autoDelivery: false,
  });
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
    await notifications.flush();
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

test("durable outbox survives a restart and SMTP failure; only one concurrent worker sends", async () => {
  const { RETRY_MS } = require("../../src/monitoring/incident-delivery");
  const cwd = process.cwd(),
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "relay-delivery-"));
  const config = { VAULT_KEY: "2".repeat(64) };
  let db,
    service,
    other,
    time = Date.now(),
    failing = true,
    attempts = 0;
  const mail = {
    enabled: true,
    async send() {
      attempts++;
      if (failing) throw Error("private-smtp-secret");
    },
  };
  const create = () =>
    createIncidentNotifications({
      db,
      mail,
      env,
      now: () => time,
      autoDelivery: false,
    });
  try {
    process.chdir(tmp);
    db = await database(config);
    const link = await account(db);
    service = create();
    await service.inventory({ id: owner, name }, link, [row], 100);
    assert.equal((await db.stagedAlerts(10)).length, 1);
    await service.close();
    await db.close();
    db = await database(config);
    service = create();
    await service.flush();
    let jobs = await db.scope(owner).all("incident-email");
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].status, "retrying");
    assert.equal(jobs[0].attempts, 1);
    assert.ok(!JSON.stringify(jobs).includes("private-smtp-secret"));
    await service.flush();
    assert.equal(attempts, 1);
    await service.close();
    await db.close();
    db = await database(config);
    failing = false;
    time += RETRY_MS[0];
    service = create();
    other = create();
    await Promise.all([service.flush(), other.flush()]);
    jobs = await db.scope(owner).all("incident-email");
    assert.equal(jobs[0].status, "sent");
    assert.equal(jobs[0].attempts, 2);
    assert.equal(attempts, 2);
    assert.equal((await db.stagedAlerts(10)).length, 0);
    await service.inventory(
      { id: owner, name },
      link,
      [{ ...row, health: "healthy" }],
      200,
    );
    await service.flush();
    assert.equal(
      (await db.scope(owner).all("incident-email")).filter(
        (x) => x.status === "sent",
      ).length,
      2,
    );
  } finally {
    await service?.close();
    await other?.close();
    await db?.close();
    process.chdir(cwd);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("retry exhaustion and changed connection cancellation are persisted", async () => {
  const {
    RETRY_MS,
    MAX_ATTEMPTS,
  } = require("../../src/monitoring/incident-delivery");
  const db = await database({ MEMORY: "true" });
  let time = Date.now(),
    sends = 0;
  const service = createIncidentNotifications({
    db,
    env,
    autoDelivery: false,
    now: () => time,
    mail: {
      enabled: true,
      async send() {
        sends++;
        throw Error("smtp failure");
      },
    },
  });
  try {
    const link = await account(db),
      user = { id: owner, name },
      space = db.scope(owner);
    await service.inventory(user, link, [row], 100);
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await service.flush();
      time += RETRY_MS[i] || 0;
    }
    const [job] = await space.all("incident-email");
    assert.equal(job.status, "failed");
    assert.equal(job.attempts, MAX_ATTEMPTS);
    await service.flush();
    assert.equal(sends, MAX_ATTEMPTS);
    await service.inventory(user, link, [{ ...row, health: "healthy" }], 200);
    await space.remove("link", link._id);
    await service.flush();
    assert.equal(
      (await space.all("incident-email")).find((x) => x.event === "recovery")
        .status,
      "cancelled",
    );
    assert.equal(sends, MAX_ATTEMPTS);
  } finally {
    await service.close();
    await db.close();
  }
});

test("a worker restart recovers an expired delivery lease and reuses its message ID", async () => {
  const { LEASE_MS } = require("../../src/monitoring/incident-delivery");
  const db = await database({ MEMORY: "true" });
  let time = Date.now(),
    received;
  const service = createIncidentNotifications({
    db,
    env,
    autoDelivery: false,
    now: () => time,
    mail: {
      enabled: true,
      async send(m) {
        received = m;
      },
    },
  });
  try {
    const link = await account(db),
      user = { id: owner, name },
      space = db.scope(owner);
    await service.inventory(user, link, [row], 100);
    // Model an interrupted process after it atomically claimed the durable job.
    const [state] = await db.stagedAlerts(10);
    const [entry] = state.outbox;
    await space.add(
      "incident-email",
      {
        ...entry,
        status: "sending",
        attempts: 1,
        dueAt: time + LEASE_MS,
        claimToken: "old-claim",
      },
      entry.id,
    );
    await service.flush();
    assert.equal(received, undefined);
    time += LEASE_MS;
    await service.flush();
    const job = await space.get("incident-email", entry.id);
    assert.equal(job.status, "sent");
    assert.equal(job.attempts, 2);
    assert.equal(received.messageId, "<" + entry.id + "@relay.notification>");
  } finally {
    await service.close();
    await db.close();
  }
});

test("isolated SMTP smoke flow sends synthetic incident and recovery through injected transport", async () => {
  const { checkIncidentEmail } = require("../../scripts/check-incident-email");
  const delivered = [];
  await checkIncidentEmail(
    { MAIL_FROM: name },
    {
      async sendMail(m) {
        delivered.push(m);
      },
    },
  );
  assert.deepEqual(
    delivered.map((m) => m.subject),
    ["Relay incident detected", "Relay recovery observed"],
  );
  assert.ok(delivered.every((m) => m.to.address === name));
});
