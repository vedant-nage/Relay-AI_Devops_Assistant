const express = require("express");
const helmet = require("helmet");
const { database } = require("./storage/store");
const { connect } = require("./providers");
const {
  registerRequestOrigin,
  registerRequestSession,
} = require("./middleware/request-session");
const { registerWorkspace } = require("./middleware/workspace");
const { registerRunTrace } = require("./middleware/run-trace");
const { handleError } = require("./middleware/errors");
const {
  configureProxyTrust,
  createRateLimits,
} = require("./middleware/rate-limits");
const { registerAuthRoutes } = require("./routes/auth.routes");
const { createEmail } = require("./services/email");
const { createRecovery } = require("./auth/recovery");
const { registerWorkspaceRoutes } = require("./routes/workspace.routes");
const { registerConnectionRoutes } = require("./routes/connections.routes");
const { registerMonitoringRoutes } = require("./routes/monitoring.routes");
const { registerAssistantRoutes } = require("./routes/assistant.routes");
const { registerActionRoutes } = require("./routes/actions.routes");
async function createApp(
  env = process.env,
  adapter = connect,
  modelFetch = fetch,
  emailTransport,
  integrations = {},
) {
  const app = express();
  configureProxyTrust(app, env);
  const limits = createRateLimits(env);
  const mail = createEmail(env, emailTransport);
  const db = await database(env),
    root = db.scope("auth"),
    models = new Map();
  const notifications =
    require("./monitoring/notifications").createIncidentNotifications({
      db,
      mail,
      env,
    });
  let poller, backupScheduler, appPoller;
  try {
    poller = require("./monitoring/incident-poller").createIncidentPoller({
      db,
      adapter,
      env,
      notifications,
      requireVerified: mail.required,
    });
    appPoller = require("./incidents/health").createAppPoller(
      db,
      env,
      mail.required,
    );
    backupScheduler =
      require("./storage/backup-scheduler").createBackupScheduler({ db, env });
  } catch (error) {
    await appPoller?.close();
    await poller?.close();
    await notifications.close();
    mail.close?.();
    await db.close();
    throw error;
  }
  app.locals.close = async () => {
    await backupScheduler.close();
    await appPoller.close();
    await poller.close();
    await notifications.close();
    mail.close?.();
    await db.close();
  };
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { "upgrade-insecure-requests": null },
      },
      strictTransportSecurity: env.PUBLIC_ORIGIN ? undefined : false,
    }),
  );
  limits.registerIP(app);
  registerRequestOrigin(app, { env });
  app.use(express.json({ limit: "128kb" }));
  limits.registerPublic(app);
  const cookie = {
    httpOnly: true,
    sameSite: "strict",
    secure: Boolean(env.PUBLIC_ORIGIN),
    path: "/",
  };

  registerRequestSession(app, { root, db, mail });
  limits.registerAccount(app);
  const connector = require("./providers/paired").pairing(
    db,
    notifications,
    limits.snapshotToken,
    mail.required,
  );
  connector.receive(app);
  registerAuthRoutes(app, {
    env,
    root,
    db,
    cookie,
    mail,
    recovery: createRecovery(root, mail, cookie),
  });
  require("./routes/team.routes").registerTeamRoutes(app, { db, root, mail });
  registerWorkspace(app, { connector, db, env, adapter, modelFetch, models });
  connector.register(app);
  registerWorkspaceRoutes(app, {
    root,
    cookie,
    models,
    notifications,
    connector,
  });
  registerConnectionRoutes(app, { adapter, env, db, notifications });
  registerMonitoringRoutes(app, notifications);
  registerRunTrace(app);
  require("./routes/incidents.routes").registerIncidentRoutes(
    app,
    env,
    integrations,
  );
  registerAssistantRoutes(app);
  registerActionRoutes(app);

  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Unknown operation." }),
  );
  app.use(
    express.static(require("node:path").join(__dirname, "../../frontend/dist")),
  );
  app.use(handleError);
  return app;
}
module.exports = { createApp };
