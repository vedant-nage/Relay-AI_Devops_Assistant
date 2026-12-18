const MARKER = "[credential removed]";
const sensitiveField =
  /^(?:token|key|accessKeyId|secretAccessKey|sessionToken|password|cert|ca)$/i;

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
    "INVITE_CODE",
    "MONGO_URL",
    "SMTP_PASSWORD",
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
    return result;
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
module.exports = { createSecretFilter };
