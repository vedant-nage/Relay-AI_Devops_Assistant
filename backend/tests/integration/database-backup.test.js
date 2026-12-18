const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const {
  database,
  assertMongoRestoreReady,
} = require("../../src/storage/store");
const {
  createBackup,
  verifyBackup,
  restoreBackup,
  packMongoDocument,
  unpackMongo,
} = require("../../src/storage/backup");

test("SQLite backup and recovery preserve data, validate keys and never revive pending security operations", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "relay-backup-test-"));
  const cwd = process.cwd();
  process.chdir(work);
  try {
    const env = {
      VAULT_KEY: randomBytes(32).toString("hex"),
      BACKUP_KEY: randomBytes(32).toString("hex"),
      BACKUP_DIR: path.join(work, "backup"),
      BACKUP_RETENTION: "2",
    };
    const db = await database(env);
    const auth = db.scope("auth"),
      space = db.scope("user");
    await auth.add(
      "account",
      { user: { id: "user", name: "test@example.invalid" } },
      "account",
    );
    await auth.add("session", { authVersion: "old" }, "session");
    await auth.add("account-link", { action: "reset" }, "one-time-link");
    const secret = "sensitive-credential-not-in-backup-plaintext";
    await space.add(
      "link",
      {
        name: "demo",
        secret: db.seal({ token: secret }, "userlink"),
        writable: true,
      },
      "link",
    );
    await space.add("action", { until: Date.now() + 60000 }, "approval");
    await space.add(
      "workspace-member",
      { memberId: "other", role: "viewer" },
      "membership",
    );
    await space.add(
      "incident-email",
      { status: "pending", dueAt: 123 },
      "mail",
    );
    await space.add("incident-email", { status: "sent" }, "sent");
    await space.add(
      "incident-state",
      { outbox: [{ id: "mail1" }], open: true },
      "incident",
    );
    // The live SQLite connection remains open for the consistent native snapshot.
    const first = await createBackup(env);
    assert.equal(first.documents, 9);
    assert.equal(verifyBackup(first.file, env).documents, 9);
    assert.equal(
      fs.readFileSync(first.file).includes(Buffer.from(secret)),
      false,
    );
    assert.equal(
      fs.readFileSync(first.file).includes(Buffer.from("test@example.invalid")),
      false,
    );
    if (process.platform !== "win32")
      assert.equal(fs.statSync(first.file).mode & 0o777, 0o600);
    assert.throws(
      () =>
        verifyBackup(first.file, {
          ...env,
          BACKUP_KEY: randomBytes(32).toString("hex"),
        }),
      /authentication failed/,
    );
    await assert.rejects(
      restoreBackup(first.file, "wrong.db", {
        ...env,
        VAULT_KEY: randomBytes(32).toString("hex"),
      }),
      /original VAULT_KEY/,
    );
    assert.equal(fs.existsSync("wrong.db"), false);
    const bad = path.join(work, "tampered.relay-backup");
    const bytes = fs.readFileSync(first.file);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(bad, bytes);
    assert.throws(() => verifyBackup(bad, env), /authentication failed/);
    await assert.rejects(
      restoreBackup(bad, "tampered.db", env),
      /authentication failed/,
    );
    assert.equal(fs.existsSync("tampered.db"), false);
    await assert.rejects(
      createBackup({ ...env, VAULT_KEY: randomBytes(32).toString("hex") }),
      /cannot be decrypted/,
    );
    await assert.rejects(
      restoreBackup(first.file, "workspace.db", env),
      /already exists/,
    );
    fs.writeFileSync("blocked.db-wal", "guard");
    await assert.rejects(
      restoreBackup(first.file, "blocked.db", env),
      /already exists/,
    );
    const restored = await restoreBackup(first.file, "restored.db", env);
    assert.equal(restored.documents, 5);
    const copy = new DatabaseSync("restored.db", { readOnly: true });
    try {
      const get = (id) => {
        const row = copy.prepare("SELECT doc FROM docs WHERE id=?").get(id);
        return row && JSON.parse(row.doc);
      };
      assert.equal(get("account").user.name, "test@example.invalid");
      assert.equal(get("link").writable, false);
      assert.equal(db.open(get("link").secret, "userlink").token, secret);
      assert.equal(get("session"), undefined);
      assert.equal(get("one-time-link"), undefined);
      assert.equal(get("approval"), undefined);
      assert.equal(get("membership"), undefined);
      assert.equal(get("mail").status, "cancelled");
      assert.equal(get("mail").reason, "database-restored");
      assert.equal(get("sent").status, "sent");
      assert.deepEqual(get("incident").outbox, []);
    } finally {
      copy.close();
    }
    assert.equal((await auth.get("session", "session")).authVersion, "old");
    assert.equal((await space.get("link", "link")).writable, true);
    await db.close();
    fs.writeFileSync(
      path.join(env.BACKUP_DIR, "unrelated.relay-backup"),
      "keep",
    );
    await createBackup(env);
    await createBackup(env);
    const names = fs.readdirSync(env.BACKUP_DIR);
    assert.equal(names.filter((name) => name.startsWith("relay-")).length, 2);
    assert(names.includes("unrelated.relay-backup"));
    assert(!names.some((name) => name.startsWith(".relay-private-")));
  } finally {
    process.chdir(cwd);
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("Mongo logical document encoding preserves BSON dates and rejects duplicate or malformed records", async () => {
  const vault = randomBytes(32);
  const expireAt = new Date("2030-01-01T00:00:00Z");
  const row = {
    _id: "a",
    owner: "b",
    type: "session",
    rev: "c",
    time: Date.now(),
    expireAt,
  };
  const packed = packMongoDocument(row, vault);
  assert.deepEqual([...unpackMongo(packed, vault)], [row]);
  assert.throws(
    () => [...unpackMongo(Buffer.concat([packed, packed]), vault)],
    /Duplicate/,
  );
  assert.throws(
    () => [...unpackMongo(packed.subarray(0, -1), vault)],
    /Invalid MongoDB/,
  );
  const work = fs.mkdtempSync(
    path.join(os.tmpdir(), "relay-mongo-backup-test-"),
  );
  try {
    await assert.rejects(
      createBackup({
        VAULT_KEY: randomBytes(32).toString("hex"),
        BACKUP_KEY: randomBytes(32).toString("hex"),
        BACKUP_DIR: path.join(work, "backup"),
        MONGO_URL: "mongodb://127.0.0.1:1/relay",
      }),
      /Stop all Relay writers/,
    );
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("backup CLI captures committed SQLite WAL data and verifies/restores into a new file", () => {
  const { spawnSync } = require("node:child_process");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "relay-backup-cli-"));
  const cli = path.resolve(__dirname, "../../scripts/database-backup.js");
  const db = new DatabaseSync(path.join(work, "workspace.db"));
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE docs(id TEXT PRIMARY KEY,owner TEXT,type TEXT,time INTEGER,doc TEXT)",
    );
    const doc = {
      _id: "one",
      owner: "auth",
      type: "account",
      time: Date.now(),
      rev: "one",
      user: { id: "user", name: "wal@example.invalid" },
    };
    db.prepare("INSERT INTO docs VALUES(?,?,?,?,?)").run(
      doc._id,
      doc.owner,
      doc.type,
      doc.time,
      JSON.stringify(doc),
    );
    assert(fs.statSync(path.join(work, "workspace.db-wal")).size > 0);
    const env = {
      PATH: process.env.PATH,
      VAULT_KEY: randomBytes(32).toString("hex"),
      BACKUP_KEY: randomBytes(32).toString("hex"),
      BACKUP_DIR: path.join(work, "backups"),
    };
    const run = (...args) => {
      const result = spawnSync(process.execPath, [cli, ...args], {
        cwd: work,
        env,
        encoding: "utf8",
        timeout: 15000,
      });
      assert.equal(result.status, 0, result.stderr);
      assert(
        !result.stdout.includes(env.BACKUP_KEY) &&
          !result.stdout.includes(env.VAULT_KEY),
      );
      return JSON.parse(result.stdout);
    };
    const backup = run("create");
    assert.equal(backup.documents, 1);
    assert.equal(run("verify", backup.file).documents, 1);
    const restored = run("restore", backup.file, "restored.db");
    const copy = new DatabaseSync(restored.target, { readOnly: true });
    try {
      assert.deepEqual(
        JSON.parse(
          copy.prepare("SELECT doc FROM docs WHERE id=?").get("one").doc,
        ),
        doc,
      );
    } finally {
      copy.close();
    }
    const failed = spawnSync(
      process.execPath,
      [cli, "restore", backup.file, "restored.db"],
      { cwd: work, env, encoding: "utf8", timeout: 15000 },
    );
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /already exists/);
  } finally {
    db.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("Mongo startup refuses a restore target with an incomplete marker", async () => {
  const fixture = (exists, marker) => ({
    listCollections: () => ({ hasNext: async () => exists }),
    collection: () => ({ findOne: async () => marker }),
  });
  await assertMongoRestoreReady(fixture(false, null));
  await assertMongoRestoreReady(fixture(true, { status: "complete" }));
  await assert.rejects(
    assertMongoRestoreReady(fixture(true, null)),
    /incomplete/,
  );
  await assert.rejects(
    assertMongoRestoreReady(fixture(true, { status: "in-progress" })),
    /incomplete/,
  );
});
