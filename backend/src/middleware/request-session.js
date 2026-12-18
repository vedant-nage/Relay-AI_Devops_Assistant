const { rateLimit } = require("express-rate-limit");
const { hash } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { hours } = require("../config/session");
const { accountId, version, publicUser } = require("../auth/password");
function registerRequestSession(app, { env, root, db, mail }) {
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
        if (session.user.demo) req.user = session.user;
        else {
          const account = await root.get(
            "account",
            accountId(session.user.name),
          );
          if (
            account &&
            account.user.id === session.user.id &&
            version(account) === (session.authVersion || null) &&
            (!mail.required || account.emailVerifiedAt)
          ) {
            req.user = publicUser(account);
            req.authVersion = version(account);
          }
        }
        if (req.user) req.space = db.scope(req.user.id);
      }
      next();
    },
  );
}
module.exports = { registerRequestSession };
