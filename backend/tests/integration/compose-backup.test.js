const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const supported = ["linux"].includes(process.platform) &&
  spawnSync("bash", ["-c", "command -v flock"], { stdio: "ignore" }).status === 0;

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "relay-compose-backup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "deploy/backup");
  fs.mkdirSync(folder, { recursive: true });
  const script = path.join(folder, "compose-backup.sh");
  fs.copyFileSync(path.resolve(__dirname, "../../../deploy/backup/compose-backup.sh"), script);
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const log = path.join(root, "calls");
  fs.writeFileSync(path.join(bin, "docker"), `#!/bin/bash
case "$*" in
  "compose ps --status running --services relay") echo "ps" >> "$CALL_LOG"; if [[ "$MOCK_STOPPED" != 1 ]]; then echo relay; fi ;;
  "compose run --rm --no-deps backup node -e "*) echo "preflight" >> "$CALL_LOG"; [[ "$MOCK_PREFLIGHT_FAIL" != 1 ]] ;;
  "compose stop relay") echo "stop" >> "$CALL_LOG" ;;
  "compose start relay") echo "start" >> "$CALL_LOG" ;;
  "compose run --rm --no-deps backup node scripts/database-backup.js create --writers-stopped") echo "backup" >> "$CALL_LOG"; [[ "$MOCK_BACKUP_FAIL" != 1 ]] ;;
  *) exit 99 ;;
esac
`, { mode: 0o700 });
  function run(env = {}, args = ["--confirm-exclusive-writer"]) {
    const result = spawnSync("bash", [script, ...args], {
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, CALL_LOG: log, ...env },
      encoding: "utf8",
    });
    return { status: result.status, calls: fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [] };
  }
  return run;
}
test("Compose maintenance refuses implicit downtime", { skip: !supported }, (t) => {
  assert.deepEqual(fixture(t)({}, []), { status: 2, calls: [] });
});
test("Compose maintenance stops then restarts Relay after backup failure", { skip: !supported }, (t) => {
  assert.deepEqual(fixture(t)({ MOCK_BACKUP_FAIL: "1" }), {
    status: 1, calls: ["ps", "preflight", "stop", "backup", "start"],
  });
});
test("Compose maintenance preflight failure does not stop Relay", { skip: !supported }, (t) => {
  assert.deepEqual(fixture(t)({ MOCK_PREFLIGHT_FAIL: "1" }), {
    status: 1, calls: ["ps", "preflight"],
  });
});
test("Compose maintenance leaves a previously stopped Relay stopped", { skip: !supported }, (t) => {
  assert.deepEqual(fixture(t)({ MOCK_STOPPED: "1" }), {
    status: 0, calls: ["ps", "preflight", "backup"],
  });
});
