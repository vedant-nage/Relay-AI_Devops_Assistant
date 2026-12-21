const { createHash } = require("node:crypto");
const { ensure } = require("../utils/ensure");
const SIZE = 256;
// Local feature-hashing embeddings: no model, network, secret text or downloads.
// Lexical similarity, not neural semantic similarity.
function embed(text) {
  const v = Array(SIZE).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9]{2,}/g) || []) {
    const h = createHash("sha256").update(word).digest();
    v[h.readUInt16BE(0) % SIZE] += h[2] % 2 ? 1 : -1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((n) => n / norm);
}
const vector = (e) => embed([e.label, ...e.signals].join(" "));
const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);
function createRetrieval(env, fetcher = fetch) {
  const base = env.QDRANT_URL;
  if (base) {
    const url = new URL(base);
    ensure(
      ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        url.pathname === "/" &&
        !url.search &&
        !url.hash,
      "Invalid operator Qdrant URL.",
    );
  }
  const localModel = env.LOCAL_EMBEDDINGS_MODEL;
  const modelUrl = env.LOCAL_EMBEDDINGS_URL || "http://127.0.0.1:11434";
  if (localModel) {
    const url = new URL(modelUrl);
    ensure(
      url.protocol === "http:" &&
        ["127.0.0.1", "localhost", "ollama"].includes(url.hostname) &&
        !url.username &&
        !url.password &&
        url.pathname === "/" &&
        !url.search &&
        !url.hash &&
        /^[a-zA-Z0-9_.:/-]{1,100}$/.test(localModel),
      "Invalid local embeddings configuration.",
    );
  }
  const ready = new Map();
  let inFlight = 0;
  async function call(collection, path, method, body, conflict = false) {
    const res = await fetcher(new URL(collection + path, base), {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(3000),
      headers: {
        "Content-Type": "application/json",
        ...(env.QDRANT_API_KEY ? { "api-key": env.QDRANT_API_KEY } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (conflict && [400, 409].includes(res.status)) return;
    if (!res.ok) throw Error("Vector store unavailable");
    return res.json();
  }
  async function neural(texts) {
    const res = await fetcher(new URL("/api/embed", modelUrl), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: localModel, input: texts, truncate: true }),
    });
    if (!res.ok) throw Error("Local embedding model unavailable");
    const { embeddings } = await res.json();
    const dimensions = embeddings?.[0]?.length;
    if (
      !Array.isArray(embeddings) ||
      embeddings.length !== texts.length ||
      !dimensions ||
      dimensions > 2048 ||
      !embeddings.every(
        (v) =>
          Array.isArray(v) &&
          v.length === dimensions &&
          v.every(Number.isFinite) &&
          Math.hypot(...v) > 0,
      )
    )
      throw Error("Invalid embeddings");
    return embeddings.map((v) => {
      const norm = Math.hypot(...v);
      return v.map((n) => n / norm);
    });
  }
  return async function retrieve(owner, link, events, query) {
    const candidates = events
      .filter((e) =>
        [
          "failure",
          "error",
          "recovery",
          "cleared",
          "http-down",
          "http-up",
          "verified",
          "verified-recovery",
        ].includes(e.kind),
      )
      .slice(0, 100);
    const lexicalQuery = embed(query);
    const local = () =>
      candidates
        .map((e) => ({ e, score: dot(lexicalQuery, vector(e)) }))
        .filter((x) => x.score > 0.15)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((x) => x.e);
    if (!candidates.length) return { source: "local-lexical", matches: [] };
    if (inFlight >= 5)
      return { source: "local-lexical-fallback", matches: local() };
    inFlight++;
    try {
      let q = lexicalQuery,
        vectors = candidates.map(vector),
        mode = "local-lexical";
      if (localModel) {
        [q, ...vectors] = await neural([
          query,
          ...candidates.map((e) => [e.label, ...e.signals].join(" ")),
        ]);
        mode = "local-model";
      }
      if (!base)
        return {
          source: mode,
          matches: candidates
            .map((e, i) => ({ e, score: dot(q, vectors[i]) }))
            .filter((x) => x.score > 0.15)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map((x) => x.e),
        };
      const suffix = localModel
        ? createHash("sha256")
            .update(localModel + ":" + q.length)
            .digest("hex")
            .slice(0, 16)
        : "hash_v1";
      const collection = "/collections/relay_incident_" + suffix;
      if (!ready.has(collection))
        ready.set(
          collection,
          call(
            collection,
            "",
            "PUT",
            { vectors: { size: q.length, distance: "Cosine" } },
            true,
          ).catch((e) => {
            ready.delete(collection);
            throw e;
          }),
        );
      await ready.get(collection);
      const scope = { owner, link: link._id, revision: link.rev };
      await call(collection, "/points?wait=true", "PUT", {
        points: candidates.map((e, i) => ({
          id: e.id,
          vector: vectors[i],
          payload: scope,
        })),
      });
      const byId = new Map(candidates.map((e) => [e.id, e]));
      const result = await call(collection, "/points/query", "POST", {
        query: q,
        limit: 5,
        score_threshold: 0.15,
        with_payload: false,
        with_vector: false,
        filter: {
          must: [
            ...Object.entries(scope).map(([k, value]) => ({
              key: k,
              match: { value },
            })),
            { has_id: [...byId.keys()] },
          ],
        },
      });
      // Never trust vector-store payloads or cross-tenant/stale IDs.
      const matches = [
        ...new Set((result.result?.points || []).slice(0, 5).map((p) => p.id)),
      ]
        .map((id) => byId.get(id))
        .filter(Boolean);
      return { source: "qdrant-" + mode, matches };
    } catch {
      return { source: "local-lexical-fallback", matches: local() };
    } finally {
      inFlight--;
    }
  };
}
module.exports = { embed, createRetrieval };
