const { environmentFindings } = require("./environment");
const rules = [
  [
    /password authentication failed for user|SQLSTATE[ :]+28P01/i,
    "Database authentication failed",
    "Verify the database role and credentials in the secret store.",
  ],
  [
    /HTTP(?:\/\d(?:\.\d)?)? 401\b|401 Unauthorized/i,
    "API authentication failed",
    "Check the authentication scheme and token expiry.",
  ],
  [
    /MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND/,
    "Missing application module",
    "Check the deployment artifact and installed dependencies.",
  ],
  [
    /ETIMEDOUT|upstream request timed out/i,
    "Dependency timeout",
    "Check upstream latency and timeout settings.",
  ],
  [
    /Redis.{0,40}ECONNREFUSED/i,
    "Redis connection refused",
    "Check the cache endpoint and service readiness.",
  ],

  [
    /ImagePullBackOff|ErrImagePull|manifest unknown|pull access denied/i,
    "Image pull failed",
    "Check the image tag, registry access and pull credentials.",
  ],
  [
    /CrashLoopBackOff|back-off restarting|repeated process exits/i,
    "Container restart loop",
    "Review the previous exit code, startup configuration and probe timings.",
  ],
  [
    /OOMKilled|out of memory|heap limit/i,
    "Memory pressure",
    "Compare peak memory with the container limit and recent workload changes.",
  ],
  [
    /FailedScheduling|Insufficient (cpu|memory)/i,
    "Scheduling blocked",
    "Compare resource requests with available node capacity and placement rules.",
  ],
  [
    /EADDRINUSE|port is already allocated|address already in use/i,
    "Port conflict",
    "Check the host port mapping and whether another service already uses it.",
  ],
  [
    /ECONNREFUSED|connection refused/i,
    "Connection refused",
    "Check the service name, listening port and dependency readiness.",
  ],
  [
    /ENOTFOUND|EAI_AGAIN|no such host/i,
    "Name resolution failed",
    "Verify the dependency hostname and DNS configuration.",
  ],
  [
    /cannot connect to the docker daemon/i,
    "Docker unavailable",
    "Check Docker Desktop or the active Docker context.",
  ],
  [
    /npm ERR! code ERESOLVE|unable to resolve dependency tree/i,
    "Dependency conflict",
    "Compare the peer dependency ranges with the lockfile.",
  ],
  [
    /AccessDenied|unauthorizedoperation|not authorized to perform/i,
    "Cloud access denied",
    "Verify the intended account, region and role with your administrator.",
  ],
];
function redact(text) {
  return text
    .replace(
      /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
      "[token removed]",
    )
    .replace(
      /\b(?:gh[pousr]_|github_pat_|xox[baprs]-|gsk_|sk-|AIza)[A-Za-z0-9_-]{12,}\b/g,
      "[credential removed]",
    )
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,
      "[private key removed]",
    )
    .replace(
      /^.*(?:[A-Z_][A-Z0-9_]*\s*=|authorization|cookie|password|passwd|token|secret|credential|private[-_ ]?key|api[-_ ]?key|bearer\s|AKIA[A-Z0-9]{16}|gh[pousr]_|gsk_|sk-[a-z0-9]{12}|:\/\/[^\s/]+@).*$/gim,
      "[sensitive line removed]",
    )
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, "[email]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]");
}
function diagnose(text, entries) {
  const findings = rules
    .filter(([re]) => re.test(text))
    .map(([, title, next]) => ({ title, next }));
  findings.unshift(...environmentFindings(text, entries));
  const rootCause =
    findings.find((f) => f.title !== "Container restart loop")?.title || null;
  // Only fixed diagnostic labels and validated variable names leave the analyzer.
  const evidence = findings.length
    ? findings
        .map(
          (f) =>
            f.title +
            (f.title === "Memory pressure"
              ? " (OOMKilled or memory-limit signal)"
              : ""),
        )
        .join("\n")
        .slice(0, 2400)
    : "No recognized diagnostic signals. Raw logs withheld.";
  return {
    rootCause,
    findings,
    evidence,
    evidenceVersion: 1,
    originalChars: text.length,
  };
}
module.exports = { diagnose, redact };
