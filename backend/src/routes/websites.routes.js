const { readDeployments } = require("../incidents/github");
const { ensure } = require("../utils/ensure");
const { accountId } = require("../auth/password");
const {
  TYPE,
  reset,
  present,
  addWebsite,
  runWebsite,
} = require("../incidents/websites");

function registerWebsiteRoutes(app, env, root, integrations = {}) {
  const activeImports = new Set();
  const ownership = require("../incidents/website-ownership");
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
        env.APP_HEALTH_BACKGROUND === "true" &&
        Boolean(env.APP_HEALTH_HOSTS || env.APP_HEALTH_SELF_SERVICE === "true"),
      selfService: env.APP_HEALTH_SELF_SERVICE === "true",
    });
  });
  app.post("/api/websites/verification", (req, res) => {
    ensure(
      env.APP_HEALTH_SELF_SERVICE === "true",
      "Website self-service is disabled.",
      403,
    );
    res.json(ownership.challenge(req.user.id, req.body?.url));
  });
  app.post("/api/websites", async (req, res) => {
    const fields = await ownership.authorize(
      req.user.id,
      req.body,
      env,
      null,
      integrations.ownership,
    );
    await req.assertSession();
    const row = await addWebsite(req.space, req.user.id, req.body, env, fields);
    res.status(201).json(present(row));
  });
  app.patch("/api/websites/:id", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation,
      "Application changed. Refresh and retry.",
      409,
    );
    const fields = await ownership.authorize(
      req.user.id,
      req.body,
      env,
      row,
      integrations.ownership,
    );
    await req.assertSession();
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
  // Read-only, manual imports. No GitHub credentials are persisted, and an
  // edit/delete/recreate must invalidate any in-flight import.
  app.post("/api/websites/:id/github", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation,
      "Application changed. Refresh and retry.",
      409,
    );
    ensure(
      !activeImports.has(row._id) && activeImports.size < 5,
      "A GitHub sync is already in progress or capacity is full.",
      429,
    );
    activeImports.add(row._id);
    try {
      const { repo, environment, token } = req.body;
      req.secretFilter.add(token);
      const events = await readDeployments(
        integrations.github || fetch,
        repo,
        environment,
        token,
      );
      for (let attempt = 0; attempt < 5; attempt++) {
        await req.assertSession();
        const current = await get(req);
        ensure(
          current.generation === row.generation,
          "Application changed. Refresh and retry.",
          409,
        );
        const previous =
          current.github?.repo === repo.toLowerCase() &&
          current.github?.environment === environment
            ? current.github.events
            : [];
        const merged = new Map([...previous, ...events].map((e) => [e.id, e]));
        const github = {
          repo: repo.toLowerCase(),
          environment,
          syncedAt: Date.now(),
          events: [...merged.values()]
            .filter((e) => e.at >= Date.now() - 90 * 86400000)
            .sort((a, b) => b.at - a.at)
            .slice(0, 100),
        };
        if (await req.space.update(current, { github }))
          return res.json({ imported: events.length });
      }
      ensure(false, "Application changed. Refresh and retry.", 409);
    } finally {
      activeImports.delete(row._id);
    }
  });
  app.delete("/api/websites/:id/github", async (req, res) => {
    const row = await get(req);
    ensure(
      req.body?.generation === row.generation && !activeImports.has(row._id),
      "Application changed or an import is active. Refresh and retry.",
      409,
    );
    ensure(
      await req.space.update(row, { github: null }),
      "Application changed. Refresh and retry.",
      409,
    );
    res.json({});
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
