const { diagnose } = require("../diagnostics/analyze");
function registerWorkspaceRoutes(app, { root, cookie, models, notifications }) {
  app.post("/api/logout", async (req, res) => {
    await root.remove("session", req.sid);
    if (req.user.demo) models.delete(req.user.id);
    res.clearCookie("desk", cookie).json({});
  });
  app.get("/api/state", async (req, res) => {
    const { space } = req;
    const [links, history, actions, chat, emails] = await Promise.all([
      ...["link", "audit", "action", "chat"].map((t) => space.all(t)),
      space.all("incident-email", 100),
    ]);
    await req.loadCredentialFilter();
    res.json({
      links: links.map(({ _id, name, kind, writable, time }) => ({
        _id,
        name,
        kind,
        writable,
        time,
      })),
      history,
      notificationEnabled: !req.user.demo && notifications.enabled,
      notifications: emails.map(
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
          (a) => a.until > Date.now() && a.authVersion === req.authVersion,
        )
        .map(({ authVersion, ...action }) => action),
      chat: chat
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
