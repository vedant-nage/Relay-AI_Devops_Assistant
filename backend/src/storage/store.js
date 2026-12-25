const crypto = require("node:crypto");
const fs = require("node:fs");
const uuid = crypto.randomUUID;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
// A failed or interrupted MongoDB recovery must not be opened for service.
async function assertMongoRestoreReady(db) {
  const exists = await db
    .listCollections({ name: "relay_restore_lock" }, { nameOnly: true })
    .hasNext();
  if (!exists) return;
  const lock = await db
    .collection("relay_restore_lock")
    .findOne({ _id: "restore" });
  if (lock?.status !== "complete")
    throw Error("MongoDB recovery is incomplete");
}
async function database(env) {
  let key = env.VAULT_KEY;
  if (!key) {
    if (env.MONGO_URL || env.PUBLIC_ORIGIN)
      throw Error("Set VAULT_KEY to 32 random bytes in hex");
    if (env.MEMORY === "true") key = crypto.randomBytes(32).toString("hex");
    else {
      if (!fs.existsSync(".vault-key"))
        fs.writeFileSync(".vault-key", crypto.randomBytes(32).toString("hex"), {
          mode: 0o600,
          flag: "wx",
        });
      fs.chmodSync(".vault-key", 0o600);
      key = fs.readFileSync(".vault-key", "utf8").trim();
    }
  }
  if (!/^[a-f0-9]{64}$/i.test(key)) throw Error("Invalid vault key");
  const k = Buffer.from(key, "hex");
  function seal(v, aad) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv("aes-256-gcm", k, iv);
    c.setAAD(Buffer.from(aad));
    return Buffer.concat([
      iv,
      c.update(JSON.stringify(v)),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64");
  }
  function open(s, aad) {
    const b = Buffer.from(s, "base64"),
      c = crypto.createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    c.setAAD(Buffer.from(aad));
    c.setAuthTag(b.subarray(-16));
    return JSON.parse(
      Buffer.concat([c.update(b.subarray(12, -16)), c.final()]).toString(),
    );
  }
  let insert,
    read,
    list,
    page,
    take,
    replace,
    close,
    stagedAlerts,
    dueAlerts,
    membershipsFor;
  if (env.MONGO_URL) {
    const { MongoClient } = require("mongodb"),
      client = new MongoClient(env.MONGO_URL, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        timeoutMS: 15000,
      });
    try {
      await client.connect();
    } catch (error) {
      await client.close();
      throw error;
    }
    const mongo = client.db();
    const col = mongo.collection("workspace");
    try {
      await assertMongoRestoreReady(mongo);
      await col.createIndex({ owner: 1, type: 1, time: -1 });
      await col.createIndex({ owner: 1, type: 1, _id: 1 });
      await col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 });
      await col.createIndex({ type: 1, dueAt: 1, _id: 1 });
      await col.createIndex({ type: 1, memberId: 1 });
    } catch (error) {
      await client.close();
      throw error;
    }
    membershipsFor = (id) =>
      col.find({ type: "workspace-member", memberId: id }).limit(100).toArray();
    stagedAlerts = (n) =>
      col
        .find({
          type: { $in: ["incident-state", "website-monitor"] },
          "outbox.0": { $exists: true },
        })
        .sort({ _id: 1 })
        .limit(n)
        .toArray();
    dueAlerts = (now, n) =>
      col
        .find({
          type: "incident-email",
          status: { $in: ["pending", "retrying", "sending"] },
          dueAt: { $lte: now },
        })
        .sort({ dueAt: 1, _id: 1 })
        .limit(n)
        .toArray();
    insert = (x) => col.insertOne(x);
    read = (q) => col.findOne(q);
    list = (owner, type, n) =>
      col.find({ owner, type }).sort({ time: -1 }).limit(n).toArray();
    page = (owner, type, after, n) =>
      col
        .find({ owner, type, _id: { $gt: after } })
        .sort({ _id: 1 })
        .limit(n)
        .toArray();
    take = (q) => col.findOneAndDelete(q);
    replace = async (q, x) => (await col.replaceOne(q, x)).matchedCount;
    close = () => client.close();
  } else {
    const { DatabaseSync } = require("node:sqlite");
    if (env.MEMORY !== "true") {
      fs.closeSync(fs.openSync("workspace.db", "a", 0o600));
      fs.chmodSync("workspace.db", 0o600);
    }
    const db = new DatabaseSync(
      env.MEMORY === "true" ? ":memory:" : "workspace.db",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY,owner TEXT,type TEXT,time INTEGER,doc TEXT);CREATE INDEX IF NOT EXISTS docs_by_user ON docs(owner,type,time)",
    );
    db.exec(
      "CREATE INDEX IF NOT EXISTS docs_by_scope_id ON docs(owner,type,id)",
    );
    // Database-level defense in depth for SQLite: indexed tenant identity and
    // the serialized row must agree, and ownership cannot be reassigned.
    db.exec(`
      CREATE TRIGGER IF NOT EXISTS docs_identity_insert BEFORE INSERT ON docs
      WHEN NEW.id IS NULL OR NEW.owner IS NULL OR NEW.type IS NULL OR NEW.time IS NULL
        OR json_extract(NEW.doc,'$._id') IS NOT NEW.id
        OR json_extract(NEW.doc,'$.owner') IS NOT NEW.owner
        OR json_extract(NEW.doc,'$.type') IS NOT NEW.type
        OR json_extract(NEW.doc,'$.time') IS NOT NEW.time
      BEGIN SELECT RAISE(ABORT, 'Inconsistent document identity'); END;
      CREATE TRIGGER IF NOT EXISTS docs_identity_update BEFORE UPDATE ON docs
      WHEN NEW.id IS NOT OLD.id OR NEW.owner IS NOT OLD.owner
        OR NEW.type IS NOT OLD.type OR NEW.time IS NOT OLD.time
        OR json_extract(NEW.doc,'$._id') IS NOT NEW.id
        OR json_extract(NEW.doc,'$.owner') IS NOT NEW.owner
        OR json_extract(NEW.doc,'$.type') IS NOT NEW.type
        OR json_extract(NEW.doc,'$.time') IS NOT NEW.time
      BEGIN SELECT RAISE(ABORT, 'Immutable document identity'); END;
    `);
    function purge() {
      db.exec(
        "DELETE FROM docs WHERE json_extract(doc,'$.expireAt') IS NOT NULL AND json_extract(doc,'$.expireAt') < strftime('%Y-%m-%dT%H:%M:%fZ','now')",
      );
    }
    purge();
    const cleaner = setInterval(purge, 3600000);
    cleaner.unref();
    const unpack = (x) => {
      if (!x) return x;
      const row = JSON.parse(x.doc);
      if (
        row._id !== x.id ||
        row.owner !== x.owner ||
        row.type !== x.type ||
        row.time !== x.time
      )
        throw Error("Inconsistent document identity");
      return row;
    };
    db.exec(
      "CREATE INDEX IF NOT EXISTS docs_alert_due ON docs(type,json_extract(doc,'$.dueAt'),id)",
    );
    db.exec(
      "CREATE INDEX IF NOT EXISTS docs_membership ON docs(type,json_extract(doc,'$.memberId'))",
    );
    membershipsFor = (id) =>
      db
        .prepare(
          "SELECT id,owner,type,time,doc FROM docs WHERE type='workspace-member' AND json_extract(doc,'$.memberId')=? LIMIT 100",
        )
        .all(id)
        .map(unpack);
    stagedAlerts = (n) =>
      db
        .prepare(
          "SELECT id,owner,type,time,doc FROM docs WHERE type IN ('incident-state','website-monitor') AND json_array_length(doc,'$.outbox')>0 ORDER BY id LIMIT ?",
        )
        .all(n)
        .map(unpack);
    dueAlerts = (now, n) =>
      db
        .prepare(
          "SELECT id,owner,type,time,doc FROM docs WHERE type='incident-email' AND json_extract(doc,'$.status') IN ('pending','retrying','sending') AND json_extract(doc,'$.dueAt')<=? ORDER BY json_extract(doc,'$.dueAt'),id LIMIT ?",
        )
        .all(now, n)
        .map(unpack);
    insert = (x) =>
      db
        .prepare("INSERT INTO docs VALUES(?,?,?,?,?)")
        .run(x._id, x.owner, x.type, x.time, JSON.stringify(x));
    read = (q) =>
      unpack(
        db
          .prepare(
            "SELECT id,owner,type,time,doc FROM docs WHERE id=? AND owner=? AND type=?",
          )
          .get(q._id, q.owner, q.type),
      );
    list = (owner, type, n) =>
      db
        .prepare(
          "SELECT id,owner,type,time,doc FROM docs WHERE owner=? AND type=? ORDER BY time DESC,rowid DESC LIMIT ?",
        )
        .all(owner, type, n)
        .map(unpack);
    page = (owner, type, after, n) =>
      db
        .prepare(
          "SELECT id,owner,type,time,doc FROM docs WHERE owner=? AND type=? AND id>? ORDER BY id LIMIT ?",
        )
        .all(owner, type, after, n)
        .map(unpack);
    take = (q) =>
      unpack(
        db
          .prepare(
            "DELETE FROM docs WHERE id=? AND owner=? AND type=? AND (? IS NULL OR json_extract(doc,'$.rev')=?) RETURNING id,owner,type,time,doc",
          )
          .get(q._id, q.owner, q.type, q.rev ?? null, q.rev ?? null),
      );
    replace = (q, x) =>
      db
        .prepare(
          "UPDATE docs SET doc=? WHERE id=? AND owner=? AND type=? AND json_extract(doc,'$.rev')=?",
        )
        .run(JSON.stringify(x), q._id, q.owner, q.type, q.rev).changes;
    close = () => {
      clearInterval(cleaner);
      db.close();
    };
  }
  const identity = (value) => {
    if (typeof value !== "string" || !value)
      throw Error("Invalid document identity");
    return value;
  };
  const scope = (owner) => {
    identity(owner);
    return {
      add: async (type, data, id = uuid(), ttl = 0) => {
        const row = {
          ...data,
          _id: identity(id),
          owner,
          type: identity(type),
          time: Date.now(),
          rev: uuid(),
        };
        if (ttl) row.expireAt = new Date(row.time + ttl);
        await insert(row);
        return row;
      },
      get: (type, id) =>
        read({ _id: identity(id), owner, type: identity(type) }),
      all: (type, n = 80) => list(owner, identity(type), n),
      page: (type, after = "", n = 10) =>
        page(owner, identity(type), after === "" ? "" : identity(after), n),
      remove: (type, id) =>
        take({ _id: identity(id), owner, type: identity(type) }),
      removeIf: (row) =>
        row?.owner === owner
          ? take({
              _id: identity(row._id),
              owner,
              type: identity(row.type),
              rev: identity(row.rev),
            })
          : null,
      update: async (row, patch) => {
        if (row?.owner !== owner) return 0;
        if (
          Object.keys(patch).some((k) =>
            ["owner", "type", "_id", "time", "rev"].includes(k),
          )
        )
          throw Error("Document identity is immutable");
        const q = {
          _id: identity(row._id),
          owner,
          type: identity(row.type),
          rev: identity(row.rev),
        };
        // Never replace using caller-supplied row contents.
        const current = await read(q);
        if (!current || current.rev !== q.rev) return 0;
        return replace(q, { ...current, ...patch, rev: uuid() });
      },
    };
  };
  return {
    scope,
    seal,
    open,
    close,
    stagedAlerts,
    dueAlerts,
    membershipsFor: (id) => membershipsFor(identity(id)),
  };
}
module.exports = { database, hash, uuid, assertMongoRestoreReady };
