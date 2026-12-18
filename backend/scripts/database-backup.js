const fs = require("node:fs");
const {
  BackupError,
  createBackup,
  verifyBackup,
  restoreBackup,
} = require("../src/storage/backup");
const usage =
  "Usage: db:backup -- create [--writers-stopped] | verify <backup-file> | restore <backup-file> <new-target> [--writers-stopped]";
async function main() {
  if (fs.existsSync(".env")) process.loadEnvFile(".env");
  const args = process.argv.slice(2);
  const writersStopped = args.at(-1) === "--writers-stopped";
  if (writersStopped) args.pop();
  const [command, file, target] = args;
  let result;
  if (command === "create" && args.length === 1)
    result = await createBackup(process.env, { writersStopped });
  else if (command === "verify" && args.length === 2 && !writersStopped)
    result = verifyBackup(file, process.env);
  else if (command === "restore" && args.length === 3)
    result = await restoreBackup(file, target, process.env, { writersStopped });
  else throw new BackupError(usage);
  // Only safe filenames, counts and timestamps. No URI, credentials or raw
  // driver exception should ever be included in backup logs.
  console.log(JSON.stringify(result));
}
main().catch((error) => {
  console.error(
    error instanceof BackupError
      ? error.message
      : "Database backup operation failed. Check keys, database access, files and free space; any incomplete restore target must remain offline.",
  );
  process.exitCode = 1;
});
