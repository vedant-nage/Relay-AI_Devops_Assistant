const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../../src/app");

test("website CRUD and manual checks work without infrastructure and deny unauthorized targets and tenants", async (t) => {
  let probes = 0;
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      DEMO: "true",
      APP_HEALTH_HOSTS: "fixture.example.org",
      APP_HEALTH_BACKGROUND: "false",
    },
    () => {
      throw Error("No infrastructure");
    },
    () => {
      throw Error("No external AI");
    },
    undefined,
    {
      probe: async () => {
        probes++;
        return { ok: true, status: 200, latency: 14 };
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
  await b("auth/register", "POST", {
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
  await a(
    "websites/" + row.id + "/check",
    "POST",
    { generation: row.generation },
    429,
  );
  assert.equal(probes, 1);
  const edited = await a("websites/" + row.id, "PATCH", {
    generation: row.generation,
    name: "Renamed",
    url: row.url,
  });
  assert.equal(edited.samples.length, 1);
  const replaced = await a("websites/" + row.id, "PATCH", {
    generation: row.generation,
    name: "Renamed",
    url: "https://fixture.example.org/other",
  });
  assert.notEqual(replaced.generation, row.generation);
  assert.equal(replaced.samples.length, 0);
  await a("websites/" + row.id, "DELETE", { generation: row.generation }, 409);
  await a("websites/" + row.id, "DELETE", { generation: replaced.generation });
  assert.equal((await a("websites")).websites.length, 0);
});
