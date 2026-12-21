const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { traceRun } = require("../monitoring/trace");
function registerRunTrace(app) {
  const runs = new Map();
  app.get("/api/runs/:id", async (req, res) => {
    await req.assertSession();
    const trace = runs.get(
      req.user.id + ":" + req.workspaceUser.id + ":" + req.params.id,
    );
    res.json({ trace: trace || [] });
  });
  app.use(["/api/chat", "/api/actions"], (req, res, next) => {
    const runId = req.body?.runId || uuid();
    ensure(
      typeof runId === "string" && /^[a-zA-Z0-9-]{1,64}$/.test(runId),
      "Invalid run.",
    );
    const key = req.user.id + ":" + req.workspaceUser.id + ":" + runId;
    ensure(!runs.has(key), "Run already started.", 409);
    const trace = [];
    runs.set(key, trace);
    setTimeout(() => runs.delete(key), 180000).unref();
    req.trace = trace;
    traceRun(trace, next, req.scrub);
  });
}
module.exports = { registerRunTrace };
