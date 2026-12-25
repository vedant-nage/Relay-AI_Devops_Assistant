// Sends two synthetic incident emails to the configured sender only.
// No production storage, provider connections or model access.
const { database } = require("../src/storage/store");
const { accountId } = require("../src/auth/password");
const { createEmail, validEmail } = require("../src/services/email");
const {
  createIncidentNotifications,
} = require("../src/monitoring/notifications");

async function checkIncidentEmail(env, transport) {
  const name = env.MAIL_FROM;
  if (
    !validEmail(name) ||
    (!transport &&
      (env.MAIL_PROVIDER === "brevo"
        ? !env.BREVO_API_KEY
        : !["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"].every((k) => env[k])))
  )
    throw Error("Missing email configuration");
  const db = await database({ MEMORY: "true" });
  let mail, notifications;
  try {
    mail = createEmail(
      { ...env, MAIL_LINK_ORIGIN: "http://127.0.0.1:5079" },
      transport,
    );
    notifications = createIncidentNotifications({
      db,
      mail,
      env: { INCIDENT_EMAIL_ALERTS: "true" },
      autoDelivery: false,
    });
    const user = { id: "smtp-smoke-owner", name };
    await db
      .scope("auth")
      .add("account", { user, emailVerifiedAt: Date.now() }, accountId(name));
    const space = db.scope(user.id);
    const link = await space.add("link", { kind: "Docker" });
    const row = {
      id: "synthetic-health-check",
      type: "Container",
      health: "failed",
    };
    await notifications.inventory(user, link, [row], 1);
    await notifications.flush();
    const [incident] = await space.all("incident-email");
    if (incident?.status !== "sent") throw Error("Incident email not accepted");
    await notifications.inventory(
      user,
      link,
      [{ ...row, health: "healthy" }],
      2,
    );
    await notifications.flush();
    const jobs = await space.all("incident-email");
    if (jobs.length !== 2 || !jobs.every((job) => job.status === "sent"))
      throw Error("Recovery email not accepted");
  } finally {
    await notifications?.close();
    mail?.close();
    await db.close();
  }
}
if (require.main === module) {
  if (require("node:fs").existsSync(".env")) process.loadEnvFile(".env");
  checkIncidentEmail(process.env)
    .then(() => {
      console.log(
        "PASS: SMTP accepted both synthetic alerts. Confirm both emails in your inbox or spam folder.",
      );
    })
    .catch(() => {
      console.error(
        "FAIL: Incident SMTP smoke check did not complete. Check SMTP configuration and network access.",
      );
      process.exitCode = 1;
    });
}
module.exports = { checkIncidentEmail };
