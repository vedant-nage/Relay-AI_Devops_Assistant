const { setTimeout: delay } = require("node:timers/promises");

// Two independent reads, with positive provider health evidence. A successful
// control-plane request or a running container alone is not application health.
async function verifyRemediation({
  agent,
  target,
  replicas,
  recheck,
  startedAt,
  pause = () => delay(1000),
}) {
  let consecutive = 0;
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await pause();
    await recheck();
    last = (await agent.inventory()).find(
      (r) =>
        r.id === target.id && r.type === target.type && r.name === target.name,
    );
    await recheck();
    const ready =
      last &&
      !last.issue &&
      last.health === "healthy" &&
      (replicas
        ? last.desired === replicas &&
          last.ready === replicas &&
          last.generationCurrent !== false
        : last.state === "running");
    consecutive = ready ? consecutive + 1 : 0;
  }
  if (consecutive < 2)
    return {
      status: "unconfirmed",
      text: "Change submitted. Stable readiness not yet confirmed.",
    };
  if (!replicas && typeof agent.logAnalysis === "function") {
    try {
      await recheck();
      const report = await agent.logAnalysis(last);
      await recheck();
      if (report.status === "active")
        return {
          status: "unconfirmed",
          text: "Change submitted. Resource ready, but application diagnostic signals remain.",
        };
      if (
        report.status === "recovered" &&
        report.recoveryAt >= startedAt &&
        report.recoveryAt <= Date.now()
      )
        return {
          status: "recovery-observed",
          text: "Verified resource readiness and observed matching application recovery after the change. Complete service health is not established.",
        };
    } catch {
      // A log read failure never becomes positive evidence.
      await recheck();
    }
  }
  return {
    status: "resource-ready",
    text: "Verified resource readiness across two checks. Application recovery not confirmed.",
  };
}
module.exports = { verifyRemediation };
