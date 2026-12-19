const { idFor, recordHealth } = require("../monitoring/connection-health");
const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { sampleGroup } = require("../demo/samples");
const { reference } = require("../monitoring/notifications");
function registerConnectionRoutes(app, { adapter, env, db, notifications }) {
  app.post("/api/links", async (req, res) => {
    ensure(
      !req.user.demo,
      "Exit the demo to connect real infrastructure.",
      403,
    );
    const { kind, credentials, name, writable, id } = req.body;
    ensure(
      typeof name === "string" && name.trim() && name.length < 50,
      "Enter a connection name.",
    );
    ensure(id === undefined || typeof id === "string", "Invalid connection.");
    const prior = id && (await req.space.get("link", id));
    ensure(!id || prior?.kind === kind, "Connection unavailable.", 404);
    ensure(
      typeof kind === "string" &&
        ["Docker", "Kubernetes", "AWS"].includes(kind),
      "Choose a provider.",
    );
    ensure(
      kind !== "AWS" || credentials?.mode === "role",
      "AWS requires an approved IAM role.",
      403,
    );
    req.secretFilter.addCredentials(credentials);
    const agent = credentials?.mode
      ? require("../providers/delegated").delegated(
          kind,
          credentials,
          req.user.id,
          env,
        )
      : adapter(kind, credentials, env);
    if (kind === "AWS") await agent.verifyTrust();
    await agent.inventory();
    await req.assertSession();
    const key = prior ? prior._id : uuid();
    const doc = {
      name: req.scrub(name.trim()),
      kind,
      paired: false,
      ...(kind === "AWS" ? { awsTrustVerified: true } : {}),
      writable: !credentials.mode && kind !== "AWS" && writable === true,
      secret: db.seal(credentials, req.user.id + key),
    };
    if (prior)
      ensure(await req.space.update(prior, doc), "Connection changed.", 409);
    else await req.space.add("link", doc, key);
    const saved = await req.space.get("link", key);
    if (saved) await recordHealth(req.space, saved, true, Date.now());
    if (prior?.connectorDigest)
      await db.scope("auth").remove("connector-session", prior.connectorDigest);
    await req.audit(
      prior ? "Credentials updated" : "Connected",
      doc.name,
      kind,
    );
    res.json({ id: key });
  });
  app.delete("/api/links/:id", async (req, res) => {
    await req.assertSession();
    const removed = await req.space.remove("link", req.params.id);
    ensure(removed, "Connection unavailable.", 404);
    if (removed.connectorDigest)
      await db
        .scope("auth")
        .remove("connector-session", removed.connectorDigest);
    await req.space.remove("monitor-status", idFor(removed));
    await req.audit("Disconnected", removed.name);
    res.json({});
  });
  app.get("/api/links/:id", async (req, res) => {
    const at = Date.now();
    const { agent, link } = await req.link(req.params.id);
    const rows = await agent.inventory();
    await req.assertSession();
    if (req.workspaceRole === "owner")
      await notifications.inventory(req.user, link, rows, at);
    res.json({
      rows: rows.map((row) => ({
        ...row,
        ...(!req.user.demo && ["Docker", "Kubernetes"].includes(link.kind)
          ? { alertRef: reference(link, row) }
          : {}),
      })),
      at: Date.now(),
    });
  });
  app.get("/api/resources/:id/:tab", async (req, res) => {
    const { link, agent } = await req.link(req.params.id);
    const tab = req.params.tab;
    ensure(
      link.kind !== "AWS",
      "Use AWS inventory or list buckets in Assistant.",
    );
    const items = req.user.demo ? sampleGroup(tab) : await agent.group(tab);
    await req.assertSession();
    res.json({ items });
  });
}
module.exports = { registerConnectionRoutes };
