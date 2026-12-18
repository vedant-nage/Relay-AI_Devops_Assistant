const { rateLimit } = require("express-rate-limit");
const { randomBytes } = require("node:crypto");
const { validEmail } = require("../services/email");
const {
  validPassword,
  accountId,
  version,
  publicUser,
  newPassword,
  matches,
} = require("../auth/password");
const { normalize } = require("../auth/recovery");
const { hash, uuid } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { samples } = require("../demo/samples");
const { hours } = require("../config/session");
function registerAuthRoutes(app, { env, root, db, cookie, mail, recovery }) {
  recovery.register(app);
  app.post(
    "/api/auth/:action",
    rateLimit({ windowMs: 60000, limit: 15 }),
    async (req, res) => {
      const { action } = req.params;
      let user,
        authVersion = null;
      if (action === "demo") {
        ensure(env.DEMO !== "false", "Demo disabled.", 403);
        user = { id: uuid(), name: "Demo workspace", demo: true };
        const space = db.scope(user.id);
        for (const c of samples())
          await space.add(
            "link",
            { ...c, writable: c.kind !== "AWS" },
            uuid(),
            hours,
          );
      } else {
        ensure(["register", "login"].includes(action), "Invalid action.");
        const email = normalize(req.body?.email),
          p = req.body?.password;
        ensure(
          validEmail(email) && validPassword(p),
          "Enter a valid email and a password of 10–256 characters.",
        );
        const id = accountId(email);
        let existing = await root.get("account", id);
        if (action === "register") {
          ensure(
            !env.INVITE_CODE || req.body.invite === env.INVITE_CODE,
            "An invitation code is required.",
            403,
          );
          const credentials = await newPassword(p);
          if (mail.required && existing) {
            // No existence disclosure on registration in verification mode.
            recovery.request("verify", email);
            return res.status(202).json({
              pending: true,
              message:
                "Check your email to complete registration or sign in if already verified.",
            });
          }
          ensure(!existing, "Account already exists.", 409);
          const accountUser = { id: uuid(), name: email };
          try {
            existing = await root.add(
              "account",
              {
                user: accountUser,
                ...credentials,
                pendingRegistration: mail.required,
              },
              id,
            );
          } catch (e) {
            if (!(await root.get("account", id))) throw e;
            if (!mail.required) ensure(false, "Account already exists.", 409);
          }
          recovery.request("verify", email);
          if (mail.required)
            return res.status(202).json({
              pending: true,
              message:
                "Check your email to complete registration or sign in if already verified.",
            });
        } else {
          ensure(await matches(existing, p), "Invalid email or password.", 401);
          ensure(
            !mail.required || existing.emailVerifiedAt,
            "Verify your email before signing in. Request a new verification link if needed.",
            403,
          );
        }
        user = publicUser(existing);
        authVersion = version(existing);
      }
      if (req.user) await root.remove("session", req.sid);
      const token = randomBytes(32).toString("hex");
      await root.add("session", { user, authVersion }, hash(token), hours);
      res.cookie("desk", token, { ...cookie, maxAge: hours }).json(user);
    },
  );
  app.get("/api/session", (req, res) =>
    res.json({
      user: req.user || null,
      demo: env.DEMO !== "false",
      invite: !!env.INVITE_CODE,
      emailEnabled: mail.enabled,
      verificationRequired: mail.required,
    }),
  );
}
module.exports = { registerAuthRoutes };
