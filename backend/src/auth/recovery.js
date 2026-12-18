const { randomBytes } = require("node:crypto");
const { hash } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { validEmail } = require("../services/email");
const {
  accountId,
  validPassword,
  newPassword,
  version,
  matches,
} = require("./password");
const { rateLimit } = require("express-rate-limit");
const RESET_TTL = 15 * 60 * 1000,
  VERIFY_TTL = 60 * 60 * 1000,
  COOLDOWN = 60 * 1000;
const genericMessage =
  "If the address is eligible, Relay will send an email shortly.";
const invalid = "This account link is invalid or expired. Request a new one.";
const normalize = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

function createRecovery(root, mail, cookie) {
  function request(action, email) {
    if (!mail.enabled) return;
    // Lookup and SMTP delivery happen after a uniform public response.
    mail.enqueue(async () => {
      const account = await root.get("account", accountId(email));
      if (
        !account ||
        (action === "verify" && account.emailVerifiedAt) ||
        (action === "reset" && !account.emailVerifiedAt)
      )
        return;
      const field = action + "RequestedAt";
      if (Date.now() - (account[field] || 0) < COOLDOWN) return;
      if (!(await root.update(account, { [field]: Date.now() }))) return;
      const token = randomBytes(32).toString("hex"),
        ttl = action === "reset" ? RESET_TTL : VERIFY_TTL;
      const id = hash(action + ":" + token);
      await root.add(
        "account-link",
        { action, accountId: account._id, authVersion: version(account) },
        id,
        ttl,
      );
      try {
        await mail.send({
          to: account.user.name,
          subject:
            action === "reset"
              ? "Reset your Relay password"
              : "Verify your Relay email",
          text:
            (action === "reset"
              ? "Reset your Relay password"
              : "Verify your email and set your account password") +
            " using this one-time link. It expires in " +
            (action === "reset" ? "15 minutes." : "one hour.") +
            "\n\n" +
            mail.link(action, token) +
            "\n\nIf you did not request this, ignore this message.",
        });
      } catch {
        await root.remove("account-link", id);
      }
    });
  }
  function register(app) {
    const limit = rateLimit({
      windowMs: 60 * 1000,
      limit: 10,
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) =>
        res
          .status(429)
          .json({ error: "Too many account requests. Try again later." }),
    });
    for (const [path, action] of [
      ["forgot-password", "reset"],
      ["resend-verification", "verify"],
    ]) {
      app.post("/api/auth/" + path, limit, (req, res) => {
        ensure(mail.enabled, "Email delivery is not configured.", 503);
        const email = normalize(req.body?.email);
        // Identical successful response for valid but unknown addresses.
        if (validEmail(email)) request(action, email);
        res.status(202).json({ message: genericMessage });
      });
    }
    for (const [path, action] of [
      ["reset-password", "reset"],
      ["verify-email", "verify"],
    ]) {
      app.post("/api/auth/" + path, limit, async (req, res) => {
        ensure(mail.enabled, "Email delivery is not configured.", 503);
        const { token, password, confirmPassword, currentPassword } =
          req.body || {};
        ensure(
          validPassword(password) && password === confirmPassword,
          "Enter matching passwords of 10–256 characters.",
        );
        ensure(
          typeof token === "string" && /^[a-f0-9]{64}$/.test(token),
          invalid,
        );
        const id = hash(action + ":" + token);
        const link = await root.get("account-link", id);
        const ttl = action === "reset" ? RESET_TTL : VERIFY_TTL;
        ensure(
          link && link.action === action && Date.now() - link.time < ttl,
          invalid,
        );
        const account = await root.get("account", link.accountId);
        ensure(
          account &&
            version(account) === link.authVersion &&
            (action === "verify"
              ? !account.emailVerifiedAt
              : Boolean(account.emailVerifiedAt)),
          invalid,
        );
        // Existing workspaces were not created under a verified email policy;
        // mailbox control alone must not give someone access to their data.
        if (action === "verify" && !account.pendingRegistration)
          ensure(
            validPassword(currentPassword) &&
              (await matches(account, currentPassword)),
            "Enter the existing account password to verify this previously active workspace.",
          );
        ensure(await root.remove("account-link", id), invalid);
        const patch = await newPassword(password);
        // Confirmation requires choosing a password, so a third party's
        // unverified registration password cannot become usable.
        if (action === "verify") {
          patch.emailVerifiedAt = Date.now();
          patch.pendingRegistration = false;
        }
        ensure(await root.update(account, patch), invalid, 409);
        if (req.user?.id === account.user.id) {
          await root.remove("session", req.sid);
          res.clearCookie("desk", cookie);
        }
        mail.enqueue(() =>
          mail.send({
            to: account.user.name,
            subject:
              action === "verify"
                ? "Relay account verified"
                : "Your Relay password was changed",
            text: "Your Relay account password was updated. Previous sign-in sessions no longer work. If you did not make this change, use account recovery and review your connected infrastructure.",
          }),
        );
        res.json({
          message:
            action === "verify"
              ? "Email verified. Sign in with your new password."
              : "Password updated. Sign in with your new password.",
        });
      });
    }
  }
  return { request, register };
}
module.exports = { createRecovery, normalize };
