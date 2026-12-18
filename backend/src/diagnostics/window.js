const { diagnose, parseRecord, makeReport } = require("./analyze");

// Only an observed successful read of the same endpoint can resolve these
// specific failures. Silence, unrelated successes and request conflicts cannot.
const recoverable = new Set([
  "Database authentication failed",
  "Database schema missing",
  "Connection refused",
  "Redis connection refused",
  "Dependency timeout",
  "Name resolution failed",
]);

function analyzeWindow(
  logs,
  entries,
  { available = true, unhealthy = false } = {},
) {
  const active = new Map(),
    recovered = new Map();
  // Docker timestamps preserve stdout/stderr chronology; otherwise keep input order.
  const lines = logs
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => ({
      line,
      index,
      timestamp: line.match(/^(\d{4}-\d\d-\d\dT\S+)\s/)?.[1],
    }));
  if (lines.every((l) => l.timestamp))
    lines.sort(
      (a, b) => a.timestamp.localeCompare(b.timestamp) || a.index - b.index,
    );
  for (const { line } of lines) {
    const record = parseRecord(line);
    const findings = diagnose(record.text, entries).findings;
    for (const finding of findings) {
      const route = record.route || "";
      const key = finding.title + "\0" + route;
      active.set(key, { finding, route });
      recovered.delete(key);
    }
    if (
      !unhealthy &&
      findings.length === 0 &&
      Number.isInteger(record.status) &&
      record.status >= 200 &&
      record.status < 300 &&
      /^(GET|HEAD) /.test(record.route || "")
    ) {
      for (const [key, fault] of active) {
        if (
          fault.route === record.route &&
          recoverable.has(fault.finding.title)
        ) {
          active.delete(key);
          recovered.set(key, fault.finding);
        }
      }
    }
  }
  const findings = [
    ...new Map(
      [...active.values()].map((f) => [f.finding.title, f.finding]),
    ).values(),
  ];
  const recoveries = [
    ...new Set([...recovered.values()].map((f) => f.title)),
  ].filter((title) => !findings.some((f) => f.title === title));
  const report = makeReport(findings, logs.length);
  if (recoveries.length)
    report.evidence +=
      "\nLater successful read observed: " + recoveries.join(", ");
  return {
    ...report,
    recoveries,
    status: !available
      ? "unknown"
      : unhealthy || findings.some((f) => f.category !== "request")
        ? "active"
        : recoveries.length
          ? "recovered"
          : findings.length
            ? "observed"
            : "no-signal",
  };
}
module.exports = { analyzeWindow, recoverable };
