// Disposable internal Docker network only. No external model or production data.
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { createRetrieval } = require("../src/incidents/retrieval");
async function main() {
  const env = {
    QDRANT_URL: process.env.QDRANT_URL,
    QDRANT_API_KEY: process.env.QDRANT_API_KEY,
  };
  assert.equal(env.QDRANT_URL, "http://qdrant:6333");
  assert.ok(env.QDRANT_API_KEY);
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(env.QDRANT_URL + "/readyz", {
        signal: AbortSignal.timeout(1000),
        headers: { "api-key": env.QDRANT_API_KEY },
      });
      if (res.ok) break;
    } catch {}
    if (i === 29) throw Error("Disposable Qdrant not ready");
    await delay(1000);
  }
  const retrieve = createRetrieval(env);
  const a = { _id: "fixture-link-a", rev: "one" },
    b = { _id: "fixture-link-b", rev: "one" };
  const e = {
    id: randomUUID(),
    kind: "error",
    label: "Diagnostic error observed",
    signals: ["Memory pressure"],
    at: Date.now(),
  };
  const other = { ...e, id: randomUUID() };
  assert.equal(
    (await retrieve("owner-b", b, [other], "memory pressure")).source,
    "qdrant-local-lexical",
  );
  const first = await retrieve("owner-a", a, [e], "memory pressure");
  assert.equal(first.source, "qdrant-local-lexical");
  assert.deepEqual(
    first.matches.map((x) => x.id),
    [e.id],
  );
  const restarted = await createRetrieval(env)(
    "owner-a",
    a,
    [e],
    "memory pressure",
  );
  assert.equal(restarted.source, "qdrant-local-lexical");
  assert.deepEqual(
    restarted.matches.map((x) => x.id),
    [e.id],
  );
  console.log(
    "Disposable Qdrant retrieval, tenant filtering and client restart smoke passed.",
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
