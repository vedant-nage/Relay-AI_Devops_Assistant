const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createEmail } = require("../../src/services/email");
const { createSecretFilter } = require("../../src/security/secrets");
test("email uses configured trusted origin, rejects header injection and never exposes smtp secrets", async () => {
  const messages = [];
  const mail = createEmail(
    {
      MAIL_FROM: "relay@example.invalid",
      MAIL_LINK_ORIGIN: "https://relay.example.invalid",
    },
    {
      async sendMail(m) {
        messages.push(m);
      },
    },
  );
  assert.equal(
    mail.link("reset", "token"),
    "https://relay.example.invalid/#reset=token",
  );
  await assert.rejects(
    mail.send({
      to: "person@example.invalid\r\nBcc: another@example.invalid",
      subject: "example",
      text: "example",
    }),
    /Invalid recipient/,
  );
  await mail.send({
    to: "person@example.invalid",
    subject: "example",
    text: "example",
  });
  assert.deepEqual(messages[0].to, { address: "person@example.invalid" });
  assert.equal(messages[0].disableFileAccess, true);
  assert.equal(messages[0].disableUrlAccess, true);
  assert.throws(
    () =>
      createEmail(
        {
          MAIL_FROM: "relay@example.invalid",
          MAIL_LINK_ORIGIN: "http://remote.example.invalid",
        },
        { sendMail() {} },
      ),
    /trusted/,
  );
  assert.doesNotMatch(
    createSecretFilter({ SMTP_PASSWORD: "private-smtp-value" }).text(
      "private-smtp-value",
    ),
    /private-smtp-value/,
  );
});

test("account links are stored only as purpose-bound hashes, never raw email tokens", async (t) => {
  const { database, hash } = require("../../src/storage/store");
  const { accountId } = require("../../src/auth/password");
  const { createRecovery } = require("../../src/auth/recovery");
  const db = await database({ MEMORY: "true" });
  t.after(() => db.close());
  const root = db.scope("auth");
  const user = { id: "fixture-user", name: "owner@example.invalid" };
  const id = accountId(user.name);
  await root.add(
    "account",
    { user, authVersion: "version", emailVerifiedAt: Date.now() },
    id,
  );
  const jobs = [],
    messages = [];
  const recovery = createRecovery(
    root,
    {
      enabled: true,
      enqueue(fn) {
        jobs.push(fn);
      },
      link(action, token) {
        return "https://relay.example.invalid/#" + action + "=" + token;
      },
      async send(msg) {
        messages.push(msg);
      },
    },
    {},
  );
  recovery.request("reset", user.name);
  await jobs.shift()();
  const token = messages[0].text.match(/#reset=([a-f0-9]{64})/)[1];
  const stored = await root.get("account-link", hash("reset:" + token));
  assert.ok(stored);
  assert.equal(stored.accountId, id);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(token));
  assert.ok(!(await root.get("account-link", hash("verify:" + token))));
});

test("live email smoke runner exercises account lifecycle with an isolated transport", async () => {
  const { checkAccountEmail } = require("../../scripts/check-auth-email");
  const { setTimeout: sleep } = require("node:timers/promises");
  const messages = [],
    logs = [];
  await checkAccountEmail(
    { MAIL_FROM: "smoke@example.invalid" },
    async (action) => {
      for (let i = 0; i < 150; i++) {
        const item = messages.find((m) =>
          action === "alert"
            ? m.subject === "Your Relay password was changed"
            : m.text.includes("/#" + action + "="),
        );
        if (item)
          return action === "alert"
            ? "yes"
            : item.text.match(
                /http:\/\/127\.0\.0\.1:5079\/#(?:verify|reset)=[a-f0-9]{64}/,
              )[0];
        await sleep(10);
      }
      throw Error("No simulated email");
    },
    (message) => logs.push(message),
    {
      async sendMail(message) {
        messages.push(message);
      },
    },
  );
  assert.equal(logs.length, 4);
  assert.ok(messages.every((m) => m.to.address === "smoke@example.invalid"));
});

test("Brevo API uses a fixed HTTPS endpoint, bounded request, explicit provider, and redacts credentials", async () => {
  const key = "fixture-brevo-secret-not-real";
  const calls = [];
  const env = {
    MAIL_PROVIDER: "brevo",
    BREVO_API_KEY: key,
    MAIL_FROM: "relay@example.invalid",
    MAIL_LINK_ORIGIN: "https://relay.example.invalid",
    REQUIRE_EMAIL_VERIFICATION: "true",
    SMTP_HOST: "ignored.example.invalid",
  };
  const mail = createEmail(env, undefined, async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify({ messageId: "fixture" }), {
      status: 201,
    });
  });
  const msg = {
    to: "owner@example.invalid",
    subject: "Relay incident",
    text: "Fixture incident",
    messageId: "<00000000-0000-4000-8000-000000000000@relay.notification>",
  };
  await mail.send(msg);
  assert.equal(mail.required, true);
  assert.equal(calls[0].url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(calls[0].options.redirect, "error");
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(calls[0].options.headers["api-key"], key);
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    sender: { email: env.MAIL_FROM },
    to: [{ email: msg.to }],
    subject: msg.subject,
    textContent: msg.text,
    headers: { IdempotencyKey: "00000000-0000-4000-8000-000000000000" },
  });
  await assert.rejects(
    mail.send({ ...msg, to: "a@example.invalid\r\nBcc: b@example.invalid" }),
    /Invalid recipient/,
  );
  assert.equal(calls.length, 1);
  assert.throws(
    () => createEmail({ ...env, BREVO_API_KEY: "" }),
    /BREVO_API_KEY/,
  );
  assert.throws(
    () => createEmail({ ...env, BREVO_API_KEY: "bad\nkey" }),
    /BREVO_API_KEY/,
  );
  assert.throws(
    () => createEmail({ ...env, MAIL_PROVIDER: "unknown" }),
    /MAIL_PROVIDER/,
  );
  assert.doesNotMatch(
    createSecretFilter(env).text(key),
    /fixture-brevo-secret/,
  );
  await mail.close();
});

test("Brevo rejected requests and network failures never leak response bodies, secrets or recipients", async (t) => {
  const logs = [];
  t.mock.method(console, "info", (...parts) => logs.push(parts.join(" ")));
  t.mock.method(console, "warn", (...parts) => logs.push(parts.join(" ")));
  const env = {
    MAIL_PROVIDER: "brevo",
    BREVO_API_KEY: "fixture-private-value",
    MAIL_FROM: "relay@example.invalid",
    MAIL_LINK_ORIGIN: "https://relay.example.invalid",
  };
  const msg = {
    to: "owner@example.invalid",
    subject: "Verify",
    text: "one-time-link",
  };
  for (const status of [401, 403, 429, 500, 200]) {
    const mail = createEmail(
      env,
      undefined,
      async () =>
        new Response(
          "fixture-private-value one-time-link owner@example.invalid",
          { status },
        ),
    );
    await assert.rejects(
      mail.send(msg),
      (e) => e.message === "Brevo delivery rejected (HTTP " + status + ")",
    );
    await mail.close();
  }
  const failed = createEmail(env, undefined, async () => {
    throw Error("fixture-private-value one-time-link");
  });
  await assert.rejects(failed.send(msg), {
    message: "Brevo delivery request failed",
  });
  await failed.close();
  assert.match(logs.join("\n"), /HTTP 401/);
  assert.match(logs.join("\n"), /HTTPS request failed/);
  assert.doesNotMatch(
    logs.join("\n"),
    /fixture-private-value|one-time-link|owner@example.invalid/,
  );
});
