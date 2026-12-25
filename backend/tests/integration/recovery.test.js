const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createApp } = require("../../src/app");
const { setTimeout: sleep } = require("node:timers/promises");
const cfg = {
  MEMORY: "true",
  MAIL_FROM: "relay@example.invalid",
  MAIL_LINK_ORIGIN: "http://127.0.0.1:5000",
};
const email = "person@example.invalid",
  password = "initial-password-123",
  verifiedPassword = "verified-password-456",
  updatedPassword = "updated-password-789";
async function fixture(t, env = {}, mail = true, brevo = false) {
  const out = [];
  const app = await createApp(
    {
      ...cfg,
      ...env,
      ...(brevo
        ? { MAIL_PROVIDER: "brevo", BREVO_API_KEY: "fixture-only" }
        : {}),
    },
    undefined,
    undefined,
    mail && !brevo
      ? {
          async sendMail(message) {
            out.push(message);
          },
        }
      : undefined,
    brevo
      ? {
          emailFetch: async (url, opts) => {
            assert.equal(url, "https://api.brevo.com/v3/smtp/email");
            const payload = JSON.parse(opts.body);
            out.push({
              text: payload.textContent,
              subject: payload.subject,
              to: { address: payload.to[0].email },
            });
            return new Response(null, { status: 201 });
          },
        }
      : {},
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    app.locals.close();
  });
  function client() {
    let cookie = "";
    return async (path, data, status = 200, method) => {
      const r = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method: method || (data ? "POST" : "GET"),
          headers: {
            "Content-Type": "application/json",
            "X-Copilot": "web",
            cookie,
          },
          body: data ? JSON.stringify(data) : undefined,
        },
      );
      if (r.headers.has("set-cookie"))
        cookie = r.headers.get("set-cookie").split(";")[0];
      const json = await r.json();
      assert.equal(r.status, status, JSON.stringify(json));
      return json;
    };
  }
  async function message(action, index = 0) {
    for (let i = 0; i < 150; i++) {
      const matching = out.filter((x) => x.text.includes("/#" + action + "="));
      if (matching[index])
        return matching[index].text.match(
          new RegExp("#" + action + "=([a-f0-9]{64})"),
        )[1];
      await sleep(10);
    }
    throw Error("Expected fixture email not received");
  }
  return { client, out, message };
}
const credentials = { email, password };
const change = (token, p = updatedPassword) => ({
  token,
  password: p,
  confirmPassword: p,
});
test("verification blocks unverified login, safely replaces initial password, and uses single-use link", async (t) => {
  const { client, out, message } = await fixture(t);
  const a = client();
  const r = await a("auth/register", credentials, 202);
  assert.equal(r.pending, true);
  assert.equal((await a("session")).user, null);
  await a("auth/login", credentials, 403);
  const token = await message("verify");
  assert.doesNotMatch(JSON.stringify(r), new RegExp(token));
  await a("auth/verify-email", change(token, verifiedPassword));
  await a("auth/verify-email", change(token), 400);
  await a("auth/login", credentials, 401);
  const user = await a("auth/login", { email, password: verifiedPassword });
  assert.equal(user.emailVerified, true);
  assert.equal((await a("session")).user.emailVerified, true);
  assert.equal(out[0].to.address, email);
  assert.doesNotMatch(
    JSON.stringify(out),
    new RegExp(password + "|" + verifiedPassword),
  );
});
test("reset response is generic, duplicate sends suppressed, token scoped and all sessions revoked", async (t) => {
  const { client, out, message } = await fixture(t);
  const a = client(),
    b = client(),
    anon = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  await a("auth/login", { email, password: verifiedPassword });
  await b("auth/login", { email, password: verifiedPassword });
  assert.equal((await a("session")).user.emailVerified, true);
  const known = await anon("auth/forgot-password", { email }, 202);
  const unknown = await anon(
    "auth/forgot-password",
    { email: "unknown@example.invalid" },
    202,
  );
  assert.deepEqual(known, unknown);
  await anon("auth/forgot-password", { email }, 202);
  const token = await message("reset");
  await sleep(40);
  assert.equal(out.filter((m) => m.text.includes("#reset=")).length, 1);
  assert.doesNotMatch(JSON.stringify(known), new RegExp(token));
  await anon("auth/verify-email", change(token), 400);
  await anon(
    "auth/reset-password",
    { ...change(token), confirmPassword: "different-password" },
    400,
  );
  await anon("auth/reset-password", change(token));
  await anon("auth/reset-password", change(token), 400);
  assert.equal((await a("session")).user, null);
  assert.equal((await b("session")).user, null);
  await a("state", null, 401);
  await b("state", null, 401);
  await a("auth/login", { email, password: verifiedPassword }, 401);
  assert.equal(
    (await a("auth/login", { email, password: updatedPassword })).emailVerified,
    true,
  );
  for (
    let i = 0;
    i < 30 && !out.some((x) => x.subject === "Your Relay password was changed");
    i++
  )
    await sleep(10);
  assert.ok(out.some((x) => x.subject === "Your Relay password was changed"));
});
test("existing unverified workspaces cannot be recovered by mailbox alone", async (t) => {
  const { client, out, message } = await fixture(t, {
    REQUIRE_EMAIL_VERIFICATION: "false",
  });
  const a = client();
  await a("auth/register", credentials);
  const token = await message("verify");
  await a("auth/forgot-password", { email }, 202);
  await a("auth/verify-email", change(token), 400);
  await a(
    "auth/verify-email",
    { ...change(token), currentPassword: "wrong-password-123" },
    400,
  );
  await a("auth/verify-email", { ...change(token), currentPassword: password });
  assert.equal((await a("session")).user, null);
  assert.equal(
    (await a("auth/login", { email, password: updatedPassword })).emailVerified,
    true,
  );
  assert.equal(out.filter((m) => m.text.includes("#reset=")).length, 0);
});
test("expired verification and reset links are rejected even before storage cleanup", async (t) => {
  const { client, message } = await fixture(t);
  const a = client();
  await a("auth/register", credentials, 202);
  const token = await message("verify");
  const base = Date.now();
  const clock = t.mock.method(Date, "now", () => base + 61 * 60000);
  await a("auth/verify-email", change(token), 400);
  clock.mock.restore();
  // The first verification token was never usable after expiry.
  assert.equal((await a("session")).user, null);
});
test("expired reset token and simultaneous redemption cannot change a password twice", async (t) => {
  const { client, message } = await fixture(t);
  const a = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  await a("auth/forgot-password", { email }, 202);
  const token = await message("reset");
  const base = Date.now();
  const clock = t.mock.method(Date, "now", () => base + 16 * 60000);
  await a("auth/reset-password", change(token), 400);
  await a("auth/forgot-password", { email }, 202);
  const next = await message("reset", 1);
  const result = await Promise.allSettled([
    a("auth/reset-password", change(next)),
    a("auth/reset-password", change(next, "different-password-789")),
  ]);
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(result.filter((x) => x.status === "rejected").length, 1);
  clock.mock.restore();
});
test("email off preserves development login and recovery is unavailable", async (t) => {
  const { client } = await fixture(t, {}, false);
  const a = client();
  assert.equal((await a("session")).emailEnabled, false);
  assert.equal((await a("auth/register", credentials)).emailVerified, false);
  await a("auth/forgot-password", { email }, 503);
  await assert.rejects(
    createApp({ MEMORY: "true", REQUIRE_EMAIL_VERIFICATION: "true" }),
    /SMTP/,
  );
});

