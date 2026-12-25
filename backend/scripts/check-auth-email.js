// Isolated, interactive email/account smoke test. Never loads production storage.
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { createInterface } = require("node:readline/promises");
const { createApp } = require("../src/app");
const { validEmail } = require("../src/services/email");

const origin = "http://127.0.0.1:5079";
function tokenFromLink(link, action) {
  const url = new URL(link.trim());
  if (
    url.href !== origin + "/#" + action + "=" + url.hash.split("=")[1] ||
    !new RegExp("^#" + action + "=[a-f0-9]{64}$").test(url.hash)
  )
    throw Error("Unexpected account link");
  return url.hash.split("=")[1];
}

async function checkAccountEmail(env, readLink, log = console.log, transport) {
  const email = env.MAIL_FROM;
  if (
    !validEmail(email) ||
    (!transport &&
      (env.MAIL_PROVIDER === "brevo"
        ? !env.BREVO_API_KEY
        : !["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD"].every((k) => env[k])))
  )
    throw Error("Missing private email configuration");
  const app = await createApp(
    {
      MEMORY: "true",
      DEMO: "false",
      AI_PROVIDER: "off",
      REQUIRE_EMAIL_VERIFICATION: "true",
      MAIL_LINK_ORIGIN: origin,
      MAIL_FROM: email,
      MAIL_PROVIDER: env.MAIL_PROVIDER,
      BREVO_API_KEY: env.BREVO_API_KEY,
      SMTP_HOST: env.SMTP_HOST,
      SMTP_PORT: env.SMTP_PORT,
      SMTP_USER: env.SMTP_USER,
      SMTP_PASSWORD: env.SMTP_PASSWORD,
    },
    async () => {
      throw Error("Infrastructure access disabled");
    },
    async () => {
      throw Error("AI access disabled");
    },
    transport,
  );
  const server = app.listen(0, "127.0.0.1");
  const password = () => randomBytes(24).toString("hex");
  const initial = password(),
    verified = password(),
    updated = password();
  function client() {
    let cookie = "";
    return async (path, data, expected = 200) => {
      const response = await fetch(
        "http://127.0.0.1:" + server.address().port + "/api/" + path,
        {
          method: data ? "POST" : "GET",
          headers: {
            "Content-Type": "application/json",
            "X-Copilot": "web",
            cookie,
          },
          body: data ? JSON.stringify(data) : undefined,
          signal: AbortSignal.timeout(10000),
        },
      );
      if (response.headers.has("set-cookie"))
        cookie = response.headers.get("set-cookie").split(";")[0];
      if (response.status !== expected)
        throw Error(path + ": unexpected HTTP status " + response.status);
      return response.json();
    };
  }
  const changes = (token, password) => ({
    token,
    password,
    confirmPassword: password,
  });
  try {
    await once(server, "listening");
    const a = client(),
      b = client(),
      anon = client();
    await a("auth/register", { email, password: initial }, 202);
    await a("auth/login", { email, password: initial }, 403);
    log("PASS: unverified login blocked.");
    const v = tokenFromLink(await readLink("verify"), "verify");
    await a("auth/verify-email", changes(v, verified));
    await a("auth/verify-email", changes(v, verified), 400);
    await a("auth/login", { email, password: initial }, 401);
    await a("auth/login", { email, password: verified });
    await b("auth/login", { email, password: verified });
    log("PASS: verification and single-use verification link.");
    await anon("auth/forgot-password", { email }, 202);
    const r = tokenFromLink(await readLink("reset"), "reset");
    await anon("auth/reset-password", changes(r, updated));
    await anon("auth/reset-password", changes(r, updated), 400);
    for (const c of [a, b]) {
      if ((await c("session")).user !== null)
        throw Error("Session still active");
      await c("state", null, 401);
    }
    await a("auth/login", { email, password: verified }, 401);
    await a("auth/login", { email, password: updated });
    log(
      "PASS: password reset, replay prevention, old password and sessions revoked.",
    );
    // The final notification is queued asynchronously. Give the operator a chance
    // to confirm delivery before disposing the in-memory app and mail queue.
    await readLink("alert");
    log("PASS: account flow completed; isolated test data discarded.");
  } finally {
    server.close();
    await app.locals.close();
  }
}

if (require.main === module) {
  if (require("node:fs").existsSync(".env")) process.loadEnvFile(".env");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const prompt = (action) =>
    rl
      .question(
        action === "alert"
          ? "Confirm the password-changed email arrived (type yes): "
          : "Paste the " + action + " email's link here (do not click it): ",
        { signal: AbortSignal.timeout(300000) },
      )
      .then((answer) => {
        if (action === "alert" && answer.trim().toLowerCase() !== "yes")
          throw Error("Alert not confirmed");
        return answer;
      });
  checkAccountEmail(process.env, prompt)
    .catch(() => {
      console.error(
        "FAIL: account email smoke test did not complete. Check SMTP settings, inbox/spam, and use fresh links.",
      );
      process.exitCode = 1;
    })
    .finally(() => rl.close());
}
module.exports = { checkAccountEmail, tokenFromLink };
