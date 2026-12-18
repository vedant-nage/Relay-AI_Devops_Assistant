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
