const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { simulated } = require("../demo/samples");
const { createAI } = require("../services/model");
const { hours } = require("../config/session");
function registerWorkspace(app, { db, env, adapter, modelFetch, models }) {
  app.use("/api", (req, res, next) => {
    ensure(req.user, "Sign in again.", 401);
    const { space, user } = req;
    req.audit = (action, label, detail = "") =>
      space.add(
        "audit",
        { action, label, detail },
        uuid(),
        user.demo ? hours : 0,
      );
    req.link = async (id) => {
      const link = await space.get("link", String(id));
      ensure(link, "Connection unavailable.", 404);
      const agent = user.demo
        ? simulated(link, async (c) => {
            ensure(
              await space.update(link, { rows: c.rows }),
              "Connection changed.",
              409,
            );
          })
        : adapter(link.kind, db.open(link.secret, user.id + link._id), env);
      return { link, agent };
    };
    if (!user.demo && !models.has(user.id))
      models.set(user.id, createAI(env, modelFetch));
    req.ai = user.demo ? createAI({}) : models.get(user.id);
    next();
  });
}
module.exports = { registerWorkspace };
