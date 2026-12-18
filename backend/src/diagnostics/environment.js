// Inspect only keys explicitly implicated by a log message. Never return values.
function environmentFindings(text, entries) {
  const states = new Map();
  const values = new Set();
  for (const item of entries || []) {
    const i = item.indexOf("=");
    if (i > 0) {
      if (item.slice(i + 1).trim()) values.add(item.slice(i + 1).trim());
      states.set(
        item.slice(0, i),
        item.slice(i + 1).trim() ? "present" : "empty",
      );
    }
  }
  const issues = new Map();
  for (const line of text.split(/\r?\n/)) {
    const match =
      line
        .slice(0, 2048)
        .match(
          /\b(?:missing|required|invalid|unset|empty)\s+(?:required\s+)?(?:(?:environment variable|env var|env)\s*)?[:=]?\s*["'`]?([A-Z_][A-Z0-9_]{1,79})\b/i,
        ) ||
      line
        .slice(0, 2048)
        .match(
          /\b([A-Z_][A-Z0-9_]{1,79})\b["'`]?\s*(?:environment variable\s+)?(?:is\s+)?(?:missing|required|invalid|unset|empty|not (?:set|defined)|undefined)\b/i,
        );
    if (!match || !/^[A-Z_][A-Z0-9_]+$/.test(match[1])) continue;
    const key = match[1];
    if (
      values.has(key) ||
      key.length > 64 ||
      /^(?:AKIA|ASIA)[A-Z0-9]{16}$/.test(key)
    )
      continue;
    if (["ENV", "ENVIRONMENT", "VARIABLE"].includes(key)) continue;
    if (
      !line.match(/environment variable|env var|\benv\b/i) &&
      !key.includes("_") &&
      !["PORT", "HOST"].includes(key)
    )
      continue;
    const state =
      entries == null
        ? "reported by application"
        : states.get(key) || "absent from container configuration";
    issues.set(key, {
      title: "Environment variable " + key + " — " + state,
      next:
        state === "present"
          ? "Check the configured format and application loading order."
          : "Check the deployment configuration for " + key + ".",
    });
    if (issues.size >= 8) break;
  }
  return [...issues.values()];
}
module.exports = { environmentFindings };
