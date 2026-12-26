const { createSecretFilter } = require("../security/secrets");
const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { simulated } = require("../demo/samples");
const { createAI, createBudget } = require("../services/model");
const { hours } = require("../config/session");
function registerWorkspace(
  app,
  { connector, db, env, adapter, modelFetch, models, hostingFetch },
) {
  let budget;
  let modelConfigured = true;
  try {
    budget = createBudget(env);
    // Validate configuration before serving requests. Never let a model
    // configuration error disable deterministic monitoring.
    createAI(env, modelFetch, budget);
  } catch {
    modelConfigured = false;
  }
  app.use("/api", (req, res, next) => {
    ensure(req.user, "Sign in again.", 401);
    const { space, workspaceUser: user } = req;
    const filter = createSecretFilter(env);
    req.secretFilter = filter;
    req.scrub = filter.scrub;
    req.loadCredentialFilter = async () => {
      if (!user.demo) {
        for (const link of await space.all("link", 80)) {
          if (link.secret) {
            try {
              filter.addCredentials(db.open(link.secret, user.id + link._id));
            } catch {
              /* Unreadable credentials must be replaced or disconnected. */
            }
          }
        }
      }
    };
    const json = res.json.bind(res);
    res.json = (value) => json(filter.scrub(value));
    req.audit = (action, label, detail = "") =>
      space.add(
        "audit",
        filter.scrub({ action, label, detail, actor: req.user.id }),
        uuid(),
        user.demo ? hours : 0,
      );
    req.link = async (id) => {
      ensure(typeof id === "string" && id, "Connection unavailable.", 404);
      await req.assertSession();
      const link = await space.get("link", id);
      ensure(link?.owner === user.id, "Connection unavailable.", 404);
      const scopedAgent = (agent) => {
        if (req.workspaceRole === "owner") return agent;
        const reads = {};
        for (const method of [
          "inventory",
          "inspect",
          "metric",
          "group",
          "extra",
          "logAnalysis",
          "deployments",
        ]) {
          if (typeof agent[method] !== "function") continue;
          reads[method] = async (...args) => {
            await req.assertSession();
            ensure(
              (await space.get("link", id))?.rev === link.rev,
              "Connection changed.",
              409,
            );
            return agent[method](...args);
          };
        }
        return reads;
      };
      if (link.paired)
        return {
          link,
          agent: scopedAgent(
            await connector.agent(user.id, link, req.workspaceVersion),
          ),
        };
      const credentials = user.demo
        ? null
        : db.open(link.secret, user.id + link._id);
      filter.addCredentials(credentials);
      if (!user.demo && link.kind === "AWS")
        ensure(
          credentials?.mode === "role" && link.awsTrustVerified === true,
          "Replace this AWS connection to verify its role trust policy.",
          403,
        );
      const agent = user.demo
        ? simulated(link, async (c) => {
            ensure(
              await space.update(link, { rows: c.rows }),
              "Connection changed.",
              409,
            );
          })
        : credentials.mode
          ? require("../providers/delegated").delegated(
              link.kind,
              credentials,
              user.id,
              env,
              hostingFetch,
            )
          : adapter(link.kind, credentials, env);
      return { link, agent: scopedAgent(agent) };
    };
    if (!user.demo && req.workspaceRole === "owner" && !models.has(user.id)) {
      const ai = modelConfigured
        ? createAI(env, modelFetch, budget)
        : createAI({});
      if (!modelConfigured) ai.stats.configurationError = true;
      models.set(user.id, ai);
    }
    req.ai =
      user.demo || req.workspaceRole !== "owner"
        ? createAI({})
        : models.get(user.id);
    next();
  });
}
module.exports = { registerWorkspace };
