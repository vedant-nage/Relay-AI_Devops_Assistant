const { redactKnownTokens } = require("../security/secrets");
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
  return redactKnownTokens(text)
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
    const codeText =
      typeof code === "string" && /^(?:[A-Z0-9_]{1,40})$/.test(code)
        ? /^[0-9A-Z]{5}$/.test(code)
          ? "SQLSTATE " + code
          : code
        : null;
    if (codeText) parts.push(codeText);
    if (Number.isInteger(status) && status >= 400 && status <= 599)
      parts.push("HTTP " + status);
    // Pino's error fields/messages are inspected locally, never forwarded.
    if (r.level >= 50 || r.level === "error" || r.err || r.error) {
      for (const value of [r.err?.message, r.error?.message, r.msg])
        if (typeof value === "string") parts.push(value.slice(0, 2048));
    }
    return {
      text: parts.join("\n"),
      route,
      status,
      code: codeText,
    };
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
// Evidence strength is ordinal, not a probability or a root-cause guarantee.
const sources = {
  "provider-state": { rank: 4, label: "Provider state" },
  "configuration-check": { rank: 3, label: "Container configuration check" },
  "error-code": { rank: 2, label: "Structured error code" },
  "http-status": { rank: 1, label: "HTTP response status" },
  "log-pattern": { rank: 1, label: "Recognized log pattern" },
  "connector-marker": { rank: 1, label: "Connector-reported signal" },
};
function observeRecord(record, entries, sourceOverride) {
  const matches = rules
    .filter(([re]) => re.test(record.text))
    .map(([re, title, next]) => ({
      title,
      next,
      observations: [
        {
          source:
            sourceOverride ||
            (record.code && re.test(record.code)
              ? "error-code"
              : Number.isInteger(record.status) &&
                  re.test("HTTP " + record.status)
                ? "http-status"
                : "log-pattern"),
          count: 1,
        },
      ],
    }));
  return [
    ...environmentFindings(record.text, entries).map((f) => ({
      ...f,
      observations: [
        {
          source:
            sourceOverride ||
            (entries != null && !f.title.endsWith("— present")
              ? "configuration-check"
              : "log-pattern"),
          count: 1,
        },
      ],
    })),
    ...matches.filter(
      (f) =>
        f.title !== "Connection refused" ||
        !matches.some((x) => x.title === "Redis connection refused"),
    ),
  ];
}
function mergeFindings(findings) {
  const result = new Map();
  for (const f of findings) {
    const prev = result.get(f.title);
    if (
      !prev &&
      f.title.startsWith("Environment variable ") &&
      [...result.keys()].filter((t) => t.startsWith("Environment variable "))
        .length >= 8
    )
      continue;
    const observations = new Map(
      (prev?.observations || []).map((o) => [o.source, o.count]),
    );
    for (const o of f.observations || [{ source: "log-pattern", count: 1 }]) {
      if (!Object.hasOwn(sources, o.source)) continue;
      const prior = observations.get(o.source) || 0;
      observations.set(
        o.source,
        Math.min(
          10000,
          prior + (Number.isSafeInteger(o.count) && o.count > 0 ? o.count : 1),
        ),
      );
    }
    result.set(f.title, {
      title: f.title,
      next: f.next,
      category: category(f.title),
      observations: [...observations].map(([source, count]) => ({
        source,
        count,
      })),
    });
  }
  return [...result.values()];
}
function makeReport(findings, originalChars, { available = true } = {}) {
  findings = mergeFindings(findings);
  const rank = (f) =>
    Math.max(0, ...f.observations.map((o) => sources[o.source].rank));
  // Repeated copies of a pattern increase its count, not its evidentiary strength.
  // A restart loop is a symptom; a request status alone is not an outage.
  const candidates = findings
    .filter(
      (f) =>
        f.category !== "request" &&
        f.title !== "Container restart loop" &&
        !f.title.endsWith("— present"),
    )
    .sort((a, b) => rank(b) - rank(a));
  const top = candidates.filter((f) => rank(f) === rank(candidates[0]));
  const requestOnly =
    findings.length > 0 && findings.every((f) => f.category === "request");
  const assessment = {
    status:
      top.length > 1
        ? "ambiguous"
        : top.length === 1
          ? "hypothesis"
          : requestOnly
            ? "request-only"
            : "insufficient",
    candidates: candidates.map((f) => ({
      title: f.title,
      supporting: f.observations.map(({ source, count }) => ({
        source,
        count,
      })),
      caveat: f.title.endsWith("— present")
        ? "Configuration contains this variable; missing configuration is not established."
        : "The observed signal does not establish causation.",
      strength:
        rank(f) >= 3
          ? "direct-observation"
          : rank(f) === 2
            ? "structured-signal"
            : "pattern-only",
    })),
    logsAvailable: available,
    limitation:
      "Observations support investigation; they do not establish causation or complete service health.",
  };
  const rootCause =
    top.length === 1 ? top[0].title : requestOnly ? findings[0].title : null;
  const evidence = [
    top.length > 1
      ? "Multiple equally supported hypotheses; no single cause identified."
      : top.length === 1
        ? "Leading hypothesis: " + rootCause
        : requestOnly
          ? "Request events only; outage not established."
          : "No specific cause identified.",
    ...findings.map(
      (f) =>
        f.title +
        (f.title === "Memory pressure"
          ? " (OOMKilled or memory-limit signal)"
          : "") +
        " — " +
        f.observations
          .map(
            (o) =>
              sources[o.source].label +
              (o.source === "connector-marker" ? "" : " (" + o.count + ")"),
          )
          .join(", "),
    ),
    !available ? "Logs unavailable; evidence is incomplete." : "",
    assessment.limitation,
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 2400);
  return {
    rootCause,
    findings,
    assessment,
    evidence,
    evidenceVersion: 1,
    originalChars,
  };
}
function diagnose(text, entries, { source } = {}) {
  const findings = mergeFindings(
    text
      .split(/\r?\n/)
      .flatMap((line) => observeRecord(parseRecord(line), entries, source)),
  );
  // Preserve stable public vocabulary order; ranking is separate.
  const order = new Map(rules.map(([, title], i) => [title, i]));
  findings.sort(
    (a, b) => (order.get(a.title) ?? -1) - (order.get(b.title) ?? -1),
  );
  return makeReport(findings, text.length);
}
module.exports = {
  diagnose,
  redact,
  parseRecord,
  makeReport,
  category,
  observeRecord,
  mergeFindings,
};
