const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../../src/app");

const password = "password-fixture-123";
async function fixture(t, config) {
  const app = await createApp({ MEMORY: "true", ...config });
  const srv = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => srv.once("listening", resolve));
  t.after(async () => {
    await new Promise((resolve) => srv.close(resolve));
    await app.locals.close();
  });
  return function client(ip) {
    let cookie = "";
    return async (path, data, expected = 200, headers = {}, method) => {
      const response = await fetch(
        "http://127.0.0.1:" + srv.address().port + "/api/" + path,
        {
          method: method || (data ? "POST" : "GET"),
          headers: {
            "Content-Type": "application/json",
            "X-Copilot": "web",
            cookie,
            ...(ip ? { "X-Forwarded-For": ip } : {}),
            ...headers,
          },
          body:
            data === undefined
              ? undefined
              : typeof data === "string"
                ? data
                : JSON.stringify(data),
        },
      );
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) cookie = setCookie.split(";")[0];
      const json = await response.json();
      assert.equal(response.status, expected, JSON.stringify(json));
      if (expected === 429) {
        assert.equal(typeof json.error, "string");
        assert.ok(Number(response.headers.get("retry-after")) >= 1);
        assert.equal(response.headers.get("ratelimit-remaining"), "0");
        assert.equal(response.headers.get("cache-control"), "no-store");
      }
      return { json, response };
    };
  };
}

test("global IP limit ignores forged forwarding and rejects excess before parsing JSON", async (t) => {
  const client = await fixture(t, { RATE_LIMIT_IP_PER_MINUTE: "2" });
  const a = client("198.51.100.1"),
    b = client("198.51.100.2");
  await a("session");
  await b("session");
  await b("auth/login", "{", 429);
});

test("explicit trusted proxy groups IPv6 clients by /56 while allowing distinct networks", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_IP_PER_MINUTE: "1",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  await client("2001:db8:abcd:1::1")("session");
  await client("2001:db8:abcd:2::2")("session", undefined, 429);
  await client("2001:db8:abcd:100::2")("session");
});

test("login attempt quotas share a normalized email across IPs without affecting a different email", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_AUTH_EMAIL_PER_MINUTE: "2",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  // Invalid origin should not spend a targeted email quota.
  await client("198.51.100.1")(
    "auth/login",
    { email: "target@example.org", password },
    403,
    { Origin: "https://other.example.org" },
  );
  await client("198.51.100.2")(
    "AUTH/%6cogin/",
    { email: "Target@Example.org", password },
    401,
  );
  await client("198.51.100.3")(
    "auth/login",
    { email: " target@example.org ", password },
    401,
  );
  await client("198.51.100.4")(
    "auth/login",
    { email: "target@example.org", password },
    429,
  );
  await client("198.51.100.4")(
    "auth/login",
    { email: "another@example.org", password },
    401,
  );
});

test("account quota survives session rotation and IP changes without throttling other users", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_ACCOUNT_PER_MINUTE: "2",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  const a = client("198.51.100.1"),
    b = client("198.51.100.2"),
    c = client("198.51.100.3");
  const email = "one@example.org";
  await a("auth/register", { email, password });
  await b("auth/login", { email, password });
  await a("session");
  await b("session");
  await b("session", undefined, 429);
  await c("auth/register", { email: "two@example.org", password });
  await c("session");
});

test("AI route quotas apply only to model-assisted chat and explicit explanations", async (t) => {
  const client = await fixture(t, { RATE_LIMIT_AI_ACCOUNT_PER_MINUTE: "1" });
  const a = client();
  await a("auth/register", { email: "one@example.org", password });
  // Unknown connection: request is rejected by existing route validation,
  // after rate policy counts the attempted model request.
  await a("chat", { id: "absent", message: "check", assist: true }, 404);
  await a("chat", { id: "absent", message: "check" }, 404);
  await a("explain/absent", {}, 429);
});

test("connector limits count only valid tokens and group across IP changes", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_SNAPSHOT_TOKEN_PER_MINUTE: "1",
    RATE_LIMIT_MAX_KEYS: "4",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  const a = client("198.51.100.1"),
    connector = client("198.51.100.2");
  await a("auth/register", { email: "one@example.org", password });
  const {
    json: { code },
  } = await a("docker/pair", { name: "fixture" });
  // Attacker-supplied tokens cannot fill the valid-token bucket map.
  for (let i = 0; i < 5; i++)
    await connector("docker/snapshot", { rows: [] }, 403, {
      Authorization: "Bearer " + i.toString().padStart(48, "0"),
    });
  const {
    json: { token },
  } = await connector("docker/claim", { code, rows: [] });
  const auth = { Authorization: "Bearer " + token };
  await connector("docker/snapshot", { rows: [] }, 200, auth);
  await client("198.51.100.3")("docker/snapshot", { rows: [] }, 429, auth);
});

test("process-wide authentication ceiling applies across independent IP addresses and identities", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_AUTH_GLOBAL_PER_MINUTE: "2",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  await client("198.51.100.1")(
    "auth/login",
    { email: "one@example.org", password },
    401,
  );
  await client("198.51.100.2")(
    "auth/login",
    { email: "two@example.org", password },
    401,
  );
  await client("198.51.100.3")(
    "auth/login",
    { email: "three@example.org", password },
    429,
  );
  await client("198.51.100.3")("session");
});

test("process-wide API ceiling applies across independent IP addresses", async (t) => {
  const client = await fixture(t, {
    RATE_LIMIT_API_GLOBAL_PER_MINUTE: "2",
    RELAY_TRUSTED_PROXY_CIDRS: "127.0.0.1",
  });
  await client("198.51.100.1")("session");
  await client("198.51.100.2")("session");
  await client("198.51.100.3")("session", undefined, 429);
});
