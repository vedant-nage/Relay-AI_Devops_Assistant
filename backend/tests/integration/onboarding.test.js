const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once, EventEmitter } = require("node:events");
const { createApp } = require("../../src/app");
const {
  challenge,
  probeEnv,
  verify,
} = require("../../src/incidents/website-ownership");
const { hosting } = require("../../src/providers/hosting");
const { collect } = require("../../connector/kubernetes");
const fixtureToken = "fixture-token-not-a-real-secret";
const at = Date.now();
const service = "srv-abcdefghijklmnop";
const project = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const environment = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const resource = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const render = { mode: "hosting", resource: service, token: fixtureToken };
const vercel = {
  mode: "hosting",
  resource: "prj_fixture123",
  token: fixtureToken,
};
const railway = {
  mode: "hosting",
  resource,
  projectId: project,
  environmentId: environment,
  token: fixtureToken,
};
function provider(url, opts) {
  assert.equal(opts.redirect, "error");
  if (url.startsWith("https://api.render.com/")) {
    assert.equal(
      url,
      "https://api.render.com/v1/services/" + service + "/deploys?limit=20",
    );
    assert.equal(opts.headers.Authorization, "Bearer " + fixtureToken);
    assert.equal(opts.method, undefined);
    return Response.json([
      {
        deploy: {
          id: "dep-fixture",
          createdAt: new Date(at).toISOString(),
          status: "build_failed",
          commit: { message: fixtureToken },
        },
      },
    ]);
  }
  if (url.startsWith("https://api.vercel.com/")) {
    assert.equal(new URL(url).searchParams.get("projectId"), vercel.resource);
    assert.equal(opts.method, undefined);
    return Response.json({
      deployments: [
        {
          uid: "dpl-fixture",
          createdAt: at,
          readyState: "READY",
          meta: { secret: fixtureToken },
        },
      ],
    });
  }
  assert.equal(url, "https://backboard.railway.com/graphql/v2");
  assert.equal(opts.method, "POST");
  assert.equal(opts.headers["Project-Access-Token"], fixtureToken);
  const body = JSON.parse(opts.body);
  assert.match(body.query, /^query deployments/);
  assert.doesNotMatch(body.query, /mutation|variables\(/);
  assert.deepEqual(body.variables.input, {
    projectId: project,
    environmentId: environment,
    serviceId: resource,
  });
  return Response.json({
    data: {
      deployments: {
        edges: [
          {
            node: {
              id: "rail-fixture",
              createdAt: new Date(at).toISOString(),
              status: "SUCCESS",
            },
          },
        ],
      },
    },
  });
}
test("hosting API fixed scopes, bounded response, explicit unknown health, and safe errors", async () => {
  for (const [kind, c, status] of [
    ["Render", render, "build_failed"],
    ["Railway", railway, "SUCCESS"],
    ["Vercel", vercel, "READY"],
  ]) {
    const adapter = hosting(kind, c, provider);
    const data = await adapter.deployments();
    assert.equal(data[0].status, status);
    assert.doesNotMatch(JSON.stringify(data), /fixture-token/);
    const [row] = await adapter.inventory();
    assert.equal(row.health, "unknown");
    assert.equal(row.issue, kind === "Render");
    assert.equal(adapter.metric, undefined);
    assert.equal(adapter.restart, undefined);
  }
  assert.throws(() =>
    hosting("Render", { ...render, resource: "https://127.0.0.1" }),
  );
  assert.throws(() =>
    hosting("Render", { ...render, endpoint: "https://evil.invalid" }),
  );
  await assert.rejects(
    hosting(
      "Render",
      render,
      async () => new Response("private: " + fixtureToken, { status: 403 }),
    ).deployments(),
    (e) => e.status === 502 && !e.message.includes(fixtureToken),
  );
  await assert.rejects(
    hosting(
      "Render",
      render,
      async () => new Response("x".repeat(1024 * 1024 + 1)),
    ).deployments(),
    /too large/,
  );
});
test("ownership proof bound to tenant and hostname; private destinations not contacted", async () => {
  const ch = challenge("owner-a", "https://example.com/health");
  assert.notEqual(
    ch.token,
    challenge("owner-b", "https://example.com/health").token,
  );
  assert.notEqual(
    ch.token,
    challenge("owner-a", "https://other.example.com/health").token,
  );
  assert.throws(() => challenge("owner-a", "https://127.0.0.1/"));
  assert.equal(await verify(ch, { txt: async () => [[ch.token]] }), true);
  let called = false;
  assert.equal(
    await verify(ch, {
      txt: async () => [],
      lookup: async () => [{ address: "127.0.0.1" }],
      request: () => {
        called = true;
        throw Error();
      },
    }),
    false,
  );
  assert.equal(called, false);
  const row = {
    url: "https://example.com/health",
    verifiedHost: "example.com",
    verifiedUntil: at + 1000,
  };
  assert.equal(
    probeEnv(row, { APP_HEALTH_SELF_SERVICE: "true" }, at).APP_HEALTH_HOSTS,
    "example.com",
  );
  assert.equal(
    probeEnv(row, { APP_HEALTH_SELF_SERVICE: "true" }, at + 1001)
      .APP_HEALTH_HOSTS,
    undefined,
  );
  assert.equal(
    probeEnv(
      { ...row, url: "https://other.example.com/" },
      { APP_HEALTH_SELF_SERVICE: "true" },
      at,
    ).APP_HEALTH_HOSTS,
    undefined,
  );
});
test("ownership HTTPS file is pinned, bounded and never follows redirect", async () => {
  const ch = challenge("owner-a", "https://fixture.example.org/health");
  let visited = 0;
  function request(status, body) {
    return (url, options, callback) => {
      visited++;
      assert.equal(url, ch.fileUrl);
      assert.equal(options.method, "GET");
      assert.equal(options.rejectUnauthorized, true);
      options.lookup("fixture.example.org", {}, (error, address) =>
        assert.equal(address, "93.184.216.34"),
      );
      const req = new EventEmitter();
      req.end = () => {
        const res = new EventEmitter();
        res.statusCode = status;
        res.destroy = () => {};
        callback(res);
        res.emit("data", Buffer.from(body));
        res.emit("end");
      };
      return req;
    };
  }
  const dns = {
    txt: async () => [],
    lookup: async () => [{ address: "93.184.216.34" }],
  };
  assert.equal(
    await verify(ch, { ...dns, request: request(200, ch.token) }),
    true,
  );
  assert.equal(
    await verify(ch, { ...dns, request: request(302, ch.token) }),
    false,
  );
  assert.equal(
    await verify(ch, { ...dns, request: request(200, "x".repeat(300)) }),
    false,
  );
  assert.equal(visited, 3);
});
test("Kubernetes collector derives pod readiness without exporting container specs or secrets", () => {
  const rows = collect({
    items: [
      {
        metadata: { uid: resource, name: "api" },
        spec: { containers: [{ env: [{ value: fixtureToken }] }] },
        status: {
          phase: "Running",
          conditions: [{ type: "Ready", status: "True" }],
        },
      },
    ],
  });
  assert.deepEqual(
    rows.map(({ id, name, state, health, issue }) => ({
      id,
      name,
      state,
      health,
      issue,
    })),
    [
      {
        id: resource,
        name: "api",
        state: "Running",
        health: "healthy",
        issue: false,
      },
    ],
  );
  assert.doesNotMatch(JSON.stringify(rows), /fixture-token|containers/);
});
test("onboarding real API routes: isolation, read-only hosted services, website ownership and Kubernetes pairing", async (t) => {
  let proofAllowed = false;
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      APP_HEALTH_SELF_SERVICE: "true",
      APP_HEALTH_BACKGROUND: "false",
      RATE_LIMIT_CONNECTION_ACCOUNT_PER_MINUTE: "100",
    },
    () => {
      throw Error("Unexpected direct adapter");
    },
    () => {
      throw Error("Unexpected AI");
    },
    undefined,
    {
      hosting: provider,
      ownership: async () => proofAllowed,
      probe: async (url, env) => {
        assert.equal(env.APP_HEALTH_HOSTS, "fixture.example.org");
        return { ok: true, status: 200, latency: 5 };
      },
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((r) => server.close(r));
    await app.locals.close();
  });
  function client() {
    let cookie = "";
    return async (path, method = "GET", body, status = 200, headers = {}) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method,
          headers: {
            cookie,
            "X-Copilot": "web",
            "Content-Type": "application/json",
            ...headers,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const data = await r.json();
      assert.equal(r.status, status, JSON.stringify(data));
      return data;
    };
  }
  const a = client(),
    b = client(),
    cli = client();
  await a("auth/register", "POST", {
    email: "onboard-a@example.invalid",
    password: "fixture-password-123",
  });
  await b("auth/register", "POST", {
    email: "onboard-b@example.invalid",
    password: "fixture-password-123",
  });
  for (const [kind, credentials] of [
    ["Render", render],
    ["Railway", railway],
    ["Vercel", vercel],
  ]) {
    const { id } = await a("links", "POST", {
      name: kind,
      kind,
      credentials,
      writable: true,
    });
    assert.equal((await a("links/" + id)).rows[0].health, "unknown");
    assert.equal(
      (await a("hosting/" + id + "/deployments")).deployments.length,
      1,
    );
    await b("hosting/" + id + "/deployments", "GET", undefined, 404);
    await a(
      "metrics/" + id + "?resource=" + credentials.resource + "&minutes=15",
      "GET",
      undefined,
      400,
    );
  }
  const state = await a("state");
  assert.ok(state.links.every((l) => !l.writable));
  assert.doesNotMatch(JSON.stringify(state), /fixture-token/);
  assert.equal((await b("state")).links.length, 0);
  const input = { name: "Website", url: "https://fixture.example.org/" };
  const ch = await a("websites/verification", "POST", { url: input.url });
  assert.equal(ch.host, "fixture.example.org");
  await a("websites", "POST", input, 403);
  proofAllowed = true;
  const website = await a("websites", "POST", input, 201);
  assert.ok(website.verifiedUntil > at);
  assert.equal(
    (
      await a("websites/" + website.id + "/check", "POST", {
        generation: website.generation,
      })
    ).status,
    200,
  );
  await b(
    "websites/" + website.id + "/check",
    "POST",
    { generation: website.generation },
    404,
  );
  const { code } = await a("docker/pair", "POST", {
    name: "Cluster",
    kind: "Kubernetes",
  });
  const rows = [
    {
      id: resource,
      name: "api",
      state: "Running",
      issue: false,
      health: "healthy",
    },
  ];
  const { token } = await cli("docker/claim", "POST", { code, rows });
  await cli("docker/claim", "POST", { code, rows }, 403);
  const link = (await a("state")).links.find((l) => l.kind === "Kubernetes");
  assert.equal(link.paired, true);
  assert.equal(link.writable, false);
  assert.equal((await a("links/" + link._id)).rows[0].type, "Pod");
  await b("links/" + link._id, "GET", undefined, 404);
  await cli(
    "docker/snapshot",
    "POST",
    { rows: [{ id: "abcdef123456", name: "wrong", state: "running" }] },
    400,
    { Authorization: "Bearer " + token },
  );
  await cli("docker/snapshot", "POST", { rows }, 200, {
    Authorization: "Bearer " + token,
  });
  await a("links/" + link._id, "DELETE");
  await cli("docker/snapshot", "POST", { rows }, 403, {
    Authorization: "Bearer " + token,
  });
});
