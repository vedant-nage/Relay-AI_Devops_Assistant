// Shared wire vocabulary. The paired connector never sends raw logs or routes,
// and the API accepts only exact known markers (including legacy snapshots).
const { diagnose } = require("./analyze");
const markers = [
  "SQLSTATE 28P01",
  "SQLSTATE 42P01",
  "HTTP 409",
  "HTTP 401",
  "MODULE_NOT_FOUND",
  "ETIMEDOUT",
  "Redis ECONNREFUSED",
  "OOMKilled",
  "CrashLoopBackOff",
  "ImagePullBackOff",
  "FailedScheduling",
  "EADDRINUSE",
  "ECONNREFUSED",
  "ENOTFOUND",
  "cannot connect to the docker daemon",
  "npm ERR! code ERESOLVE",
  "AccessDenied",
  "Missing environment variable DATABASE_URL",
];
const titles = markers.map((marker) => [
  marker,
  diagnose(marker).findings[0]?.title,
]);
function encodeMarkers(findings) {
  return titles
    .filter(([, title]) => findings.includes(title))
    .map(([marker]) => marker)
    .join("\n");
}
function decodeMarkers(value) {
  if (typeof value !== "string" || value.length > 500) return "";
  const allowed = new Set(markers);
  return [
    ...new Set(value.split(/\r?\n/).filter((line) => allowed.has(line))),
  ].join("\n");
}
module.exports = { encodeMarkers, decodeMarkers };
