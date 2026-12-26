const { redact, diagnose } = require("../diagnostics/analyze");
const { ensure } = require("../utils/ensure");
const { prepareIncident } = require("./incident");
function select(rows, message, last) {
  const s = message.toLowerCase();
  const words = s.replace(/[.?!]+$/, "").match(/[a-z0-9_.-]+/g) || [];
  const matches = rows.filter((r) => words.includes(r.name.toLowerCase()));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) return;
  if (
    /\b(it|that|this|same|its)\b/.test(s) ||
    /^(show )?(logs|why)\??$/.test(s)
  )
    return rows.find((r) => r.id === last);
  if (
    /why|diagnos|investigate|troubleshoot/.test(s) &&
    /unhealthy|failing|broken|restarting/.test(s)
  )
    return rows.find((r) => r.issue);
}
async function investigate({ message, agent, link, last, propose, original }) {
  const s = message.toLowerCase();
  const kind = link.kind;
  if (/^(?:prepare|summarize) incident report[.!?]?$/.test(s.trim()))
    return prepareIncident(agent);
  const extra =
    kind === "Docker"
      ? "images"
      : kind === "AWS"
        ? "buckets"
        : kind === "Kubernetes"
          ? "nodes|services"
          : "(?!)";
  const detail = s.match(new RegExp("\\b(" + extra + ")\\b"));
  const writing =
    /\b(restart|scale)\b/.test(s) &&
    !/^(why|how|what|explain|diagnose|investigate|inspect)\b/.test(s.trim());
  if (/^(hi|hello|help|what can you do)[!.? ]*$/.test(s.trim()))
    return {
      text:
        "I can check " +
        link.name +
        ", investigate a specific resource and summarize the evidence. Select a suggestion below to begin.",
    };
  if (
    /\b(delete|destroy|remove|terminate|stop|kill|deploy|shutdown|reboot)\b/.test(
      s,
    )
  )
    return {
      text: "That operation is unavailable. You can inspect resources and review supported changes here.",
    };
  if (detail && !writing) {
    const values = await agent.extra(detail[1]);
    return {
      text: values.length + " " + detail[1] + " found.",
      evidence: redact(values.slice(0, 100).join("\n")).slice(0, 2400),
      steps: ["Listed " + detail[1]],
    };
  }
  const rows = await agent.inventory();
  const target =
    original && s.startsWith("investigate")
      ? select(rows, original, last)
      : select(rows, message, last);
  const steps = ["Listed " + rows.length + " resources on " + link.name];
  if (writing) {
    if (!propose)
      return { text: "Only explicit change requests can create a proposal." };
    if (/\b(never|avoid|without|not|don.t|cancel)\b/.test(s))
      return { text: "No change proposed." };
    if (!link.writable)
      return {
        text: "This connection is read-only. No change was made.",
        steps,
      };
    if (!target)
      return { text: "Name one exact resource to preview the change.", steps };
    let replicas;
    if (
      kind === "Kubernetes" &&
      target.type === "Deployment" &&
      /\bscale\b/.test(s)
    ) {
      replicas = Number(s.match(/\bto\s+(\d+)\b/)?.[1]);
      ensure(
        Number.isInteger(replicas) && replicas >= 1 && replicas <= 20,
        "Choose a replica count from 1 to 20.",
      );
      ensure(replicas !== target.desired, "Already at that replica count.");
    } else if (
      kind !== "Docker" ||
      !/\brestart\b/.test(s) ||
      target.type !== "Container"
    )
      return {
        text: "Only container restarts and deployment scaling are supported.",
        steps,
      };
    const title = replicas
      ? "Scale " +
        target.name +
        " from " +
        target.desired +
        " to " +
        replicas +
        " replicas"
      : "Restart " + target.name;
    const proposal = await propose({ title, target, replicas });
    return {
      text:
        "Review this change on " +
        link.name +
        ". " +
        (replicas
          ? "Replica changes affect capacity and cost."
          : "Active requests may be interrupted.") +
        " Nothing has run yet.",
      proposal: proposal._id,
      target: target.id,
      steps,
    };
  }
  if (target) {
    const result = await agent.inspect(target);
    const findings = result.findings || [];
    return {
      text:
        target.name +
        " · " +
        result.signal +
        ". " +
        (findings.length
          ? (result.rootCause
              ? (findings.find((f) => f.title === result.rootCause)
                  ?.category === "request"
                  ? "Observed request event: "
                  : "Leading hypothesis (not confirmed): ") +
                result.rootCause +
                ". "
              : result.assessment?.status === "ambiguous"
                ? "Multiple possible causes; evidence does not identify a single cause. "
                : "") +
            findings
              .map(
                (f) =>
                  (f.title === result.rootCause ? "" : f.title + ". ") + f.next,
              )
              .join(" ")
          : result.status === "unknown"
            ? "Logs unavailable; recovery is not verified."
            : "No known error pattern matched the available evidence.") +
        (result.assessment?.logsAvailable === false && findings.length
          ? " Logs unavailable; evidence is incomplete."
          : "") +
        (result.recoveries?.length
          ? " Later successful reads of the affected endpoint observed: " +
            result.recoveries.join(", ") +
            ". This is not proof of complete service health."
          : ""),
      target: target.id,
      steps: steps.concat(result.steps),
      evidence: result.evidence
        ? (result.evidenceVersion === 1
            ? result.evidence
            : diagnose(result.evidence).evidence
          ).slice(0, 2400)
        : "",
    };
  }
  if (/why|diagnos|investigate|logs?|troubleshoot|inspect/.test(s))
    return {
      text: "Which resource should I inspect? Select a name below.",
      steps,
      rows: rows.slice(0, 30),
    };
  if (
    !/show|list|get|status|running|stopped|containers?|pods?|instances?|deployments?|issues?|health|problems?|resources|alerts?|fail/.test(
      s,
    )
  )
    return {
      text: "Try a resource name or a check below. For open-ended troubleshooting, choose Ask AI with a configured model.",
    };
  let found = rows;
  if (/pods?\b/.test(s)) found = found.filter((r) => r.type === "Pod");
  if (/deployments?\b/.test(s))
    found = found.filter((r) => r.type === "Deployment");
  if (/unhealthy|fail|issues?|problem|alert/.test(s))
    found = found.filter((r) => r.issue);
  else if (/\brunning\b/.test(s))
    found = found.filter((r) => r.state.toLowerCase() === "running");
  else if (/stopped/.test(s))
    found = found.filter((r) => ["exited", "stopped"].includes(r.state));
  return {
    text:
      found.length +
      " matching resources on " +
      link.name +
      ". " +
      found.filter((r) => r.issue).length +
      " need attention." +
      (found.length > 30 ? " Showing the first 30." : ""),
    steps,
    rows: found.slice(0, 30),
  };
}
module.exports = { investigate };
