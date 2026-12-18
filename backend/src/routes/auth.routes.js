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
  app.patch(
    "/api/auth/profile",
    rateLimit({
      windowMs: 60000,
      limit: 20,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) =>
        res
          .status(429)
          .json({ error: "Too many profile requests. Try again later." }),
    }),
    async (req, res) => {
      ensure(req.user, "Sign in again.", 401);
      ensure(!req.user.demo, "Demo profiles cannot be edited.", 403);
      const body = req.body;
      ensure(
        body &&
          typeof body === "object" &&
          !Array.isArray(body) &&
          Object.keys(body).every((k) =>
            ["displayName", "organization"].includes(k),
          ),
        "Only display name and organization can be edited.",
      );
      const field = (value, max) => {
        ensure(
          typeof value === "string" &&
            value.length <= max &&
            !/[\p{C}<>]/u.test(value),
          "Use plain text within the field length limit.",
        );
        return value.trim();
      };
      const profile = {
        displayName: field(body.displayName, 80),
        organization: field(body.organization, 120),
      };
      const account = await root.get("account", accountId(req.user.name));
      ensure(
        account &&
          account.user.id === req.user.id &&
          version(account) === req.authVersion,
        "Sign in again.",
        401,
      );
      ensure(
        await root.update(account, { profile }),
        "Account changed. Reload and try again.",
        409,
      );
      res.json(publicUser({ ...account, profile }));
    },
  );
  app.post(
    "/api/auth/change-password",
    rateLimit({
      windowMs: 60000,
      limit: 8,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) =>
        res
          .status(429)
          .json({ error: "Too many password requests. Try again later." }),
    }),
    async (req, res) => {
      ensure(req.user, "Sign in again.", 401);
      ensure(!req.user.demo, "Demo accounts cannot change passwords.", 403);
      const { currentPassword, password, confirmPassword } = req.body || {};
      ensure(validPassword(currentPassword), "Enter your current password.");
      ensure(
        validPassword(password) && password === confirmPassword,
        "Enter matching new passwords of 10–256 characters.",
      );
      ensure(currentPassword !== password, "Choose a different new password.");
      // Identity is derived only from the authenticated session. Recheck its
      // credential version against a fresh account snapshot before modifying it.
      const account = await root.get("account", accountId(req.user.name));
      ensure(
        account &&
          account.user.id === req.user.id &&
          version(account) === req.authVersion,
        "Sign in again.",
        401,
      );
      ensure(
        await matches(account, currentPassword),
        "Current password is incorrect.",
        403,
      );
      // The storage revision is a compare-and-swap: simultaneous password
      // changes or recovery cannot overwrite the winner's new credentials.
      ensure(
        await root.update(account, await newPassword(password)),
        "Account changed. Sign in again before retrying.",
        409,
      );
      // Changing authVersion invalidates all older sessions and recovery links,
      // including the current session, without relying on a second database write.
      res.clearCookie("desk", cookie);
      if (mail.enabled && account.emailVerifiedAt)
        mail.enqueue(() =>
          mail.send({
            to: account.user.name,
            subject: "Your Relay password was changed",
            text: "Your Relay account password was updated. Previous sign-in sessions no longer work. If you did not make this change, use account recovery and review your connected infrastructure.",
          }),
        );
      res.json({
        message: "Password changed. Sign in with your new password.",
      });
    },
  );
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
