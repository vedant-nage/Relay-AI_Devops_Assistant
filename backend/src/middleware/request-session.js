const { rateLimit } = require("express-rate-limit");
const { hash } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { hours } = require("../config/session");
function registerRequestSession(app, { env, root, db }) {
  app.use(
    "/api",
    rateLimit({ windowMs: 60000, limit: 240 }),
    async (req, res, next) => {
      res.set("Cache-Control", "no-store");
      const expected =
        env.PUBLIC_ORIGIN || "http://127.0.0.1:" + req.socket.localPort;
      ensure(
        req.headers.host === new URL(expected).host &&
          (!req.headers.origin || req.headers.origin === expected) &&
          req.headers["x-copilot"] === "web",
        "Open the configured application URL.",
        403,
      );
      const sid = hash(
        req.headers.cookie?.match(/(?:^|; *)desk=([a-f0-9]{64})/)?.[1] || "",
      );
      req.sid = sid;
      const session = await root.get("session", sid);
      if (session && Date.now() - session.time < hours) {
        req.user = session.user;
        req.space = db.scope(req.user.id);
      }
      next();
    },
  );
}
module.exports = { registerRequestSession };
