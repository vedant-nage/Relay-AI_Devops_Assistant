const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { hours } = require("../config/session");
const { step } = require("../monitoring/trace");
function registerActionRoutes(app) {
  app.post("/api/actions/:id", async (req, res) => {
    ensure(
      ["approve", "reject"].includes(req.body.decision),
      "Choose approve or reject.",
    );
    await req.assertSession();
    const a = await req.space.remove("action", req.params.id);
    ensure(
      a && a.until > Date.now() && a.authVersion === req.authVersion,
      "This proposal expired or has already been reviewed.",
      409,
    );
    if (req.body.decision === "reject") {
      await req.audit("Rejected", a.name, a.title);
      return res.json({ text: "Change rejected." });
    }
    const { link, agent } = await req.link(a.link);
    ensure(
      link.rev === a.revAt &&
        link.writable &&
        !link.paired &&
        typeof agent.change === "function" &&
        ((link.kind === "Docker" &&
          a.target?.type === "Container" &&
          a.replicas == null) ||
          (link.kind === "Kubernetes" &&
            a.target?.type === "Deployment" &&
            Number.isInteger(a.replicas) &&
            a.replicas >= 1 &&
            a.replicas <= 20)),
      "Connection changed. Request a fresh proposal.",
      409,
    );
    await req.audit("Approved", link.name, a.title);
    let text;
    try {
      const current = (await agent.inventory()).find(
        (r) => r.id === a.target.id,
      );
      ensure(
        current &&
          current.name === a.target.name &&
          current.type === a.target.type &&
          (current.desired ?? null) === (a.target.desired ?? null) &&
          current.state === a.target.state,
        "Target changed. Request a fresh proposal.",
        409,
      );
      await step(a.title, async () => {
        const fresh = await req.space.get("link", link._id);
        ensure(
          fresh?.rev === link.rev && fresh.writable && !fresh.paired,
          "Connection changed. Request a fresh proposal.",
          409,
        );
        await req.assertSession();
        return agent.change(current, a.replicas);
      });
      const after = (
        await step("Verify resource", () => agent.inventory())
      ).find((r) => r.id === current.id);
      const ok = a.replicas
        ? after?.desired === a.replicas && after?.ready === a.replicas
        : after?.state === "running" && !after.issue;
      text = ok
        ? "Verified current state"
        : "Change submitted. Readiness not yet confirmed";
      await req.audit(text, link.name, a.title);
    } catch (e) {
      await req.audit("Change unconfirmed", link.name, a.title);
      throw e;
    }
    await req.space.add(
      "chat",
      req.scrub({
        message: a.title,
        text,
        trace: req.trace,
        link: a.link,
        thread: a.thread,
        steps: [
          "Approved change",
          "Rechecked target",
          "Submitted operation",
          text,
        ],
      }),
      uuid(),
      req.user.demo ? hours : 0,
    );
    res.json({ text });
  });
}
module.exports = { registerActionRoutes };
