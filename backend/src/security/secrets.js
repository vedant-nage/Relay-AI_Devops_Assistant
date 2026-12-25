const MARKER = "[credential removed]";
const sensitiveField =
  /^(?:token|key|accessKeyId|secretAccessKey|sessionToken|password|cert|ca)$/i;

// High-confidence token formats can appear in provider output even when Relay
// has never been configured with that credential. Keep this narrow: pairing
// tokens and ordinary resource identifiers must still round-trip unchanged.
function redactKnownTokens(value) {
  return value
    .replace(
      /\b(?:xsmtpsib-|xkeysib-|gh[pousr]_|github_pat_|xox[baprs]-|gsk_|sk-|AIza)[A-Za-z0-9_-]{12,}\b/g,
      MARKER,
    )
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, MARKER)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, MARKER)
    .replace(
      /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi,
      MARKER,
    )
    .replace(
      /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi,
      "$1" + MARKER + "@",
    );
}

// Request-scoped values only. Never cache decrypted credentials across requests.
function createSecretFilter(env = {}) {
  const values = new Set();
  function add(value) {
    if (typeof value !== "string" || !value.trim()) return;
    const variants = [value, value.trim(), JSON.stringify(value).slice(1, -1)];
    try {
      variants.push(encodeURIComponent(value));
    } catch {}
    for (const text of variants) if (text.length >= 4) values.add(text);
    // PEM data may be logged one line at a time.
    if (/-----BEGIN/.test(value))
      for (const line of value.split(/\r?\n/))
        if (line.length >= 16 && !line.startsWith("-----")) values.add(line);
  }
  for (const key of [
    "VAULT_KEY",
    "BACKUP_KEY",
    "GROQ_API_KEY",
    "QDRANT_API_KEY",
    "INVITE_CODE",
    "MONGO_URL",
    "SMTP_PASSWORD",
    "BREVO_API_KEY",
    "SMTP_USER",
  ])
    add(env[key]);
  try {
    if (env.MONGO_URL) {
      const url = new URL(env.MONGO_URL);
      add(url.password);
      add(decodeURIComponent(url.password));
    }
  } catch {}
  function addCredentials(credentials) {
    for (const [field, value] of Object.entries(credentials || {}))
      if (sensitiveField.test(field)) add(value);
  }
  function text(value) {
    let result = value;
    for (const secret of [...values].sort((a, b) => b.length - a.length))
      result = result.split(secret).join(MARKER);
    return redactKnownTokens(result);
  }
  function scrub(value) {
    if (typeof value === "string") return text(value);
    if (Array.isArray(value)) return value.map(scrub);
    if (
      value &&
      typeof value === "object" &&
      Object.getPrototypeOf(value) === Object.prototype
    )
      return Object.fromEntries(
        Object.entries(value).map(([key, val]) => [key, scrub(val)]),
      );
    return value;
  }
  return { add, addCredentials, text, scrub };
}
module.exports = { createSecretFilter, redactKnownTokens };
