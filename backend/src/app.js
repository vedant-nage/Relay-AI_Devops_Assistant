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
  const waitForRequests = require("./services/shutdown").trackRequests(app);
  configureProxyTrust(app, env);
  const limits = createRateLimits(env);
  const mail = createEmail(env, emailTransport, integrations.emailFetch);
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
    await require("./storage/action-recovery").recoverInterruptedActions(db);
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
      integrations.probe,
    );
    backupScheduler =
      require("./storage/backup-scheduler").createBackupScheduler({ db, env });
  } catch (error) {
    await appPoller?.close();
    await poller?.close();
    await notifications.close();
    await mail.close?.();
    await db.close();
    throw error;
  }
  let stopped, closed;
  app.locals.beginShutdown = () => {
    app.locals.draining = true;
    if (!stopped)
      stopped = Promise.allSettled([
        backupScheduler.close(),
        appPoller.close(),
        poller.close(),
        notifications.close(),
      ]);
    return stopped;
  };
  app.locals.close = () => {
    if (!closed) {
      const workers = app.locals.beginShutdown();
      closed = (async () => {
        const results = await workers;
        await waitForRequests();
        // Incident outbox entries created during draining are durable; the
        // stopped dispatcher will pick them up after restart. Drain existing
        // best-effort account mail before closing the transport.
        try {
          await mail.close?.();
        } finally {
          await db.close();
        }
        if (results.some((result) => result.status === "rejected"))
          throw Error("A worker failed during shutdown");
      })();
    }
    return closed;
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
  app.use("/api", (_req, res, next) => {
    if (app.locals.draining)
      return res
        .status(503)
        .set("Retry-After", "30")
        .set("Cache-Control", "no-store")
        .set("Connection", "close")
        .json({ error: "Relay is shutting down. Try again shortly." });
    next();
  });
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
  registerWorkspace(app, {
    connector,
    db,
    env,
    adapter,
    modelFetch,
    models,
    hostingFetch: integrations.hosting,
  });
  connector.register(app);
  registerWorkspaceRoutes(app, {
    env,
    root,
    cookie,
    models,
    notifications,
    connector,
  });
  registerConnectionRoutes(app, {
    adapter,
    env,
    db,
    notifications,
    hostingFetch: integrations.hosting,
  });
  registerMonitoringRoutes(app, notifications);
  registerRunTrace(app);
  require("./routes/incidents.routes").registerIncidentRoutes(
    app,
    env,
    integrations,
  );
  require("./routes/websites.routes").registerWebsiteRoutes(
    app,
    env,
    root,
    integrations,
  );
  registerAssistantRoutes(app);
  registerActionRoutes(app);

  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Unknown operation." }),
  );
  const frontend = require("node:path").join(__dirname, "../../frontend/dist");
  app.use(express.static(frontend));
  // Only known frontend routes receive the SPA shell. Unknown API requests
  // and missing static assets must never become successful HTML responses.
  app.get(
    /^\/(?:login|register|forgot|resend|reset|verify|demo|app\/(?:overview|applications|infrastructure|monitoring|incidents|deployments|assistant|docker|kubernetes|integrations|approvals|activity|notifications|team|settings|onboarding))$/,
    (_req, res, next) => {
      res.sendFile("index.html", { root: frontend }, (error) => {
        if (error) next(error);
      });
    },
  );
  app.use(handleError);
  return app;
}
module.exports = { createApp };
