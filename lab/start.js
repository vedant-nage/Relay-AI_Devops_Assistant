const { randomBytes } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const name = "relay-lab-" + randomBytes(6).toString("hex");
const env = { ...process.env, LAB_PASSWORD: randomBytes(24).toString("hex") };
function compose(...args) {
  const result = spawnSync(
    "docker",
    ["compose", "--project-name", name, "-f", "compose.yaml", ...args],
    { env, cwd: __dirname, stdio: "inherit" },
  );
  if (result.error)
    console.error("Install Docker with Compose and start the local engine.");
  return result.status ?? 1;
}
if (compose("version") !== 0) process.exit(1);
console.log("Disposable project", name);
try {
  process.exitCode = compose(
    "up",
    "--build",
    "--abort-on-container-exit",
    "--exit-code-from",
    "runner",
  );
} finally {
  if (compose("down", "--volumes") !== 0) process.exitCode = 1;
}
