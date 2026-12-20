const { diagnose, makeReport } = require("../diagnostics/analyze");
const { analyzeWindow } = require("../diagnostics/window");
function decodeLogs(data, tty) {
  if (tty || !data.length || data[0] > 2) return data.toString();
  const parts = [];
  for (let i = 0; i < data.length;) {
    if (i + 8 > data.length || data[i] > 2 || data.readUIntBE(i + 1, 3) !== 0)
      throw Error("Invalid Docker log frame");
    const size = data.readUInt32BE(i + 4);
    i += 8;
    if (i + size > data.length) throw Error("Incomplete Docker log frame");
    parts.push(data.subarray(i, i + size));
    i += size;
  }
  return Buffer.concat(parts).toString();
}
function analyzeContainer(info, log, stats) {
  const unhealthy =
    info.State?.OOMKilled ||
    info.State?.Health?.Status === "unhealthy" ||
    (info.State?.Status && info.State.Status !== "running");
  const report = analyzeWindow(log || "", info.Config?.Env, {
    available: log != null,
    unhealthy,
  });
  if (info.State?.OOMKilled) {
    const oom = diagnose("OOMKilled", undefined, { source: "provider-state" })
      .findings[0];
    Object.assign(
      report,
      makeReport([oom, ...report.findings], report.originalChars, {
        available: log != null,
      }),
    );
    report.status = "active";
    report.recoveries = [];
  }
  const usage = stats?.memory_stats?.usage;
  const limit = stats?.memory_stats?.limit;
  if (
    Number.isFinite(usage) &&
    usage >= 0 &&
    Number.isFinite(limit) &&
    limit > 0 &&
    report.findings.some((f) => f.title === "Memory pressure")
  ) {
    const ratio = usage / limit;
    const metricContext =
      ratio >= 0.9
        ? "Current memory sample is near the reported limit; supports investigating pressure."
        : "Current memory sample is below 90% of the reported limit; does not rule out earlier pressure.";
    report.assessment.metricContext = metricContext;
    report.evidence += "\n" + metricContext;
  }
  return report;
}
module.exports = { decodeLogs, analyzeContainer };
