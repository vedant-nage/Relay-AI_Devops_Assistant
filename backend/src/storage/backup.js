const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync, backup: sqliteBackup } = require("node:sqlite");
const { BSON, MongoClient } = require("mongodb");
const { assertMongoRestoreReady } = require("./store");

const MAGIC = Buffer.from("RELAY-BACKUP\x01");
const MAX_BYTES = 64 * 1024 * 1024;
const MAX_META = 4096;
const BACKUP_NAME = /^relay-\d{8}T\d{9}Z-[a-f0-9-]{36}\.relay-backup$/;

class BackupError extends Error {}
function requireSafe(ok, message) {
  if (!ok) throw new BackupError(message);
}
function key(value, name) {
  requireSafe(
    typeof value === "string" && /^[a-fA-F0-9]{64}$/.test(value),
    name + " must be a 32-byte hex key.",
  );
  return Buffer.from(value, "hex");
}
function keys(env) {
  requireSafe(env.MEMORY !== "true", "In-memory databases are not backed up.");
  const backup = key(env.BACKUP_KEY, "BACKUP_KEY");
  let vaultValue = env.VAULT_KEY;
  if (
    !vaultValue &&
    !env.MONGO_URL &&
    !env.MONGO_RESTORE_URL &&
    !env.PUBLIC_ORIGIN
  ) {
    requireSafe(fs.existsSync(".vault-key"), "Supply the original VAULT_KEY.");
    vaultValue = fs.readFileSync(".vault-key", "utf8").trim();
  }
  const vault = key(vaultValue, "VAULT_KEY");
  requireSafe(!vault.equals(backup), "BACKUP_KEY must differ from VAULT_KEY.");
  return { backup, vault };
}
function vaultFingerprint(vault) {
  return crypto
    .createHmac("sha256", vault)
    .update("relay-backup-vault-v1")
    .digest("hex");
}
function metadata(kind, vault, sourceName, count) {
  return {
    version: 1,
    kind,
    created: new Date().toISOString(),
    sourceName,
    count,
    vaultFingerprint: vaultFingerprint(vault),
  };
}
function encrypt(meta, payload, backupKey) {
  requireSafe(
    payload.length <= MAX_BYTES,
    "Backup exceeds the 64 MiB database limit.",
  );
  const metaBytes = Buffer.from(JSON.stringify(meta));
  requireSafe(metaBytes.length <= MAX_META, "Invalid backup metadata.");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(metaBytes.length);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", backupKey, iv);
  cipher.setAAD(MAGIC);
  return Buffer.concat([
    MAGIC,
    iv,
    cipher.update(len),
    cipher.update(metaBytes),
    cipher.update(payload),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
function decrypt(file, keyset) {
  const stats = fs.lstatSync(file);
  requireSafe(
    stats.isFile() && stats.size <= MAX_BYTES + MAX_META + 100,
    "Invalid or oversized backup file.",
  );
  // Open the selected file only after rejecting symbolic links, and bound the
  // size again on the opened descriptor.
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0),
  );
  let bytes;
  try {
    const opened = fs.fstatSync(fd);
    requireSafe(
      opened.isFile() && opened.size <= MAX_BYTES + MAX_META + 100,
      "Invalid or oversized backup file.",
    );
    bytes = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      const n = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      if (!n) throw new BackupError("Backup file changed during reading.");
      offset += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  requireSafe(
    bytes.subarray(0, MAGIC.length).equals(MAGIC) &&
      bytes.length >= MAGIC.length + 12 + 16 + 4,
    "Invalid backup format.",
  );
  let plaintext;
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      keyset.backup,
      bytes.subarray(MAGIC.length, MAGIC.length + 12),
    );
    decipher.setAAD(MAGIC);
    decipher.setAuthTag(bytes.subarray(-16));
    plaintext = Buffer.concat([
      decipher.update(bytes.subarray(MAGIC.length + 12, -16)),
      decipher.final(),
    ]);
  } catch {
    throw new BackupError(
      "Backup authentication failed: wrong key or damaged file.",
    );
  }
  requireSafe(plaintext.length >= 4, "Invalid backup payload.");
  const len = plaintext.readUInt32BE(0);
  requireSafe(
    len <= MAX_META && len + 4 <= plaintext.length,
    "Invalid backup metadata.",
  );
  let meta;
  try {
    meta = JSON.parse(plaintext.subarray(4, 4 + len));
  } catch {
    throw new BackupError("Invalid backup metadata.");
  }
  requireSafe(
    meta?.version === 1 &&
      ["sqlite", "mongo"].includes(meta.kind) &&
      typeof meta.sourceName === "string" &&
      typeof meta.created === "string" &&
      Number.isFinite(Date.parse(meta.created)) &&
      Number.isSafeInteger(meta.count) &&
      meta.count >= 0 &&
      typeof meta.vaultFingerprint === "string" &&
      /^[a-f0-9]{64}$/.test(meta.vaultFingerprint),
    "Invalid backup metadata.",
  );
  requireSafe(
    crypto.timingSafeEqual(
      Buffer.from(meta.vaultFingerprint, "hex"),
      Buffer.from(vaultFingerprint(keyset.vault), "hex"),
    ),
    "Supply the original VAULT_KEY used to encrypt infrastructure credentials.",
  );
  const payload = plaintext.subarray(4 + len);
  requireSafe(
    payload.length <= MAX_BYTES,
    "Backup exceeds the database limit.",
  );
  return { meta, payload };
}
function assertDocument(doc, vault) {
  requireSafe(
    doc &&
      typeof doc._id === "string" &&
      typeof doc.owner === "string" &&
      typeof doc.type === "string" &&
      typeof doc.rev === "string" &&
      Number.isSafeInteger(doc.time),
    "Invalid workspace document.",
  );
  if (doc.type === "link" && doc.secret != null) {
    // Validate existing encrypted connection credentials with the source key;
    // only the authenticated encrypted data remain in the backup.
    try {
      requireSafe(
        typeof doc.secret === "string",
        "Invalid encrypted credential.",
      );
      const b = Buffer.from(doc.secret, "base64");
      requireSafe(b.length >= 28, "Invalid encrypted credential.");
      const cipher = crypto.createDecipheriv(
        "aes-256-gcm",
        vault,
        b.subarray(0, 12),
      );
      cipher.setAAD(Buffer.from(doc.owner + doc._id));
      cipher.setAuthTag(b.subarray(-16));
      JSON.parse(
        Buffer.concat([
          cipher.update(b.subarray(12, -16)),
          cipher.final(),
        ]).toString(),
      );
    } catch {
      throw new BackupError(
        "Existing credentials cannot be decrypted with this VAULT_KEY; backup or restore refused.",
      );
    }
  }
}
function sanitizeRestoredDocument(doc, now = Date.now()) {
  // A backup may predate a logout, password reset, approved action or delivery.
  // Restoring those transient records could reactivate revoked sessions or send
  // duplicate mail. Preserve durable account, link and incident history only.
  if (
    [
      "session",
      "account-link",
      "action",
      "workspace-member",
      "connector-session",
      "monitor-status",
      "monitor-cursor",
      "backup-schedule",
    ].includes(doc.type)
  )
    return null;
  if (doc.type === "incident-state" && doc.connectionEvent === true)
    return null;
  if (
    ["incident-state", "website-monitor"].includes(doc.type) &&
    Array.isArray(doc.outbox) &&
    doc.outbox.length
  )
    return { ...doc, outbox: [], rev: crypto.randomUUID() };
  if (
    doc.type === "incident-email" &&
    ["pending", "retrying", "sending"].includes(doc.status)
  ) {
    const next = {
      ...doc,
      status: "cancelled",
      dueAt: null,
      finishedAt: now,
      reason: "database-restored",
      rev: crypto.randomUUID(),
    };
    delete next.claimToken;
    return next;
  }
  if (doc.type === "link" && doc.writable === true)
    return { ...doc, writable: false, rev: crypto.randomUUID() };
  return doc;
}
function tempDir(parent = os.tmpdir()) {
  const dir = fs.mkdtempSync(path.join(parent, ".relay-private-"));
  fs.chmodSync(dir, 0o700);
  return dir;
}
function inspectSqlite(file, vault, sanitize = false) {
  const db = new DatabaseSync(file, { readOnly: !sanitize });
  try {
    const check = db.prepare("PRAGMA integrity_check").all();
    requireSafe(
      check.length === 1 && Object.values(check[0])[0] === "ok",
      "SQLite integrity check failed.",
    );
    requireSafe(
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='docs'",
        )
        .get(),
      "Missing workspace table.",
    );
    let count = 0;
    const rows = db.prepare("SELECT id,owner,type,time,doc FROM docs");
    for (const row of rows.iterate()) {
      const doc = JSON.parse(row.doc);
      assertDocument(doc, vault);
      requireSafe(
        doc._id === row.id &&
          doc.owner === row.owner &&
          doc.type === row.type &&
          doc.time === row.time,
        "Workspace document index mismatch.",
      );
      count++;
    }
    if (sanitize) {
      // Use a transaction to make cleanup atomic, then consolidate SQLite pages.
      db.exec("PRAGMA temp_store=MEMORY; BEGIN IMMEDIATE");
      try {
        const remove = db.prepare("DELETE FROM docs WHERE id=?");
        const update = db.prepare("UPDATE docs SET doc=? WHERE id=?");
        // Iterate without mutating the cursor's current table in place.
        const changes = [];
        for (const row of rows.iterate()) {
          const doc = JSON.parse(row.doc);
          const next = sanitizeRestoredDocument(doc);
          if (next !== doc) changes.push([row.id, next]);
        }
        for (const [id, next] of changes) {
          if (!next) remove.run(id);
          else update.run(JSON.stringify(next), id);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      db.exec("PRAGMA journal_mode=DELETE; VACUUM;");
      const restoredCheck = db.prepare("PRAGMA integrity_check").all();
      requireSafe(
        restoredCheck.length === 1 &&
          Object.values(restoredCheck[0])[0] === "ok",
        "Restored SQLite integrity check failed.",
      );
      return {
        count,
        restored: db.prepare("SELECT COUNT(*) AS n FROM docs").get().n,
      };
    }
    return { count };
  } finally {
    db.close();
  }
}
async function sqliteSnapshot(source, vault, parent) {
  requireSafe(
    fs.lstatSync(source).isFile(),
    "SQLite source must be an existing regular database file.",
  );
  const dir = tempDir(parent);
  const file = path.join(dir, "snapshot.db");
  try {
    const db = new DatabaseSync(source, { readOnly: true });
    try {
      const size = Object.values(db.prepare("PRAGMA page_size").get())[0];
      const pages = Object.values(db.prepare("PRAGMA page_count").get())[0];
      requireSafe(
        size * pages <= MAX_BYTES,
        "Database exceeds the 64 MiB backup limit.",
      );
      await sqliteBackup(db, file, {
        rate: 128,
        progress: ({ totalPages }) =>
          requireSafe(
            totalPages * size <= MAX_BYTES,
            "Database exceeds the 64 MiB backup limit.",
          ),
      });
    } finally {
      db.close();
    }
    fs.chmodSync(file, 0o600);
    const { count } = inspectSqlite(file, vault);
    requireSafe(
      fs.statSync(file).size <= MAX_BYTES,
      "Database exceeds the 64 MiB backup limit.",
    );
    return {
      meta: metadata("sqlite", vault, path.basename(source), count),
      payload: fs.readFileSync(file),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
function packMongoDocument(doc, vault) {
  assertDocument(doc, vault);
  return BSON.serialize(doc);
}
function* unpackMongo(payload, vault) {
  let offset = 0;
  const ids = new Set();
  while (offset < payload.length) {
    requireSafe(
      payload.length - offset >= 5,
      "Invalid MongoDB backup document.",
    );
    const size = payload.readInt32LE(offset);
    requireSafe(
      size >= 5 && size <= payload.length - offset,
      "Invalid MongoDB backup document.",
    );
    const doc = BSON.deserialize(payload.subarray(offset, offset + size));
    assertDocument(doc, vault);
    requireSafe(!ids.has(doc._id), "Duplicate workspace document.");
    ids.add(doc._id);
    yield doc;
    offset += size;
  }
}
async function mongoSnapshot(
  uri,
  vault,
  writersStopped,
  onlineSnapshot = false,
) {
  requireSafe(
    writersStopped || onlineSnapshot,
    "Stop all Relay writers before a MongoDB backup and confirm --writers-stopped.",
  );
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 30000,
  });
  let session;
  try {
    await client.connect();
    const db = client.db();
    await assertMongoRestoreReady(db);
    if (onlineSnapshot) {
      const hello = await db.command({ hello: 1 });
      requireSafe(
        (hello.setName || hello.msg === "isdbgrid") &&
          hello.maxWireVersion >= 13,
        "Online backups require MongoDB 5+ replica set or sharded cluster.",
      );
      session = client.startSession({ snapshot: true });
    }
    requireSafe(
      (
        await db
          .listCollections({ name: "workspace" }, { nameOnly: true })
          .toArray()
      ).length === 1,
      "MongoDB workspace collection is missing.",
    );
    const parts = [];
    let total = 0,
      count = 0;
    for await (const doc of db
      .collection("workspace")
      .find({}, { batchSize: 100, ...(session ? { session } : {}) })
      .sort({ _id: 1 })) {
      const item = packMongoDocument(doc, vault);
      total += item.length;
      requireSafe(
        total <= MAX_BYTES,
        "Database exceeds the 64 MiB backup limit.",
      );
      parts.push(item);
      count++;
    }
    return {
      meta: metadata("mongo", vault, db.databaseName, count),
      payload: Buffer.concat(parts, total),
    };
  } finally {
    try {
      await session?.endSession();
    } finally {
      await client.close();
    }
  }
}
function backupDir(env) {
  const dir = path.resolve(env.BACKUP_DIR || "backups");
  fs.mkdirSync(dir, { mode: 0o700, recursive: true });
  const stats = fs.lstatSync(dir);
  requireSafe(
    stats.isDirectory() &&
      (process.platform === "win32" || !(stats.mode & 0o077)),
    "BACKUP_DIR must be a private (0700) non-symlink directory.",
  );
  return dir;
}
function retentionCount(env) {
  const value = env.BACKUP_RETENTION || "7";
  requireSafe(
    /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 100,
    "BACKUP_RETENTION must be between 1 and 100.",
  );
  return Number(value);
}
function syncDir(dir) {
  if (process.platform === "win32") return;
  const fd = fs.openSync(dir, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function writePrivate(file, bytes) {
  const fd = fs.openSync(file, "wx", 0o600);
  try {
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function publish(temp, final) {
  // Hard-link publication is atomic and fails if the destination exists.
  fs.linkSync(temp, final);
  syncDir(path.dirname(final));
}
function rotate(dir, retain) {
  const candidates = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((v) => v.isFile() && BACKUP_NAME.test(v.name))
    .map((v) => v.name)
    .sort()
    .reverse();
  for (const name of candidates.slice(retain))
    fs.unlinkSync(path.join(dir, name));
  syncDir(dir);
}
async function createBackup(
  env,
  { writersStopped = false, onlineSnapshot = false } = {},
) {
  const keyset = keys(env);
  const retain = retentionCount(env);
  const dir = backupDir(env);
  const { meta, payload } = env.MONGO_URL
    ? await mongoSnapshot(
        env.MONGO_URL,
        keyset.vault,
        writersStopped,
        onlineSnapshot,
      )
    : await sqliteSnapshot(
        path.resolve(env.SQLITE_PATH || "workspace.db"),
        keyset.vault,
        dir,
      );
  const stamp = new Date().toISOString().replace(/[-:.]/g, "");
  const file = path.join(
    dir,
    "relay-" + stamp + "-" + crypto.randomUUID() + ".relay-backup",
  );
  const tmp = tempDir(dir);
  try {
    const encrypted = path.join(tmp, "encrypted");
    writePrivate(encrypted, encrypt(meta, payload, keyset.backup));
    // Check authentication, source key and metadata before publishing and
    // rotating the last known backups.
    const check = decrypt(encrypted, keyset);
    requireSafe(
      check.meta.count === meta.count && check.payload.equals(payload),
      "Backup verification failed.",
    );
    publish(encrypted, file);
    rotate(dir, retain);
    return { file, kind: meta.kind, documents: meta.count };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function validateMongo(meta, payload, vault) {
  let count = 0;
  for (const _doc of unpackMongo(payload, vault)) count++;
  requireSafe(count === meta.count, "MongoDB backup document count mismatch.");
}
function verifyBackup(file, env) {
  const keyset = keys(env);
  const { meta, payload } = decrypt(file, keyset);
  if (meta.kind === "sqlite") {
    const dir = tempDir();
    try {
      const staging = path.join(dir, "verify.db");
      writePrivate(staging, payload);
      requireSafe(
        inspectSqlite(staging, keyset.vault).count === meta.count,
        "SQLite backup document count mismatch.",
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } else validateMongo(meta, payload, keyset.vault);
  return { kind: meta.kind, documents: meta.count, created: meta.created };
}
function pathEntryExists(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}
function restoreSqlite(meta, payload, vault, target) {
  const final = path.resolve(target);
  for (const suffix of ["", "-wal", "-shm", "-journal"])
    requireSafe(
      !pathEntryExists(final + suffix),
      "Restore target or its SQLite sidecar already exists; choose a new path.",
    );
  const dir = tempDir(path.dirname(final));
  try {
    const staging = path.join(dir, "restore.db");
    writePrivate(staging, payload);
    const result = inspectSqlite(staging, vault, true);
    requireSafe(
      result.count === meta.count,
      "SQLite backup document count mismatch.",
    );
    const fd = fs.openSync(staging, "r+");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    for (const suffix of ["-wal", "-shm", "-journal"])
      requireSafe(
        !pathEntryExists(final + suffix),
        "Restore target has unexpected SQLite sidecars.",
      );
    publish(staging, final);
    return { target: final, documents: result.restored, kind: "sqlite" };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function restoreMongo(meta, payload, vault, target, uri, writersStopped) {
  requireSafe(
    writersStopped,
    "Keep the MongoDB restore target offline and confirm --writers-stopped.",
  );
  requireSafe(
    uri &&
      target !== meta.sourceName &&
      /^[a-zA-Z][a-zA-Z0-9_-]{0,62}$/.test(target) &&
      !["admin", "local", "config", "test"].includes(target),
    "Supply MONGO_RESTORE_URL and a new dedicated target database name, different from the source.",
  );
  validateMongo(meta, payload, vault);
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 30000,
  });
  try {
    await client.connect();
    const db = client.db();
    requireSafe(
      db.databaseName === target &&
        (await db.listCollections({}, { nameOnly: true }).toArray()).length ===
          0,
      "Restore target must match the URL's database and have no existing collections.",
    );
    // createCollection fails if another restore has already claimed this name.
    // Never drop/overwrite on failure; keep an incomplete target offline.
    // A unique marker atomically claims a fresh database even if two
    // operators both observed an empty target just before starting.
    const lock = db.collection("relay_restore_lock");
    await lock.insertOne(
      { _id: "restore", startedAt: new Date(), status: "in-progress" },
      { writeConcern: { w: "majority" } },
    );
    const names = (
      await db.listCollections({}, { nameOnly: true }).toArray()
    ).map((item) => item.name);
    requireSafe(
      names.length === 1 && names[0] === "relay_restore_lock",
      "Another writer created a target collection; keep the target offline.",
    );
    const col = await db.createCollection("workspace", {
      writeConcern: { w: "majority" },
    });
    let batch = [],
      count = 0;
    for (const doc of unpackMongo(payload, vault)) {
      const next = sanitizeRestoredDocument(doc);
      if (!next) continue;
      batch.push(next);
      count++;
      if (batch.length === 100) {
        await col.insertMany(batch, {
          ordered: true,
          writeConcern: { w: "majority" },
        });
        batch = [];
      }
    }
    if (batch.length)
      await col.insertMany(batch, {
        ordered: true,
        writeConcern: { w: "majority" },
      });
    requireSafe(
      (await col.countDocuments()) === count,
      "MongoDB restore count mismatch. Keep the partial target offline.",
    );
    await col.createIndex({ owner: 1, type: 1, time: -1 });
    await col.createIndex({ owner: 1, type: 1, _id: 1 });
    await col.createIndex({ type: 1, dueAt: 1, _id: 1 });
    // TTL deletion may begin immediately; expired transient rows need not return.
    await col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
    await lock.updateOne(
      { _id: "restore" },
      { $set: { status: "complete", finishedAt: new Date() } },
      { writeConcern: { w: "majority" } },
    );
    return { target, documents: count, kind: "mongo" };
  } finally {
    await client.close();
  }
}
async function restoreBackup(
  file,
  target,
  env,
  { writersStopped = false } = {},
) {
  requireSafe(
    typeof target === "string" && target.length > 0,
    "Choose a new restore target.",
  );
  const keyset = keys(env);
  const { meta, payload } = decrypt(file, keyset);
  if (meta.kind === "sqlite")
    return restoreSqlite(meta, payload, keyset.vault, target);
  return restoreMongo(
    meta,
    payload,
    keyset.vault,
    target,
    env.MONGO_RESTORE_URL,
    writersStopped,
  );
}
module.exports = {
  BackupError,
  createBackup,
  verifyBackup,
  restoreBackup,
  packMongoDocument,
  unpackMongo,
  sanitizeRestoredDocument,
  MAX_BYTES,
};
