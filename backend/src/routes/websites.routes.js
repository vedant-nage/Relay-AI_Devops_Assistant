const { ensure } = require("../utils/ensure");
const { accountId } = require("../auth/password");
const {
  TYPE,
  config,
  reset,
  present,
  addWebsite,
  runWebsite,
} = require("../incidents/websites");

function registerWebsiteRoutes(app, env, root, integrations = {}) {
  app.use("/api/websites", async (req, _res, next) => {
    ensure(
      req.workspaceRole === "owner" && !req.user.demo,
      "Available to signed-in workspace owners.",
      403,
    );
    await req.assertSession();
    next();
  });
  async function get(req) {
    const row = await req.space.get(TYPE, req.params.id);
    ensure(row, "Application unavailable.", 404);
    return row;
  }
  app.get("/api/websites", async (req, res) => {
    res.json({
      websites: (await req.space.all(TYPE, 10)).map(present),
      background:
        env.APP_HEALTH_BACKGROUND === "true" && Boolean(env.APP_HEALTH_HOSTS),
    });
  });
  app.post("/api/websites", async (req, res) => {
    const row = await addWebsite(req.space, req.user.id, req.body, env);
    res.status(201).json(present(row));
  });
  app.patch("/api/websites/:id", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation,
      "Application changed. Refresh and retry.",
      409,
    );
    const fields = config(req.body, env);
    const patch =
      fields.url === row.url
        ? fields
        : { ...fields, ...reset(), nextAt: row.nextAt };
    ensure(
      await req.space.update(row, patch),
      "Application changed. Refresh and retry.",
      409,
    );
    res.json(present(await get(req)));
  });
  app.delete("/api/websites/:id", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation &&
        (await req.space.removeIf(row)),
      "Application changed. Refresh and retry.",
      409,
    );
    res.json({ ok: true });
  });
  app.post("/api/websites/:id/check", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation,
      "Application changed. Refresh and retry.",
      409,
    );
    const account = await root.get("account", accountId(req.user.name));
    ensure(
      await runWebsite(req.space, row, env, account, integrations.probe),
      "Check already in progress or rate limited. Try again in a minute.",
      429,
    );
    await req.assertSession();
    res.json(present(await get(req)));
  });
}
module.exports = { registerWebsiteRoutes };
