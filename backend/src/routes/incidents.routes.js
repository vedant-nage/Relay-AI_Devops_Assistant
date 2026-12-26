const { scopeFor } = require("../providers/docker-scope");
const { ensure } = require("../utils/ensure");
const { key, mutate, timeline } = require("../incidents/history");
const { readDeployments } = require("../incidents/github");
const { configure, runMonitor } = require("../incidents/health");
const { createRetrieval } = require("../incidents/retrieval");

function registerIncidentRoutes(app, env, integrations = {}) {
  const retrieve = createRetrieval(env, integrations.qdrant);
  const active = new Set();
  app.locals.retrieveIncidents = retrieve;
  app.use("/api/incidents", (req, _res, next) => {
    ensure(
      req.workspaceRole === "owner" && !req.user.demo,
      "Available to signed-in workspace owners.",
      403,
    );
    next();
  });
  async function linkFor(req) {
    const link = await req.space.get("link", req.params.id);
    ensure(link, "Connection unavailable.", 404);
    await req.assertSession();
    return link;
  }
  async function current(req, link) {
    await req.assertSession();
    ensure(
      (await req.space.get("link", link._id))?.rev === link.rev,
      "Connection changed.",
      409,
    );
  }
  const idFor = (type, link) => key(type, link.owner, link._id, link.rev);
  app.get("/api/incidents/:id", async (req, res) => {
    const link = await linkFor(req);
    const monitor = await req.space.get(
      "app-monitor",
      idFor("app-monitor", link),
    );
    const github = await req.space.get(
      "github-deployments",
      idFor("github-deployments", link),
    );
    const events = await timeline(req.space, link);
    await current(req, link);
    res.json({
      events,
      github: github
        ? {
            repo: github.repo,
            environment: github.environment,
            syncedAt: github.syncedAt,
          }
        : null,
      monitor: monitor
        ? {
            url: monitor.url,
            health: monitor.health,
            blocked: !!monitor.blocked,
            status: monitor.status,
            latency: monitor.latency,
            checkedAt: monitor.checkedAt,
          }
        : null,
      background:
        env.APP_HEALTH_BACKGROUND === "true" && Boolean(env.APP_HEALTH_HOSTS),
    });
  });
  app.post("/api/incidents/:id/search", async (req, res) => {
    const link = await linkFor(req);
    ensure(
      typeof req.body.query === "string" &&
        req.body.query.trim() &&
        req.body.query.length <= 300,
      "Enter a search up to 300 characters.",
    );
    await req.loadCredentialFilter();
    const generation = (await scopeFor(req.space, link)).generation;
    const result = await retrieve(
      link.owner,
      link,
      await timeline(req.space, link),
      req.scrub(req.body.query),
    );
    await current(req, link);
    ensure(
      (await scopeFor(req.space, link)).generation === generation,
      "Monitoring scope changed.",
      409,
    );
    res.json(result);
  });
  app.post("/api/incidents/:id/github", async (req, res) => {
    const link = await linkFor(req);
    const id = idFor("github-deployments", link);
    ensure(
      !active.has(id) && active.size < 5,
      "A GitHub sync is already in progress or capacity is full.",
      429,
    );
    active.add(id);
    try {
      const { repo, environment, token } = req.body;
      req.secretFilter.add(token);
      const events = await readDeployments(
        integrations.github || fetch,
        repo,
        environment,
        token,
      );
      await current(req, link);
      await mutate(req.space, "github-deployments", id, (old) => {
        const previous =
          old?.repo === repo.toLowerCase() && old?.environment === environment
            ? old.events
            : [];
        const merged = new Map([...previous, ...events].map((e) => [e.id, e]));
        return {
          linkId: link._id,
          linkRev: link.rev,
          repo: repo.toLowerCase(),
          environment,
          syncedAt: Date.now(),
          events: [...merged.values()]
            .filter((e) => e.at >= Date.now() - 90 * 86400000)
            .sort((a, b) => b.at - a.at)
            .slice(0, 100),
        };
      });
      res.json({ imported: events.length });
    } finally {
      active.delete(id);
    }
  });
  app.post("/api/incidents/:id/health", async (req, res) => {
    const link = await linkFor(req);
    await configure(req.space, link, req.body.url, env);
    res.json({});
  });
  app.post("/api/incidents/:id/check", async (req, res) => {
    const link = await linkFor(req);
    const monitor = await req.space.get(
      "app-monitor",
      idFor("app-monitor", link),
    );
    ensure(monitor, "Configure the health check first.", 404);
    await runMonitor(req.space, monitor, env, integrations.probe);
    await current(req, link);
    res.json({});
  });
  app.delete("/api/incidents/:id/health", async (req, res) => {
    const link = await linkFor(req);
    await req.space.remove("app-monitor", idFor("app-monitor", link));
    res.json({});
  });
  app.delete("/api/incidents/:id/github", async (req, res) => {
    const link = await linkFor(req);
    ensure(
      !active.has(idFor("github-deployments", link)),
      "Wait for the active sync.",
      409,
    );
    await req.space.remove(
      "github-deployments",
      idFor("github-deployments", link),
    );
    res.json({});
  });
}
module.exports = { registerIncidentRoutes };