test("a successful reset invalidates other outstanding links for the same account", async (t) => {
  const { client, message } = await fixture(t);
  const a = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  await a("auth/forgot-password", { email }, 202);
  const first = await message("reset");
  const base = Date.now();
  const clock = t.mock.method(Date, "now", () => base + 61000);
  await a("auth/forgot-password", { email }, 202);
  const second = await message("reset", 1);
  await a("auth/reset-password", change(first));
  await a("auth/reset-password", change(second), 400);
  clock.mock.restore();
});

const passwordChange = (currentPassword, password = updatedPassword) => ({
  currentPassword,
  password,
  confirmPassword: password,
});
test("signed-in password change verifies current password and revokes sessions and reset links", async (t) => {
  const { client, message, out } = await fixture(t);
  const a = client(),
    b = client(),
    anon = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  // Wait for verification notification so it cannot be confused with the change.
  for (
    let i = 0;
    i < 150 && !out.some((m) => m.subject === "Relay account verified");
    i++
  )
    await sleep(10);
  await a("auth/login", { email, password: verifiedPassword });
  await b("auth/login", { email, password: verifiedPassword });
  await anon("auth/forgot-password", { email }, 202);
  const reset = await message("reset");
  await anon("auth/change-password", passwordChange(verifiedPassword), 401);
  await a("auth/change-password", passwordChange("incorrect-password"), 403);
  await a(
    "auth/change-password",
    passwordChange(verifiedPassword, verifiedPassword),
    400,
  );
  await a(
    "auth/change-password",
    {
      ...passwordChange(verifiedPassword),
      confirmPassword: "different-password",
    },
    400,
  );
  await a(
    "auth/change-password",
    passwordChange(verifiedPassword, "short"),
    400,
  );
  assert.equal((await a("session")).user.emailVerified, true);
  const result = await a(
    "auth/change-password",
    passwordChange(verifiedPassword),
  );
  assert.equal(
    result.message,
    "Password changed. Sign in with your new password.",
  );
  assert.equal((await a("session")).user, null);
  assert.equal((await b("session")).user, null);
  await b("state", null, 401);
  await anon("auth/reset-password", change(reset), 400);
  await a("auth/login", { email, password: verifiedPassword }, 401);
  assert.equal(
    (await a("auth/login", { email, password: updatedPassword })).emailVerified,
    true,
  );
  for (
    let i = 0;
    i < 150 &&
    !out.some((m) => m.subject === "Your Relay password was changed");
    i++
  )
    await sleep(10);
  const alert = out.find(
    (m) => m.subject === "Your Relay password was changed",
  );
  assert.equal(alert.to.address, email);
  for (const value of [verifiedPassword, updatedPassword, reset])
    assert.ok(!JSON.stringify({ result, alert }).includes(value));
});

