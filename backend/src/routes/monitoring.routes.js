const { scopeFor, allows } = require("../providers/docker-scope");
const { ensure } = require("../utils/ensure");
const { hash, uuid } = require("../storage/store");
const { sampleSeries } = require("../demo/samples");
const { rates } = require("../monitoring/metrics");
function registerMonitoringRoutes(app, notifications) {
  app.get("/api/log-analysis/:id/:container", async (req, res) => {
    const at = Date.now();
    const { link, agent } = await req.link(req.params.id);
    ensure(link.kind === "Docker", "Docker connection required.");
    const row = (await agent.inventory()).find(
      (r) => r.id === req.params.container,
    );
    ensure(row, "Container unavailable.", 404);
    const report = req.user.demo
      ? await agent.inspect(row)
      : await agent.logAnalysis(row);
    await req.assertSession();
    if (req.workspaceRole === "owner")
      await notifications.logs(
        req.user,
        link,
        { ...row, health: undefined },
        report,
        at,
      );
    // Emit only derived labels. No raw logs or environment values.
    res.set("Cache-Control", "no-store").json({
      at: Date.now(),
      demo: !!req.user.demo,
      rootCause: report.rootCause,
      signals: report.findings.map((f) => f.title),
      assessment: report.assessment,
      findings: report.findings.map(({ title, category, observations }) => ({
        title,
        category: category || "application",
        observations,
      })),
      recoveries: report.recoveries || [],
      status:
        report.status || (report.findings.length ? "active" : "no-signal"),
    });
  });
  app.get("/api/metrics/:id", async (req, res) => {
    const { link, agent } = await req.link(req.params.id);
    ensure(
      !(link.kind === "Kubernetes" && link.paired) &&
        !require("../providers/hosting").KINDS.includes(link.kind),
      "Provider runtime metrics are not connected. Use a public website monitor.",
      400,
    );
    const minutes = Number(req.query.minutes);
    ensure([15, 60, 1440, 10080].includes(minutes), "Invalid range.");
    const row = (await agent.inventory()).find(
      (r) => r.id === req.query.resource && r.type !== "Deployment",
    );
    ensure(row, "Select an available resource.", 404);
    if (req.user.demo)
      return res.json({
        points: sampleSeries(row, minutes),
        source: "Simulated telemetry",
      });
    if (link.kind === "AWS") {
      await req.assertSession();
      const points = await agent.metric(row, minutes);
      await req.assertSession();
      return res.json({ points, source: "CloudWatch" });
    }
    const key = "series-" + hash(link._id + ":" + link.rev + ":" + row.id);
    const latest = (await req.space.all(key, 1))[0];
    let warning = "";
    if (!latest || Date.now() - latest.time >= 55000) {
      try {
        const point = await agent.metric(row);
        await req.assertSession();
        await req.space.add(key, { point }, uuid(), 7 * 86400000);
      } catch {
        warning =
          "Latest sample unavailable. Check provider access and metrics support.";
      }
    }
    const samples = await req.space.all(key, Math.ceil(minutes * 1.2) + 2);
    const points = rates(samples.map((r) => r.point).reverse()).filter(
      (r) => r.at >= Date.now() - minutes * 60000,
    );
    await req.assertSession();
    ensure(
      allows(await scopeFor(req.space, link), row.id),
      "Resource outside monitoring scope.",
      404,
    );
    res.json({
      points,
      warning,
      source:
        link.kind === "Docker" ? "Docker Engine" : "Kubernetes Metrics API",
    });
  });
}
module.exports = { registerMonitoringRoutes };
