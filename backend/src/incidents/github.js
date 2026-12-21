const { ensure } = require("../utils/ensure");
const { key } = require("./history");
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
async function readJson(fetcher, path, token) {
  const res = await fetcher("https://api.github.com" + path, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Relay-DevOps",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  });
  ensure(
    res.ok,
    "GitHub read failed. Check repository access and rate limits.",
    502,
  );
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      ensure(size <= 1024 * 1024, "GitHub response too large.", 502);
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
async function readDeployments(fetcher, repo, environment, token) {
  ensure(
    typeof repo === "string" &&
      REPO.test(repo) &&
      repo.split("/").every((x) => x !== "." && x !== ".."),
    "Enter owner/repository.",
  );
  ensure(
    typeof environment === "string" &&
      /^[a-zA-Z0-9_.-]{1,64}$/.test(environment),
    "Enter a deployment environment.",
  );
  ensure(
    token == null ||
      (typeof token === "string" && /^[a-zA-Z0-9_]{20,255}$/.test(token)),
    "Invalid GitHub token.",
  );
  const base = "/repos/" + repo;
  const list = await readJson(
    fetcher,
    base +
      "/deployments?per_page=5&environment=" +
      encodeURIComponent(environment),
    token,
  );
  ensure(Array.isArray(list), "Invalid GitHub deployment response.", 502);
  const events = [];
  for (const d of list.slice(0, 5)) {
    if (
      !Number.isSafeInteger(d.id) ||
      d.id <= 0 ||
      d.environment !== environment ||
      !/^[a-f0-9]{40}$/i.test(d.sha)
    )
      continue;
    const statuses = await readJson(
      fetcher,
      base + "/deployments/" + d.id + "/statuses?per_page=20",
      token,
    );
    ensure(Array.isArray(statuses), "Invalid GitHub status response.", 502);
    const success = statuses
      .filter(
        (s) =>
          s.state === "success" &&
          Number.isSafeInteger(s.id) &&
          s.environment === environment,
      )
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))[0];
    const at = Date.parse(success?.created_at);
    if (
      !Number.isFinite(at) ||
      at > Date.now() ||
      at < Date.now() - 90 * 86400000
    )
      continue;
    events.push({
      id: key(repo.toLowerCase(), environment, d.id, success.id),
      kind: "deployment",
      label: "GitHub deployment succeeded",
      at,
      sha: d.sha.toLowerCase(),
      signals: [],
    });
  }
  return events;
}
module.exports = { readDeployments };
