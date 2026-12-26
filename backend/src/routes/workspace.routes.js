const { scopeFor, allowsReference } = require("../providers/docker-scope");
const { statusFor } = require("../monitoring/connection-health");
const {
  TYPE: WEBSITE,
  present: presentWebsite,
} = require("../incidents/websites");
const { diagnose } = require("../diagnostics/analyze");
function registerWorkspaceRoutes(
  app,
  { root, cookie, models, notifications, connector, env },
) {
  app.post("/api/logout", async (req, res) => {
    await root.remove("session", req.sid);
    if (req.user.demo) models.delete(req.user.id);
    res.clearCookie("desk", cookie).json({});
  });
  app.get("/api/state", async (req, res) => {
    const { space } = req;
    const [links, history, actions, chat, emails, websites] = await Promise.all(
      [
        ...["link", "audit", "action", "chat"].map((t) => space.all(t)),
        space.all("incident-email", 100),
        req.workspaceRole === "owner" && !req.user.demo
          ? space.all(WEBSITE, 10)
          : [],
      ],
    );
    const statuses = await Promise.all(
      links.map((link) =>
        link.paired
          ? connector.status(req.workspaceUser.id, link, req.workspaceVersion)
          : statusFor(space, link),
      ),
    );
    const scopes = new Map(
      await Promise.all(
        links.map(async (link) => [link._id, await scopeFor(space, link)]),
      ),
    );
    const visibleEmails = emails.filter(
      (e) =>
        !scopes.has(e.linkId) ||
        allowsReference(
          scopes.get(e.linkId),
          links.find((l) => l._id === e.linkId),
          e.reference,
        ),
    );
    const visibleChat = chat.filter(
      (c) =>
        !scopes.has(c.link) ||
        (c.scopeGeneration || "all") === scopes.get(c.link).generation,
    );
    await req.loadCredentialFilter();
    await req.assertSession();
    res.json({
      workspaceRole: req.workspaceRole,
      links: links.map(({ _id, name, kind, writable, time, paired }, i) => ({
        _id,
        name,
        kind,
        paired: !!paired,
        writable: req.workspaceRole === "owner" && writable,
        time,
        connection: statuses[i],
      })),
      history,
      websites: websites.map(presentWebsite),
      websiteBackground:
        req.workspaceRole === "owner" &&
        !req.user.demo &&
        env.APP_HEALTH_BACKGROUND === "true" &&
        Boolean(env.APP_HEALTH_HOSTS || env.APP_HEALTH_SELF_SERVICE === "true"),
      notificationEnabled: !req.user.demo && notifications.enabled,
      notifications: visibleEmails.map(
        ({
          _id,
          reference,
          event,
          kind,
          status,
          attempts,
          createdAt,
          dueAt,
          finishedAt,
          reason,
        }) => ({
          _id,
          reference,
          event,
          kind,
          status,
          attempts,
          createdAt,
          dueAt,
          finishedAt,
          reason,
        }),
      ),
      actions: actions
        .filter(
          (a) =>
            req.workspaceRole === "owner" &&
            a.until > Date.now() &&
            [undefined, "pending", "checking"].includes(a.status) &&
            a.authVersion === req.authVersion,
        )
        .map(({ authVersion, ...action }) => action),
      chat: visibleChat
        .reverse()
        .map((row) =>
          row.evidence && row.evidenceVersion !== 1
            ? { ...row, evidence: diagnose(row.evidence).evidence }
            : row,
        ),
      usage: req.ai.stats,
    });
  });
}
module.exports = { registerWorkspaceRoutes };