test("password changes work without email, cannot target another account, and reject demo accounts", async (t) => {
  const { client } = await fixture(t, {}, false);
  const a = client(),
    b = client(),
    demo = client();
  const other = "another@example.invalid";
  await a("auth/register", credentials);
  await b("auth/register", { email: other, password });
  await demo("auth/demo", {});
  await demo("auth/change-password", passwordChange(password), 403);
  await a("auth/change-password", {
    ...passwordChange(password),
    email: other,
  });
  await a("auth/login", credentials, 401);
  await a("auth/login", { email, password: updatedPassword });
  assert.equal((await b("session")).user.name, other);
  await b("auth/login", { email: other, password });
});

test("simultaneous password changes allow only one winner", async (t) => {
  const { client } = await fixture(t, {}, false);
  const a = client(),
    b = client(),
    anon = client();
  await a("auth/register", credentials);
  await b("auth/login", credentials);
  const candidates = [updatedPassword, "another-valid-password"];
  const outcomes = await Promise.allSettled([
    a("auth/change-password", passwordChange(password, candidates[0])),
    b("auth/change-password", passwordChange(password, candidates[1])),
  ]);
  assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
  const winner = outcomes.findIndex((x) => x.status === "fulfilled");
  await anon("auth/login", { email, password: candidates[winner] });
  await anon("auth/login", { email, password: candidates[1 - winner] }, 401);
  await anon("auth/login", credentials, 401);
});

test("password change attempts are rate limited without changing credentials", async (t) => {
  const { client } = await fixture(t, {}, false);
  const a = client();
  await a("auth/register", credentials);
  for (let i = 0; i < 8; i++)
    await a(
      "auth/change-password",
      passwordChange("wrong-current-password"),
      403,
    );
  await a("auth/change-password", passwordChange(password), 429);
  await a("auth/login", credentials);
});

test("account profile persists across sessions and password changes without modifying identity", async (t) => {
  const { client, message } = await fixture(t);
  const a = client(),
    b = client(),
    anon = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  const original = await a("auth/login", { email, password: verifiedPassword });
  assert.equal(original.displayName, "");
  assert.equal(original.organization, "");
  await b("auth/login", { email, password: verifiedPassword });
  const profile = {
    displayName: "  Vedant Example  ",
    organization: "Example organization",
  };
  await anon("auth/profile", profile, 401, "PATCH");
  const edited = await a("auth/profile", profile, 200, "PATCH");
  assert.deepEqual(edited, {
    id: original.id,
    name: email,
    emailVerified: true,
    displayName: "Vedant Example",
    organization: profile.organization,
  });
  assert.deepEqual((await b("session")).user, edited);
  await a("auth/change-password", passwordChange(verifiedPassword));
  assert.equal((await b("session")).user, null);
  assert.deepEqual(
    await a("auth/login", { email, password: updatedPassword }),
    edited,
  );
  const cleared = await a(
    "auth/profile",
    { displayName: "", organization: "" },
    200,
    "PATCH",
  );
  assert.equal(cleared.displayName, "");
  assert.equal(cleared.organization, "");
  assert.equal(cleared.name, email);
});

test("profile updates reject identity changes, invalid fields, markup and demo accounts", async (t) => {
  const { client } = await fixture(t, {}, false);
  const a = client(),
    b = client(),
    demo = client();
  const other = "other@example.invalid";
  const first = await a("auth/register", credentials);
  const second = await b("auth/register", { email: other, password });
  await demo("auth/demo", {});
  const valid = { displayName: "Example", organization: "Company" };
  await demo("auth/profile", valid, 403, "PATCH");
  for (const bad of [
    { ...valid, email: other },
    { ...valid, id: second.id },
    { ...valid, emailVerified: true },
    { ...valid, displayName: "<script>" },
    { ...valid, displayName: "a".repeat(81) },
    { ...valid, organization: "a".repeat(121) },
    { ...valid, organization: "broken\nline" },
    { ...valid, displayName: { name: "Example" } },
    { displayName: "Example" },
  ])
    await a("auth/profile", bad, 400, "PATCH");
  assert.deepEqual((await a("session")).user, first);
  assert.deepEqual((await b("session")).user, second);
  await a("auth/profile", valid, 200, "PATCH");
  assert.deepEqual((await b("session")).user, second);
});

test("Brevo HTTPS transport supports verification and password recovery end to end", async (t) => {
  const { client, message } = await fixture(t, {}, true, true);
  const a = client();
  await a("auth/register", credentials, 202);
  await a(
    "auth/verify-email",
    change(await message("verify"), verifiedPassword),
  );
  await a("auth/login", { email, password: verifiedPassword });
  await a("auth/forgot-password", { email }, 202);
  await a("auth/reset-password", change(await message("reset")));
  assert.equal((await a("session")).user, null);
  await a("auth/login", { email, password: verifiedPassword }, 401);
  assert.equal(
    (await a("auth/login", { email, password: updatedPassword })).emailVerified,
    true,
  );
});
