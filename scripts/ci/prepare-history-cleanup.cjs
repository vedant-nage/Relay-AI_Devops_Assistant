// Disposable mirror only. No network write or remote ref mutation in this script.
const { execFileSync } = require("node:child_process");
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const { scanHistory } = require("./scan-history.cjs");
const { inspect } = require("./scan-secrets.cjs");

const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: "1", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" };
const cmd = (exe, args, cwd) => execFileSync(exe, args, { cwd, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trim();
const git = (cwd, ...args) => cmd("git", args, cwd);
const secretPath = "backend/src/.env";
const digest = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const safeNames = new Set(["README.md", secretPath, ".env", "backend/.env"]);
const location = (name) => safeNames.has(name) ? name : "path-sha256:" + digest(name);
const keyPattern = /^\s*(AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|GITHUB_TOKEN|GROQ_API_KEY|OPENAI_API_KEY|SMTP_PASSWORD|MONGO_ROOT_PASSWORD|MONGO_APP_PASSWORD|QDRANT_API_KEY|INVITE_CODE)[ \t]*=[ \t]*["']?([^\r\n]*)$/im;
// Only narrowly recognized illustrative values qualify; everything else is unresolved.
const placeholder = /^(?:your[_ -](?:api[_ -]?key|secret[_ -]?key|access[_ -]?key|token|password|groq[_ -]?api[_ -]?key|openai[_ -]?api[_ -]?key|aws[_ -]?secret[_ -]?access[_ -]?key)(?:[_ -]here)?|(?:api[_ -]?key|secret[_ -]?key|token|password)[_ -]here|<[^<>]+>|REPLACE_ME|CHANGE_ME|YOUR_API_KEY|YOUR_SECRET_KEY)$/i;
function describe(cwd, entry, stats) {
  const m = /^Potential secret: ([0-9a-f]{12}) (".*") — ([A-Za-z0-9 ]+)$/.exec(entry);
  if (!m) return;
  const name = JSON.parse(m[2]);
  const label = m[3];
  let classification = "unresolved";
  if (label === "Nonempty credential environment assignment" && !name.startsWith("(")) {
    const content = git(cwd, "show", m[1] + ":" + name);
    const matches = content.split("\n").map(l => l.match(keyPattern)).filter(Boolean)
      .filter(x => x[2].trim().replace(/^["']|["']$/g, "") !== "");
    if (matches.length && matches.every(x => placeholder.test(x[2].trim().replace(/^["']|["']$/g, "")))) classification = "illustrative";
    console.log("Assignment keys:", [...new Set(matches.map(x => x[1]))].join(","), "vendor:", name.includes("/node_modules/"));
  }
  stats[classification]++;
  console.log("Remaining rule:", m[1], location(name), label, classification);
}

try {
  const source = process.cwd();
  const advertised = git(source, "ls-remote", "--refs", "origin");
  const refs = advertised.split("\n").filter(Boolean).map(line => line.split("\t"));
  if (!refs.length || refs.some(([sha, ref]) => !/^[a-f0-9]{40}$/.test(sha) || !/^refs\/(heads|tags)\//.test(ref)))
    throw Error("unexpected advertised ref");
  const dir = mkdtempSync(join(process.env.RUNNER_TEMP || require("node:os").tmpdir(), "relay-clean-"));
  const mirror = join(dir, "clean.git");
  git(source, "clone", "--mirror", "--no-local", source, mirror);
  const trees = [];
  for (const [sha, ref] of refs) {
    const current = git(source, "rev-parse", "--verify", ref.startsWith("refs/heads/") ? "refs/remotes/origin/" + ref.slice(11) : ref);
    if (current !== sha) throw Error("source ref mismatch");
    const tree = git(source, "rev-parse", sha + "^{tree}");
    if (git(source, "ls-tree", sha, "--", secretPath)) throw Error("secret path currently tracked");
    trees.push([ref, tree]);
    git(mirror, "update-ref", ref, sha);
  }
  const advertisedNames = new Set(refs.map(x => x[1]));
  for (const ref of git(mirror, "for-each-ref", "--format=%(refname)").split("\n").filter(Boolean)) {
    if (!advertisedNames.has(ref)) git(mirror, "update-ref", "-d", ref);
  }
  cmd("python3", ["-m", "git_filter_repo", "--sensitive-data-removal", "--no-fetch", "--force", "--invert-paths", "--path", secretPath], mirror);
  for (const [ref, tree] of trees) {
    if (git(mirror, "rev-parse", ref + "^{tree}") !== tree) throw Error("tip tree changed");
  }
  // Confirm the filtered path is absent throughout reachable history.
  if (git(mirror, "log", "--all", "--format=%H", "--", secretPath)) throw Error("path remains");
  const stats = { illustrative: 0, unresolved: 0 };
  const result = scanHistory(mirror, entry => describe(mirror, entry, stats));
  if (git(source, "ls-remote", "--refs", "origin") !== advertised) throw Error("source refs changed");
  // Inspect recognizable text credentials in binary blobs, without printing paths or contents.
  let binaryChecked = 0, binaryFindings = 0;
  const seen = new Set();
  for (const line of git(mirror, "rev-list", "--objects", "--all").split("\n")) {
    const sha = line.split(" ")[0];
    if (!/^[0-9a-f]{40}$/.test(sha) || seen.has(sha)) continue;
    seen.add(sha);
    // Only scan blob content already identified by the scanner's binary count.
    // The object list includes commits and trees; query type before reading.
    if (git(mirror, "cat-file", "-t", sha) !== "blob") continue;
    const size = Number(git(mirror, "cat-file", "-s", sha));
    if (size > 32 * 1024 * 1024) continue;
    const b = execFileSync("git", ["cat-file", "blob", sha], { cwd: mirror, env, maxBuffer: 64 * 1024 * 1024, stdio: ["ignore","pipe","pipe"] });
    if (!b.includes(0)) continue;
    binaryChecked++;
    const sanitized = Buffer.from(b);
    for (let i = 0; i < sanitized.length; i++) if (sanitized[i] === 0) sanitized[i] = 32;
    binaryFindings += inspect("binary.txt", sanitized).length;
  }
  console.log("Dry-run summary:", JSON.stringify({ refs: refs.length, ...result, ...stats, binaryChecked, binaryFindings, tipTreesIdentical: true, removedPathAbsent: true }));
  // An actual publication gate must also consider caches, forks and sensitive data outside Git.
  process.exitCode = stats.unresolved || result.skipped || binaryFindings || stats.illustrative + stats.unresolved !== result.findings ? 1 : 0;
} catch {
  console.error("Cleanup rehearsal incomplete. No remote changes were made; raw errors omitted.");
  process.exitCode = 2;
}
