const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const axios = require("axios");
const { buildSync } = require("esbuild");
const { createApp } = require("../../backend/src/app");
const { once } = require("node:events");

test("real frontend API client preserves sessions, tenant isolation, shared roles and approval boundaries", async (t) => {
  let writes = 0;
  let models = 0;
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      BACKGROUND_MONITORING: "false",
      APP_HEALTH_BACKGROUND: "false",
      INCIDENT_EMAIL_ALERTS: "false",
      BACKUP_SCHEDULE_ENABLED: "false",
    },
    () => ({
      async inventory() {
        return [
          {
            id: "r1",
            type: "Container",
            name: "fixture-api",
            state: "restarting",
            health: "failed",
            issue: true,
            detail: "test",
          },
        ];
      },
      async inspect() {
        return {
          steps: ["check"],
          evidence: "OOMKilled",
          findings: [],
          signal: "restart",
        };
      },
      async change() {
        writes++;
      },
    }),
    () => {
      models++;
      throw Error("External AI disabled");
    },
  );
  const srv = app.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(async () => {
    await new Promise((r) => srv.close(r));
    await app.locals.close();
  });
  const baseURL = "http://127.0.0.1:" + srv.address().port + "/api/";
  const ownerCookie = { value: "" },
    memberCookie = { value: "" };
  let jar = ownerCookie;
  global.window = {};
  global.location = { search: "", reload() {} };
  t.after(() => {
    delete global.window;
    delete global.location;
  });
  const original = axios.defaults.adapter;
  const http = axios.getAdapter("http");
  // Emulate only browser cookie storage and relative URL resolution; use the
  // real Axios request config, headers, errors and backend HTTP routes.
  axios.defaults.adapter = async (config) => {
    assert.equal(config.baseURL, "/api/");
    assert.equal(config.withCredentials, true);
    assert.equal(config.headers.get("X-Copilot"), "web");
    const response = await http({
      ...config,
      baseURL,
      proxy: false,
      headers: { ...config.headers.toJSON(), Cookie: jar.value },
    });
    const cookie = response.headers["set-cookie"];
    if (cookie) jar.value = cookie[0].split(";")[0];
    return response;
  };
  const filename = path.join(__dirname, "__api-client-test.cjs");
  const compiled = new Module(filename, module);
  compiled.filename = filename;
  compiled.paths = module.paths;
  try {
    compiled._compile(
      buildSync({
        entryPoints: [path.join(__dirname, "../src/api.ts")],
        bundle: true,
        write: false,
        platform: "node",
        format: "cjs",
        packages: "external",
      }).outputFiles[0].text,
      filename,
    );
  } finally {
    axios.defaults.adapter = original;
  }
  const { api } = compiled.exports;
  const account = {
    email: "fixture-owner@example.test",
    password: "fixture-password-123",
  };
  await api("auth/register", account);
  const owner = (await api("session")).user.id;
  const entry = {
    kind: "Docker",
    name: "fixture",
    credentials: { token: "fixture-private" },
    writable: true,
  };
  const { id } = await api("links", entry);
  assert.equal((await api("state")).links[0]._id, id);
  const { proposal } = await api("chat", {
    id,
    message: "restart fixture-api",
  });
  assert.ok(proposal);
  assert.equal(writes, 0);
  jar = memberCookie;
  await api("auth/register", {
    ...account,
    email: "fixture-member@example.test",
  });
  const member = (await api("session")).user.id;
  assert.equal((await api("state")).links.length, 0);
  await assert.rejects(api("links/" + id));
  location.search = "?workspace=" + owner;
  await assert.rejects(api("state"));
  jar = ownerCookie;
  location.search = "";
  await api("team/members", {
    memberId: member,
    role: "viewer",
    label: "Fixture team",
  });
  jar = memberCookie;
  location.search = "?workspace=" + owner;
  const shared = await api("state");
  assert.equal(shared.workspaceRole, "viewer");
  assert.equal(shared.links[0]._id, id);
  assert.equal(shared.links[0].writable, false);
  assert.doesNotMatch(JSON.stringify(shared), /fixture-private/);
  await assert.rejects(api("links", entry));
  await assert.rejects(api("chat", { id, message: "show resources" }));
  await assert.rejects(api("actions/" + proposal, { decision: "approve" }));
  assert.equal(writes, 0);
  jar = ownerCookie;
  location.search = "";
  await api("team/members/" + member, null, "DELETE");
  jar = memberCookie;
  location.search = "?workspace=" + owner;
  await assert.rejects(api("state"));
  location.search = "";
  await api("logout", {});
  assert.equal((await api("session")).user, null);
  assert.equal(models, 0);
  assert.equal(writes, 0);
});
