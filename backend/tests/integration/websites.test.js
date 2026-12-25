const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../../src/app");

test("website CRUD and manual checks work without infrastructure and deny unauthorized targets and tenants", async (t) => {
  let probes = 0,
    healthy = true,
    pauseImport;
  const calls = [];
  const deploymentAt = new Date(Date.now() - 3000).toISOString();
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      DEMO: "true",
      APP_HEALTH_HOSTS: "fixture.example.org",
      APP_HEALTH_BACKGROUND: "false",
      // Accelerated lifecycle test; production limits are tested separately.
      RATE_LIMIT_CONNECTION_ACCOUNT_PER_MINUTE: "60",
    },
    () => ({
      inventory: async () => [
        {
          id: "fixture-container",
          name: "fixture-api",
          type: "Container",
          state: "running",
          health: "healthy",
          issue: false,
        },
      ],
    }),
    () => {
      throw Error("No external AI");
    },
    undefined,
    {
      github: async (url, opts) => {
        calls.push([url, opts.method]);
        if (pauseImport) {
          const pause = pauseImport;
          pauseImport = null;
          await pause();
        }
        return Response.json(
          url.includes("/statuses")
            ? [
                {
                  id: 22,
                  environment: "production",
                  state: "success",
                  created_at: deploymentAt,
                },
              ]
            : [{ id: 11, environment: "production", sha: "a".repeat(40) }],
        );
      },
      probe: async () => {
        probes++;
        return { ok: healthy, status: healthy ? 200 : 503, latency: 14 };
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
      const json = await r.json();
      assert.equal(r.status, status, JSON.stringify(json));
      return json;
    };
  }
  const a = client(),
    b = client(),
    demo = client();
  await a("websites", "GET", undefined, 401);
  const pass = "fixture-password-123";
  const owner = await a("auth/register", "POST", {
    email: "website-a@example.invalid",
    password: pass,
  });
  const member = await b("auth/register", "POST", {
    email: "website-b@example.invalid",
    password: pass,
  });
  await demo("auth/demo", "POST", {});
  await demo("websites", "GET", undefined, 403);
  assert.deepEqual((await a("state")).links, []);
  for (const url of [
    "http://fixture.example.org/",
    "https://127.0.0.1/",
    "https://unapproved.example.org/",
    "https://fixture.example.org/?secret=x",
  ]) {
    await a("websites", "POST", { name: "Unsafe", url }, 400);
  }
  const row = await a(
    "websites",
    "POST",
    { name: "Route optimizer", url: "https://fixture.example.org/health" },
    201,
  );
  assert.equal(row.health, "unknown");
  assert.equal((await b("websites")).websites.length, 0);
  await b(
    "websites/" + row.id + "/check",
    "POST",
    { generation: row.generation },
    404,
  );
  await b("websites/" + row.id, "DELETE", { generation: row.generation }, 404);
  await b("websites", "GET", undefined, 404, { "X-Relay-Workspace": owner.id });
  const checked = await a("websites/" + row.id + "/check", "POST", {
    generation: row.generation,
  });
  assert.equal(checked.status, 200);
  assert.equal(checked.uptime, 100);
  assert.equal(checked.health, "unknown");
  const websiteState = await a("state");
  assert.deepEqual(websiteState.links, []);
  assert.equal(websiteState.websites[0].samples[0].latency, 14);
  assert.equal(websiteState.websites[0].status, 200);
  const github = "websites/" + row.id + "/github";
  const importBody = {
    generation: row.generation,
    repo: "owner/repo",
    environment: "production",
    token: "fixture" + "x".repeat(24),
  };
  await b(github, "POST", importBody, 404);
  await a(github, "POST", importBody);
  const imported = (await a("state")).websites[0];
  assert.equal(imported.github.events[0].sha, "a".repeat(40));
  assert.equal(imported.github.repo, "owner/repo");
  assert.doesNotMatch(JSON.stringify(imported), /fixturex/);
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every(
      ([url, method]) =>
        url.startsWith("https://api.github.com/") && method === "GET",
    ),
  );
  await a("team/members", "POST", {
    memberId: member.id,
    role: "analyst",
    label: "Website team",
  });
  assert.deepEqual(
    (await b("state", "GET", undefined, 200, { "X-Relay-Workspace": owner.id }))
      .websites,
    [],
  );
  await b(github, "POST", importBody, 403, { "X-Relay-Workspace": owner.id });
  assert.deepEqual((await demo("state")).websites, []);
  const bWebsite = await b(
    "websites",
    "POST",
    { name: "Mixed website", url: "https://fixture.example.org/other" },
    201,
  );
  const { id: linkId } = await b("links", "POST", {
    kind: "Docker",
    name: "Fixture Docker",
    credentials: { token: "unrelated-test-credential" },
  });
  const mixed = await b("state");
  assert.equal(mixed.links[0]._id, linkId);
  assert.equal(mixed.websites[0].id, bWebsite.id);
  assert.equal((await b("links/" + linkId)).rows[0].name, "fixture-api");
  assert.equal((await a("state")).websites[0].id, row.id);

  await a(
    "websites/" + row.id + "/check",
    "POST",
    { generation: row.generation },
    429,
  );
  assert.equal(probes, 1);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const ok of [false, false, true, true]) {
    healthy = ok;
    t.mock.timers.tick(60001);
    await a("websites/" + row.id + "/check", "POST", {
      generation: row.generation,
    });
  }
  const recovered = (await a("state")).websites[0];
  assert.equal(recovered.health, "healthy");
  assert.equal(recovered.uptime, 60);
  assert.deepEqual(
    recovered.events.map((e) => e.kind),
    ["incident", "recovery"],
  );
  assert.equal(recovered.events[0].correlation.sha, "a".repeat(40));
  assert.equal(recovered.events[1].correlation, undefined);
  t.mock.timers.tick(60001);
  const edited = await a("websites/" + row.id, "PATCH", {
    generation: row.generation,
    name: "Renamed",
    url: row.url,
  });
  assert.equal(edited.samples.length, 5);
  // Pause a GitHub read to prove that changing the monitored endpoint while
  // an import is in flight cannot attach stale deployments to the new URL.
  let release, started;
  const gate = new Promise((r) => {
    release = r;
  });
  const ready = new Promise((r) => {
    started = r;
  });
  pauseImport = async () => {
    started();
    await gate;
  };
  const inFlight = a(github, "POST", importBody, 409);
  await ready;
  const replaced = await a("websites/" + row.id, "PATCH", {
    generation: row.generation,
    name: "Renamed",
    url: "https://fixture.example.org/other",
  });
  release();
  await inFlight;
  assert.notEqual(replaced.generation, row.generation);
  assert.equal(replaced.samples.length, 0);
  assert.equal(replaced.github, null);
  await a(github, "POST", importBody, 409);
  await a(github, "DELETE", { generation: row.generation }, 409);
  await a(github, "POST", { ...importBody, generation: replaced.generation });
  await a(github, "DELETE", { generation: replaced.generation });
  assert.equal((await a("state")).websites[0].github, null);
  await a("websites/" + row.id, "DELETE", { generation: row.generation }, 409);
  await a("websites/" + row.id, "DELETE", { generation: replaced.generation });
  assert.equal((await a("websites")).websites.length, 0);
});
