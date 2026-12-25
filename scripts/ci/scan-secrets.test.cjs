const assert = require("node:assert/strict");
const { test } = require("node:test");
const { inspect } = require("./scan-secrets.cjs");
const scan = (file, contents = "") => inspect(file, Buffer.from(contents));
test("detects credential formats while reporting rule names rather than matched values", () => {
  const token = "ghp_" + "A".repeat(36);
  assert.deepEqual(scan("backend/test.js", token), ["GitHub token"]);
  assert.deepEqual(scan("README.md", "AKIA" + "B".repeat(16)), [
    "AWS access key",
  ]);
  assert.deepEqual(scan("config", "VAULT_KEY=" + "f".repeat(64)), [
    "Relay encryption key",
  ]);
});
test("blocks sensitive files including binary archives but permits safe examples", () => {
  for (const file of [
    "backend/.env.production",
    ".vault-key",
    "workspace.db-wal",
    "backups/file",
    "archive.relay-backup",
    "server.key",
  ])
    assert.ok(scan(file, "\0").includes("Sensitive file path"));
  assert.deepEqual(scan(".env.example", "# VAULT_KEY="), []);
});
test("does not mistake ordinary resource identifiers or PEM marker alone for a secret", () => {
  assert.deepEqual(scan("test.js", "a".repeat(48)), []);
  assert.deepEqual(scan("test.js", "-----BEGIN PRIVATE KEY-----"), []);
});

test("blocks literal credential assignments and permits empty environment examples", () => {
  assert.deepEqual(scan("config.txt", "BREVO_API_KEY=" + "fixture-value"), ["Nonempty credential environment assignment"]);
  assert.deepEqual(scan("config.txt", "SMTP_PASSWORD=" + "fixture-value"), ["Nonempty credential environment assignment"]);
  assert.deepEqual(scan(".env.example", 'QDRANT_API_KEY=\nINVITE_CODE=""\n# SMTP_PASSWORD=placeholder'), []);
  assert.deepEqual(scan("compose.yml", "SMTP_PASSWORD=${SMTP_PASSWORD}"), []);
});

test("allows only two exact historical README examples, not actual values or other files", () => {
  assert.deepEqual(scan("README.md", "OPENAI_API_KEY=your_api_key\nAWS_SECRET_ACCESS_KEY=your_secret_key"), []);
  assert.deepEqual(scan("config.txt", "OPENAI_API_KEY=your_api_key"), ["Nonempty credential environment assignment"]);
  assert.deepEqual(scan("README.md", "OPENAI_API_KEY=your_api_key_extra"), ["Nonempty credential environment assignment"]);
  assert.deepEqual(scan("README.md", "OPENAI_API_KEY=your_api_key\nSMTP_PASSWORD=fixture-value"), ["Nonempty credential environment assignment"]);
});
