const { diagnose } = require("../diagnostics/analyze");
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
function analyzeContainer(info, log) {
  const unhealthy =
    info.State?.OOMKilled ||
    info.State?.Health?.Status === "unhealthy" ||
    (info.State?.Status && info.State.Status !== "running");
  const report = analyzeWindow(log || "", info.Config?.Env, {
    available: log != null,
    unhealthy,
  });
  if (info.State?.OOMKilled) {
    const oom = diagnose("OOMKilled").findings[0];
    report.findings = [
      oom,
      ...report.findings.filter((f) => f.title !== oom.title),
    ];
    report.rootCause = oom.title;
    report.status = "active";
    report.recoveries = [];
    report.evidence = "OOMKilled\n" + report.evidence;
  }
  return report;
}
module.exports = { decodeLogs, analyzeContainer };
