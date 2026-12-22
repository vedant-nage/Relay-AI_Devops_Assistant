// Read-only inspection of every local reachable commit and blob path.
// Run against a fresh authenticated mirror, not a reconstructed snapshot.
// This intentionally shares the narrow working-tree secret rules and never
// prints matched contents. It cannot establish whether a key is revoked.
const { execFileSync } = require("node:child_process");
const { inspect } = require("./scan-secrets.cjs");

const MAX_BLOB = 32 * 1024 * 1024;
function scanHistory(repo = process.cwd(), log = console.log) {
  const git = (...args) =>
    execFileSync("git", ["-C", repo, ...args], {
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1" },
    });

  if (git("rev-parse", "--is-shallow-repository").toString().trim() !== "false")
    throw new Error("Shallow history is not sufficient; use a complete mirror.");

  const commits = git("rev-list", "--all").toString().trim().split("\n").filter(Boolean);
  if (!commits.length) throw new Error("No reachable commits to inspect.");
  const refs = git("for-each-ref", "--format=%(refname) %(objecttype)").toString().trim().split("\n").filter(Boolean);
  let findings = 0, binary = 0, skipped = 0;
  const seen = new Set();
  const sizes = new Map();
  const report = (commit, file, labels) => {
    for (const label of labels) {
      findings++;
      log("Potential secret: " + commit.slice(0, 12) + " " + JSON.stringify(file) + " — " + label);
    }
  };
  for (const commit of commits) {
    report(commit, "(commit message)", inspect("message.txt", git("show", "-s", "--format=%B", commit)));
    for (const row of git("ls-tree", "-rz", commit).toString().split("\0").filter(Boolean)) {
      const split = row.indexOf("\t");
      const [, type, sha] = row.slice(0, split).split(" ");
      const file = row.slice(split + 1);
      if (type !== "blob") {
        skipped++;
        log("Unscanned non-blob: " + commit.slice(0, 12) + " " + JSON.stringify(file));
        continue;
      }
      const identity = sha + "\0" + file;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const size = sizes.has(sha) ? sizes.get(sha) : Number(git("cat-file", "-s", sha).toString());
      sizes.set(sha, size);
      if (size > MAX_BLOB) {
        skipped++;
        report(commit, file, inspect(file, Buffer.alloc(0)));
        log("Unscanned oversized blob: " + commit.slice(0, 12) + " " + JSON.stringify(file));
        continue;
      }
      const content = git("cat-file", "blob", sha);
      if (content.includes(0)) binary++;
      report(commit, file, inspect(file, content));
    }
  }
  // Annotated tags may independently expose credentials in their messages.
  for (const ref of refs) {
    const [name, type] = ref.split(" ");
    if (type === "tag") {
      report(git("rev-parse", name).toString().trim(), "(annotated tag " + name + ")", inspect("message.txt", git("cat-file", "tag", name)));
      try { git("rev-parse", "--verify", name + "^{commit}"); }
      catch { skipped++; log("Unscanned non-commit annotated tag target: " + JSON.stringify(name)); }
    } else if (type !== "commit") {
      skipped++;
      log("Unscanned ref target: " + JSON.stringify(name));
    }
  }
  const result = { commits: commits.length, refs: refs.length, fileVersions: seen.size, findings, binary, skipped };
  log("Local history audit: " + JSON.stringify(result));
  log("Values omitted. Binary content is path-checked only. Verify remote refs, non-Git surfaces and credential revocation separately.");
  return result;
}
if (require.main === module) {
  try {
    const r = scanHistory(process.argv[2]);
    process.exitCode = r.findings || r.skipped ? 1 : 0;
  } catch {
    console.error("History audit incomplete (Git or object read failed). Use a complete, authenticated mirror. No credential values printed.");
    process.exitCode = 2;
  }
}
module.exports = { scanHistory };
