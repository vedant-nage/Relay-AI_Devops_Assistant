const { hash, uuid } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const validId = (id) => typeof id === "string" && /^[a-f0-9]{12,64}$/.test(id);
const supported = (link) => link?.paired && link.kind === "Docker";
const scopeId = (link) => hash("docker-scope:" + link._id);
const initial = { mode: "all", ids: [], generation: "all" };
async function scopeFor(space, link) {
  if (!supported(link)) return initial;
  const saved = await space.get("docker-scope", scopeId(link));
  return saved?.linkRev === link.rev ? saved : initial;
}
const allows = (scope, id) => scope.mode === "all" || scope.ids.includes(id);
const allowsReference = (scope, link, ref) =>
  scope.mode === "all" ||
  ref === "connector" ||
  scope.ids.some(
    (id) => hash(JSON.stringify([link._id, id])).slice(0, 16) === ref,
  ) ||
  ref === hash(JSON.stringify([link._id, link.rev])).slice(0, 16);
function catalogOf(rows) {
  ensure(
    Array.isArray(rows) && rows.length <= 100,
    "Invalid container catalog.",
  );
  return [
    ...new Map(
      rows
        .filter(
          (r) =>
            validId(r?.id) &&
            typeof r.name === "string" &&
            /^[\w.-]{1,128}$/.test(r.name),
        )
        .map(({ id, name }) => [id, { id, name }]),
    ).values(),
  ];
}
async function setScope(space, link, mode, ids, catalog) {
  ensure(supported(link), "Select a paired Docker connection.", 404);
  ensure(
    ["all", "selected"].includes(mode) &&
      Array.isArray(ids) &&
      ids.length <= 100 &&
      ids.every(validId),
    "Invalid monitoring scope.",
  );
  for (let n = 0; n < 5; n++) {
    const old = await space.get("docker-scope", scopeId(link));
    const known = new Set([
      ...catalog.map((r) => r.id),
      ...(old?.linkRev === link.rev ? old.ids : []),
    ]);
    ensure(
      mode === "all" || ids.every((id) => known.has(id)),
      "Choose discovered containers.",
    );
    const next = {
      linkRev: link.rev,
      mode,
      ids: mode === "all" ? [] : [...new Set(ids)],
      generation: uuid(),
    };
    if (old) {
      if (await space.update(old, next)) return next;
    } else {
      try {
        await space.add("docker-scope", next, scopeId(link));
        return next;
      } catch (err) {
        if (!(await space.get("docker-scope", scopeId(link)))) throw err;
      }
    }
  }
  ensure(false, "Scope changed, retry.", 409);
}
module.exports = {
  scopeFor,
  setScope,
  supported,
  allows,
  allowsReference,
  catalogOf,
};
