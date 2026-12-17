const { environmentFindings } = require("./environment");
const rules = [
  [
    /ImagePullBackOff|ErrImagePull|manifest unknown|pull access denied/i,
    "Image pull failed",
    "Check the image tag, registry access and pull credentials.",
  ],
  [
    /CrashLoopBackOff|back-off restarting/i,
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
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,
      "[private key removed]",
    )
    .replace(
      /^.*(?:[A-Z_][A-Z0-9_]*\s*=|authorization|cookie|password|passwd|token|secret|api[-_ ]?key|bearer\s|AKIA[A-Z0-9]{16}|gh[pousr]_|gsk_|sk-[a-z0-9]{12}|:\/\/[^\s/]+@).*$/gim,
      "[sensitive line removed]",
    )
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, "[email]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[ip]");
}
function diagnose(text, entries) {
  const rows = [
    ...new Set(
      redact(text)
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const findings = rules
    .filter(([re]) => rows.some((s) => re.test(s)))
    .map(([, title, next]) => ({ title, next }));
  findings.unshift(...environmentFindings(text, entries));
  const rootCause =
    findings.find((f) => f.title !== "Container restart loop")?.title || null;
  const relevant = rows.filter(
    (s) =>
      rules.some(([re]) => re.test(s)) ||
      /warn|error|failed|exception|fatal|timeout/i.test(s),
  );
  const evidence = [...new Set([...relevant.slice(-15), ...rows.slice(-5)])]
    .map((s) => s.slice(0, 240))
    .join("\n")
    .slice(0, 2400);
  return { rootCause, findings, evidence, originalChars: text.length };
}
module.exports = { diagnose, redact };
