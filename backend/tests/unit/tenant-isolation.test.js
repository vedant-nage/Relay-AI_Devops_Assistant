const { test } = require("node:test");
const assert = require("node:assert/strict");
const { database } = require("../../src/storage/store");

test("tenant store rejects foreign rows, identity mutation and query operators", async (t) => {
  const db = await database({ MEMORY: "true" });
  t.after(() => db.close());
  const a = db.scope("a"),
    b = db.scope("b");
  const row = await a.add(
    "link",
    { owner: "b", type: "account", _id: "other", secret: "a-only" },
    "link-a",
  );
  assert.equal(row.owner, "a");
  assert.equal(row.type, "link");
  assert.equal(row._id, "link-a");
  assert.equal(await b.get("link", row._id), undefined);
  assert.equal(await b.remove("link", row._id), undefined);
  assert.equal(await b.update(row, { secret: "stolen" }), 0);
  for (const field of ["owner", "type", "_id", "time", "rev"])
    await assert.rejects(a.update(row, { [field]: "changed" }), /immutable/);
  for (const method of ["get", "remove"])
    assert.throws(() => a[method]("link", { $ne: "" }), /identity/);
  assert.throws(() => db.scope({ $ne: "" }), /identity/);
  assert.throws(() => a.all({ $ne: "" }), /identity/);
  assert.throws(() => a.page("link", { $gt: "" }), /identity/);
  assert.equal(
    await a.update({ ...row, secret: "forged" }, { name: "updated" }),
    1,
  );
  assert.equal((await a.get("link", row._id)).secret, "a-only");
  assert.equal(await a.update(row, { name: "stale" }), 0);
  assert.deepEqual(await b.all("link"), []);
  assert.deepEqual(await b.page("link"), []);
});

test("connector ciphertext cannot be transplanted across owners even for the same link identity", async (t) => {
  const db = await database({ MEMORY: "true" });
  t.after(() => db.close());
  const sealed = db.seal({ token: "synthetic-token" }, "tenant-a" + "link");
  assert.throws(() => db.open(sealed, "tenant-b" + "link"));
  assert.throws(() => db.open(sealed, "tenant-a" + "other-link"));
  assert.equal(db.open(sealed, "tenant-a" + "link").token, "synthetic-token");
});
