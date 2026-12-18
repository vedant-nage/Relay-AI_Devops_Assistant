const { environmentFindings } = require("./environment");
const rules = [
  [
    /SQLSTATE[ :]+42P01|relation ["'][^"']+["'] does not exist/i,
    "Database schema missing",
    "Check applied migrations and the database schema before retrying.",
  ],
  [
    /HTTP(?:\/\d(?:\.\d)?)? 409\b|409 Conflict/i,
    "Application conflict (HTTP 409)",
    "Check the response error code and business constraints; a conflict is not an outage.",
  ],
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
// JSON request payloads, headers, URLs and arbitrary fields are never searched.
function parseRecord(line) {
  const body = line.replace(/^\d{4}-\d\d-\d\dT\S+\s+/, "");
  if (!body.trimStart().startsWith("{")) return { text: body };
  try {
    const r = JSON.parse(body);
    if (!r || typeof r !== "object" || Array.isArray(r)) return { text: "" };
    const code = r.err?.code ?? r.error?.code ?? r.code;
    const status = r.res?.statusCode ?? r.statusCode;
    const method = r.req?.method;
    const url = r.req?.url;
    // Route is used locally for correlation only; never emitted.
    const route =
      typeof url === "string" &&
      url.startsWith("/") &&
      url.length <= 2048 &&
      typeof method === "string" &&
      /^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method)
        ? method + " " + url.split("?")[0]
        : null;
    const parts = [];
    if (typeof code === "string" && /^(?:[A-Z0-9_]{1,40})$/.test(code))
      parts.push(/^[0-9A-Z]{5}$/.test(code) ? "SQLSTATE " + code : code);
    if (Number.isInteger(status) && status >= 400 && status <= 599)
      parts.push("HTTP " + status);
    // Pino's error fields/messages are inspected locally, never forwarded.
    if (r.level >= 50 || r.level === "error" || r.err || r.error) {
      for (const value of [r.err?.message, r.error?.message, r.msg])
        if (typeof value === "string") parts.push(value.slice(0, 2048));
    }
    return { text: parts.join("\n"), route, status };
  } catch {
    // A malformed structured record must not make embedded secrets searchable.
    return { text: "" };
  }
}
const requestEvents = new Set([
  "API authentication failed",
  "Application conflict (HTTP 409)",
]);
const infrastructure = new Set([
  "Database authentication failed",
  "Database schema missing",
  "Dependency timeout",
  "Redis connection refused",
  "Image pull failed",
  "Container restart loop",
  "Memory pressure",
  "Scheduling blocked",
  "Port conflict",
  "Connection refused",
  "Name resolution failed",
  "Docker unavailable",
  "Cloud access denied",
]);
function category(title) {
  if (requestEvents.has(title)) return "request";
  if (infrastructure.has(title) || title.startsWith("Environment variable "))
    return "infrastructure";
  return "application";
}
function makeReport(findings, originalChars) {
  findings = findings.map((f) => ({ ...f, category: category(f.title) }));
  const rootCause =
    findings.find(
      (f) => f.title !== "Container restart loop" && f.category !== "request",
    )?.title ||
    findings.find((f) => f.category === "request")?.title ||
    null;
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
  return { rootCause, findings, evidence, evidenceVersion: 1, originalChars };
}
function diagnose(text, entries) {
  const source = text
    .split(/\r?\n/)
    .map((line) => parseRecord(line).text)
    .join("\n");
  const findings = rules
    .filter(([re]) => re.test(source))
    .map(([, title, next]) => ({ title, next }));
  findings.unshift(...environmentFindings(source, entries));
  return makeReport(findings, text.length);
}
module.exports = { diagnose, redact, parseRecord, makeReport, category };
