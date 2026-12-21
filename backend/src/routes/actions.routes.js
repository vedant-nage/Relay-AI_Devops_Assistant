const { ensure } = require("../utils/ensure");
const { uuid } = require("../storage/store");
const { hours } = require("../config/session");
const { verifyRemediation } = require("../monitoring/remediation-verification");
const { step } = require("../monitoring/trace");
function registerActionRoutes(app) {
  app.post("/api/actions/:id", async (req, res) => {
    ensure(
      req.workspaceRole === "owner",
      "Only workspace owners can approve changes.",
      403,
    );
    ensure(
      ["approve", "reject"].includes(req.body.decision),
      "Choose approve or reject.",
    );
    await req.assertSession();
    const a = await req.space.get("action", req.params.id);
    ensure(
      a &&
        a.until > Date.now() &&
        a.authVersion === req.authVersion &&
        [undefined, "pending", "checking"].includes(a.status),
      "This proposal expired or has already been reviewed.",
      409,
    );
    if (req.body.decision === "reject") {
      ensure(
        await req.space.update(a, { status: "cancelled" }),
        "Approval status changed. Reload before attempting cancellation.",
        409,
      );
      await req.audit("Rejected", a.name, a.title);
      return res.json({ text: "Change rejected." });
    }
    ensure(
      a.status !== "checking" &&
        (await req.space.update(a, { status: "checking" })),
      "This proposal is already being reviewed.",
      409,
    );
    let text,
      verification,
      startedAt,
      dispatched = false;
    const finish = async (status) => {
      const latest = await req.space.get("action", a._id);
      if (latest && ["checking", "dispatching"].includes(latest.status))
        await req.space.update(latest, { status });
    };
    try {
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
        const approval = await req.space.get("action", a._id);
        ensure(
          approval?.status === "checking" &&
            approval.until > Date.now() &&
            approval.authVersion === req.authVersion &&
            (await req.space.update(approval, { status: "dispatching" })),
          "Change was cancelled, expired or already dispatched.",
          409,
        );
        // The conditional transition is the point of no return. Do not retry.
        dispatched = true;
        startedAt = Date.now();
        return agent.change(current, a.replicas);
      });
      const recheck = async () => {
        await req.assertSession();
        const fresh = await req.space.get("link", link._id);
        ensure(
          fresh &&
            (req.user.demo || fresh.rev === link.rev) &&
            fresh.writable &&
            !fresh.paired,
          "Connection changed during verification.",
          409,
        );
      };
      verification = await step("Verify resource readiness", () =>
        verifyRemediation({
          agent,
          target: current,
          replicas: a.replicas,
          recheck,
          startedAt,
        }),
      );
      text = verification.text;
      await finish("submitted");
      if (!req.user.demo) {
        try {
          await require("../incidents/history").recordVerification(
            req.space,
            link,
            current,
            verification.status,
          );
        } catch {
          /* History failure must not change remediation outcome. */
        }
      }
      await req.audit(text, link.name, a.title);
    } catch (e) {
      await finish(dispatched ? "uncertain" : "failed");
      await req.audit(
        dispatched ? "Change unconfirmed" : "Change not dispatched",
        a.name,
        a.title,
      );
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
    res.json({ text, verification: verification.status });
  });
}
module.exports = { registerActionRoutes };
