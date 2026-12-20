const { diagnose } = require("../diagnostics/analyze");
const { encodeMarkers } = require("../diagnostics/markers");

// Provider reports can contain customer-specific values. Only the shared fixed
// diagnostic vocabulary is included in the report that can be sent to a model.
function labels(titles) {
  return diagnose(encodeMarkers(titles)).findings.map(
    ({ title, category }) => title + " (" + category + ")",
  );
}
const statuses = new Set([
  "active",
  "recovered",
  "observed",
  "unknown",
  "no-signal",
]);
const MAX_RESOURCES = 3;
async function prepareIncident(agent) {
  const rows = await agent.inventory();
  const unhealthy = rows.filter((row) => row.issue);
  const selected = unhealthy.slice(0, MAX_RESOURCES);
  const localNames = [],
    summaries = [];
  for (const [index, row] of selected.entries()) {
    const prefix = "Resource " + (index + 1);
    localNames.push(prefix + ": " + row.name);
    try {
      const report = await agent.inspect(row);
      const findings =
        Array.isArray(report.findings) && report.findings.length
          ? report.findings
          : diagnose(typeof report.evidence === "string" ? report.evidence : "")
              .findings;
      const signals = labels(findings.map((f) => f.title));
      const recoveries = labels(
        Array.isArray(report.recoveries) ? report.recoveries : [],
      );
      const status = statuses.has(report.status) ? report.status : "unknown";
      const leading =
        report.assessment?.status === "hypothesis"
          ? labels([report.rootCause])
          : [];
      const assessment =
        report.assessment?.status === "ambiguous"
          ? "\nMultiple possible causes; no single cause identified."
          : leading.length
            ? "\nLeading hypothesis: " + leading.join("; ")
            : "";
      summaries.push(
        prefix +
          " · " +
          status +
          "\n" +
          (signals.length
            ? "Observed: " + signals.join("; ")
            : "No recognized signal.") +
          assessment +
          (recoveries.length
            ? "\nLater successful read: " + recoveries.join("; ")
            : ""),
      );
    } catch {
      summaries.push(prefix + " · unknown\nInspection unavailable.");
    }
  }
  const evidence = [
    "Inventory: " +
      rows.length +
      " resources; " +
      unhealthy.length +
      " flagged.",
    "Inspected " +
      selected.length +
      " flagged resources. No dependency topology was collected.",
    ...summaries,
    unhealthy.length > MAX_RESOURCES
      ? "Other flagged resources were not inspected."
      : "",
    "Signals are observations, not proof of causation or complete health.",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2400);
  return {
    text: selected.length
      ? "Incident evidence prepared locally. Review the anonymous summary before asking AI to correlate possible causes.\n" +
        localNames.join("\n")
      : "No resources were flagged by this inventory. This does not prove complete health.",
    evidence,
    evidenceVersion: 1,
    steps: [
      "Read resource inventory",
      "Inspected " + selected.length + " flagged resources",
      "Prepared anonymous evidence locally",
    ],
  };
}
module.exports = { prepareIncident };
