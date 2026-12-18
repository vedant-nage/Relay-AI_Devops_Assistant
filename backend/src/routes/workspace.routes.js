const { diagnose } = require("../diagnostics/analyze");
function registerWorkspaceRoutes(app, { root, cookie, models }) {
  app.post("/api/logout", async (req, res) => {
    await root.remove("session", req.sid);
    if (req.user.demo) models.delete(req.user.id);
    res.clearCookie("desk", cookie).json({});
  });
  app.get("/api/state", async (req, res) => {
    const { space } = req;
    const [links, history, actions, chat] = await Promise.all(
      ["link", "audit", "action", "chat"].map((t) => space.all(t)),
    );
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
      actions: actions.filter((a) => a.until > Date.now()),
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
