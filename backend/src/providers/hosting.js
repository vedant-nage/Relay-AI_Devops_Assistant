// Fixed provider endpoints and read operations only. Never forward a customer
// URL, arbitrary GraphQL, raw deployment body, environment or token to clients.
const { ensure } = require("../utils/ensure");
const KINDS = ["Render", "Railway", "Vercel"];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const statuses = {
  Render: [
    "created",
    "queued",
    "build_in_progress",
    "update_in_progress",
    "live",
    "deactivated",
    "build_failed",
    "update_failed",
    "canceled",
    "pre_deploy_in_progress",
    "pre_deploy_failed",
  ],
  Railway: [
    "BUILDING",
    "DEPLOYING",
    "SUCCESS",
    "FAILED",
    "CRASHED",
    "REMOVED",
    "REMOVING",
    "INITIALIZING",
    "QUEUED",
    "WAITING",
    "SLEEPING",
    "SKIPPED",
    "CANCELED",
  ],
  Vercel: ["BUILDING", "ERROR", "INITIALIZING", "QUEUED", "READY", "CANCELED"],
};
const failures = new Set([
  "build_failed",
  "update_failed",
  "pre_deploy_failed",
  "FAILED",
  "CRASHED",
  "ERROR",
]);
const railwayQuery =
  "query deployments($input: DeploymentListInput!) { deployments(input: $input, first: 20) { edges { node { id status createdAt } } } }";
let active = 0;
async function readJson(url, options, request) {
  ensure(active < 6, "Hosting API busy. Try again shortly.", 429);
  active++;
  try {
    const response = await request(url, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      ensure(
        false,
        response.status === 429
          ? "Provider rate limit reached."
          : "Provider rejected the connection. Verify token scope and resource ID.",
        response.status === 429 ? 429 : 502,
      );
    }
    ensure(response.body, "Provider response unavailable.", 502);
    const reader = response.body.getReader();
    let size = 0;
    const chunks = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        ensure(size <= 1024 * 1024, "Provider response too large.", 502);
        chunks.push(Buffer.from(value));
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    ensure(
      false,
      error.publicMessage || "Hosting provider unavailable.",
      error.publicMessage ? error.status : 502,
    );
  } finally {
    active--;
  }
}
function hosting(kind, c, request = fetch) {
  ensure(
    KINDS.includes(kind) &&
      c?.mode === "hosting" &&
      typeof c.token === "string" &&
      /^[!-~]{16,512}$/.test(c.token),
    "Use a scoped hosting API token.",
  );
  const allowed = {
    Render: ["resource"],
    Railway: ["resource", "projectId", "environmentId"],
    Vercel: ["resource", "teamId"],
  }[kind];
  ensure(
    Object.keys(c).every((k) => ["mode", "token", ...allowed].includes(k)),
    "Unknown hosting connection field.",
  );
  ensure(
    typeof c.resource === "string" &&
      (kind === "Render"
        ? /^srv-[a-z0-9]{10,40}$/.test(c.resource)
        : kind === "Railway"
          ? uuid.test(c.resource)
          : /^prj_[A-Za-z0-9]{5,80}$/.test(c.resource)),
    "Invalid provider resource ID.",
  );
  if (kind === "Railway")
    ensure(
      typeof c.projectId === "string" &&
        uuid.test(c.projectId) &&
        typeof c.environmentId === "string" &&
        uuid.test(c.environmentId),
      "Select a Railway project and environment.",
    );
  if (kind === "Vercel")
    ensure(
      !c.teamId ||
        (typeof c.teamId === "string" &&
          /^team_[A-Za-z0-9]{5,80}$/.test(c.teamId)),
      "Invalid Vercel team ID.",
    );
  async function deployments() {
    let rows;
    if (kind === "Render") {
      const data = await readJson(
        "https://api.render.com/v1/services/" +
          c.resource +
          "/deploys?limit=20",
        {
          headers: {
            Authorization: "Bearer " + c.token,
            Accept: "application/json",
          },
        },
        request,
      );
      ensure(Array.isArray(data), "Unexpected Render response.", 502);
      rows = data.map((x) => x.deploy);
    } else if (kind === "Railway") {
      const data = await readJson(
        "https://backboard.railway.com/graphql/v2",
        {
          method: "POST",
          headers: {
            "Project-Access-Token": c.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            query: railwayQuery,
            variables: {
              input: {
                projectId: c.projectId,
                environmentId: c.environmentId,
                serviceId: c.resource,
              },
            },
          }),
        },
        request,
      );
      ensure(
        !data.errors?.length && Array.isArray(data.data?.deployments?.edges),
        "Railway rejected the query. Verify the project token and IDs.",
        502,
      );
      rows = data.data.deployments.edges.map((x) => x.node);
    } else {
      const q = new URLSearchParams({ projectId: c.resource, limit: "20" });
      if (c.teamId) q.set("teamId", c.teamId);
      const data = await readJson(
        "https://api.vercel.com/v7/deployments?" + q,
        { headers: { Authorization: "Bearer " + c.token } },
        request,
      );
      ensure(
        Array.isArray(data.deployments),
        "Unexpected Vercel response.",
        502,
      );
      rows = data.deployments;
    }
    return rows
      .slice(0, 20)
      .map((r) => {
        const id = kind === "Vercel" ? r?.uid : r?.id;
        const status =
          kind === "Vercel" ? r?.readyState || r?.state : r?.status;
        const created =
          kind === "Vercel" ? (r?.createdAt ?? r?.created) : r?.createdAt;
        const at = typeof created === "number" ? created : Date.parse(created);
        ensure(
          typeof id === "string" &&
            /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
            Number.isSafeInteger(at) &&
            at > 0 &&
            at <= 8640000000000000,
          "Unexpected deployment record.",
          502,
        );
        return {
          id,
          at,
          status: statuses[kind].includes(status) ? status : "unknown",
        };
      })
      .sort((a, b) => b.at - a.at);
  }
  return {
    deployments,
    async inventory() {
      const latest = (await deployments())[0];
      return [
        {
          id: c.resource,
          name: c.resource,
          type: "Hosted service",
          state: latest?.status || "No deployments",
          detail: "Latest deployment status; not uptime or runtime health",
          issue: failures.has(latest?.status),
          health: "unknown",
        },
      ];
    },
    async inspect(row) {
      return {
        signal: row.state,
        findings: [],
        steps: ["Read provider deployment status"],
        evidence:
          "Latest deployment status: " +
          row.state +
          ". This does not establish application availability. Add a public URL monitor for uptime.",
      };
    },
  };
}
module.exports = { hosting, KINDS };
