const { createSecretFilter } = require("../security/secrets");
const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { simulated } = require("../demo/samples");
const { createAI } = require("../services/model");
const { hours } = require("../config/session");
function registerWorkspace(
  app,
  { connector, db, env, adapter, modelFetch, models },
) {
  app.use("/api", (req, res, next) => {
    ensure(req.user, "Sign in again.", 401);
    const { space, user } = req;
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
        filter.scrub({ action, label, detail }),
        uuid(),
        user.demo ? hours : 0,
      );
    req.link = async (id) => {
      const link = await space.get("link", String(id));
      ensure(link, "Connection unavailable.", 404);
      if (link.paired) return { link, agent: connector.agent(user.id, link) };
      const credentials = user.demo
        ? null
        : db.open(link.secret, user.id + link._id);
      filter.addCredentials(credentials);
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
            )
          : adapter(link.kind, credentials, env);
      return { link, agent };
    };
    if (!user.demo && !models.has(user.id))
      models.set(user.id, createAI(env, modelFetch));
    req.ai = user.demo ? createAI({}) : models.get(user.id);
    next();
  });
}
module.exports = { registerWorkspace };
