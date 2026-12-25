// A deliberately narrow, offline check of tracked working-tree files.
// Never print matched credential text. Not a replacement for secret scanning
// across Git history or a comprehensive security review. See scan-history.cjs.
const { execFileSync } = require("node:child_process");
const { lstatSync, readFileSync } = require("node:fs");
const path = require("node:path");

const rules = [
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  [
    "GitHub token",
    /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/,
  ],
  ["Brevo token", /\b(?:xsmtpsib-|xkeysib-)[A-Za-z0-9_-]{30,}\b/],
  ["Groq token", /\bgsk_[A-Za-z0-9]{40,}\b/],
  ["Google API key", /\bAIza[A-Za-z0-9_-]{35}\b/],
  ["OpenAI token", /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/],
  ["Slack token", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  [
    "Nonempty credential environment assignment",
    /^\s*(?:AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|GITHUB_TOKEN|GROQ_API_KEY|OPENAI_API_KEY|SMTP_PASSWORD|BREVO_API_KEY|MONGO_ROOT_PASSWORD|MONGO_APP_PASSWORD|QDRANT_API_KEY|INVITE_CODE)[ \t]*=[ \t]*["']?[^\s"'#\$<][^\r\n]*$/im,
  ],
  [
    "Private key material",
    /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{32,}/,
  ],
  [
    "Relay encryption key",
    /^\s*(?:VAULT_KEY|BACKUP_KEY)\s*=\s*["']?[a-f0-9]{64}\b/im,
  ],
];

function sensitivePath(file) {
  const name = path.posix.basename(file).toLowerCase();
  return (
    name === ".env" ||
    (name.startsWith(".env.") && name !== ".env.example") ||
    name === ".vault-key" ||
    /\.sqlite3?(?:$|[-.])/.test(name) ||
    /^workspace\.db(?:$|[-.])/.test(name) ||
    /\.(?:pem|key|p12|pfx|relay-backup)$/.test(name) ||
    file.toLowerCase().split("/").includes("backups")
  );
}

function inspect(file, buffer) {
  const findings = [];
  if (sensitivePath(file)) findings.push("Sensitive file path");
  if (!buffer.includes(0)) {
    const source = buffer.toString("utf8");
    for (const [label, pattern] of rules) {
      // Two exact historical documentation placeholders were confirmed
      // illustrative, not credentials. Do not exempt other paths, values or
      // token-format detections.
      const candidate = label === "Nonempty credential environment assignment" && file === "README.md"
        ? source.replace(/^[ \t]*(?:OPENAI_API_KEY[ \t]*=[ \t]*your_api_key|AWS_SECRET_ACCESS_KEY[ \t]*=[ \t]*your_secret_key)[ \t]*\r?$/gim, "")
        : source;
      if (pattern.test(candidate)) findings.push(label);
    }
  }
  return findings;
}
function run() {
  const files = execFileSync("git", ["ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
  let findings = 0;
  for (const file of files) {
    // Do not follow tracked symlinks outside the checkout.
    const stat = lstatSync(file);
    if (!stat.isFile()) {
      console.error(
        "Unscanned tracked non-regular file:",
        JSON.stringify(file),
      );
      findings++;
      continue;
    }
    for (const label of inspect(file, readFileSync(file))) {
      console.error("Potential secret:", JSON.stringify(file), "-", label);
      findings++;
    }
  }
  if (findings) {
    console.error(
      "Secret check failed:",
      findings,
      "finding(s). Values omitted.",
    );
    return 1;
  }
  console.log("Tracked-file secret check passed (" + files.length + " files).");
  return 0;
}
if (require.main === module) process.exitCode = run();
module.exports = { inspect };
