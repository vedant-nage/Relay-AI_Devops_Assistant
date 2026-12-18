const { hash } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { hours } = require("../config/session");
const { accountId, version, publicUser } = require("../auth/password");
function registerRequestOrigin(app, { env }) {
  app.use("/api", (req, res, next) => {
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
    next();
  });
}
function registerRequestSession(app, { root, db, mail }) {
  async function resolve(sid) {
    const session = await root.get("session", sid);
    if (!session || Date.now() - session.time >= hours) return null;
    if (session.user.demo) return { user: session.user, authVersion: null };
    const account = await root.get("account", accountId(session.user.name));
    if (
      account &&
      account.user.id === session.user.id &&
      version(account) === (session.authVersion || null) &&
      (!mail.required || account.emailVerifiedAt)
    )
      return { user: publicUser(account), authVersion: version(account) };
    return null;
  }
  app.use("/api", async (req, res, next) => {
    const sid = hash(
      req.headers.cookie?.match(/(?:^|; *)desk=([a-f0-9]{64})/)?.[1] || "",
    );
    req.sid = sid;
    const auth = await resolve(sid);
    if (auth) {
      Object.assign(req, auth);
      req.space = db.scope(auth.user.id);
    }
    req.assertSession = async () => {
      const current = await resolve(sid);
      ensure(
        current &&
          current.user.id === req.user?.id &&
          current.authVersion === req.authVersion,
        "Sign in again.",
        401,
      );
    };
    next();
  });
}
module.exports = { registerRequestOrigin, registerRequestSession };
