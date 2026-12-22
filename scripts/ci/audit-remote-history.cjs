// Run only against a trusted full checkout. Never emit remote ref names,
// credential values, raw historical filenames or subprocess output to CI logs.
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { scanHistory } = require("./scan-history.cjs");

const git = (...args) => execFileSync("git", args, {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
}).trim();

function verifyRefs() {
  if (git("rev-parse", "--is-shallow-repository") !== "false") throw Error("shallow");
  const remote = git("ls-remote", "--refs", "--heads", "--tags", "origin");
  if (!remote) throw Error("no refs");
  let branches = 0, tags = 0;
  for (const line of remote.split("\n")) {
    const [sha, ref] = line.split("\t");
    if (!/^[0-9a-f]{40}$/.test(sha)) throw Error("invalid ref");
    const local = ref.startsWith("refs/heads/")
      ? "refs/remotes/origin/" + ref.slice("refs/heads/".length)
      : ref;
    if (git("rev-parse", "--verify", local) !== sha) throw Error("ref mismatch");
    if (ref.startsWith("refs/heads/")) branches++;
    else if (ref.startsWith("refs/tags/")) tags++;
    else throw Error("unexpected ref");
  }
  return { remote, branches, tags };
}
function redact(entry) {
  const match = /^Potential secret: ([0-9a-f]{12}) (".*") — ([A-Za-z0-9 ]+)$/.exec(entry);
  if (!match) return; // no raw diagnostic output
  const name = JSON.parse(match[2]);
  const safeNames = new Set([".env", "backend/.env", "frontend/.env", "server/.env", "(commit message)"]);
  const location = safeNames.has(name) ? name : "path-sha256:" + createHash("sha256").update(name).digest("hex").slice(0, 16);
  console.log("Potential secret:", match[1], location, "—", match[3]);
}
try {
  const before = verifyRefs();
  console.log("Verified remote branches:", before.branches, "tags:", before.tags);
  const result = scanHistory(process.cwd(), redact);
  const after = verifyRefs();
  if (before.remote !== after.remote) throw Error("refs changed");
  console.log("Audit summary:", JSON.stringify(result));
  console.log("No credential values or unapproved filenames printed. Binary blobs path-checked only.");
  process.exitCode = result.findings || result.skipped || result.binary ? 1 : 0;
} catch {
  console.error("Audit incomplete: checkout, ref verification or object scan failed. Raw errors omitted.");
  process.exitCode = 2;
}
