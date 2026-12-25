const emailPattern = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const validEmail = (value) =>
  typeof value === "string" &&
  value.length <= 180 &&
  emailPattern.test(value) &&
  !/[,;"]/u.test(value);

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

// Fixed destination, no redirects, and no raw provider response or credential
// in errors/logs. A 201 indicates provider acceptance, not inbox delivery.
function brevoTransport(key, request) {
  if (
    typeof key !== "string" ||
    !key ||
    key.length > 2048 ||
    /\s|[\x00-\x1f\x7f]/.test(key)
  )
    throw Error("Set a valid BREVO_API_KEY for Brevo delivery");
  return {
    async sendMail(message) {
      const stableId = /^<([a-f0-9-]{36})@relay\.notification>$/.exec(
        message.messageId || "",
      )?.[1];
      let response;
      try {
        response = await request(BREVO_URL, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: {
            "api-key": key,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: { email: message.from.address },
            to: [{ email: message.to.address }],
            subject: message.subject,
            textContent: message.text,
            ...(stableId ? { headers: { IdempotencyKey: stableId } } : {}),
          }),
        });
      } catch {
        console.warn("[relay-mail] Brevo HTTPS request failed");
        throw Error("Brevo delivery request failed");
      }
      // Never retain the response body (may contain provider-specific details).
      try {
        await response.body?.cancel();
      } catch {}
      if (response.status !== 201) {
        const status = Number.isInteger(response.status)
          ? response.status
          : "unknown";
        console.warn(
          "[relay-mail] Brevo delivery rejected (HTTP " + status + ")",
        );
        throw Error("Brevo delivery rejected (HTTP " + status + ")");
      }
      console.info("[relay-mail] Brevo accepted message (HTTP 201)");
    },
  };
}

function createEmail(env, injectedTransport, request = fetch) {
  const provider = env.MAIL_PROVIDER || "smtp";
  if (!["smtp", "brevo"].includes(provider))
    throw Error("Invalid MAIL_PROVIDER");
  const enabled = Boolean(
    injectedTransport ||
    (provider === "brevo" ? env.BREVO_API_KEY : env.SMTP_HOST),
  );
  if (provider === "brevo" && !enabled)
    throw Error("Set BREVO_API_KEY for Brevo delivery");
  const required =
    env.REQUIRE_EMAIL_VERIFICATION === "true" ||
    (env.REQUIRE_EMAIL_VERIFICATION !== "false" &&
      (enabled || Boolean(env.PUBLIC_ORIGIN)));
  if (!enabled) {
    if (required)
      throw Error("Email verification requires configured SMTP or Brevo API");
    return { enabled: false, required: false };
  }
  const from = env.MAIL_FROM;
  if (!validEmail(from)) throw Error("Set MAIL_FROM to a single email address");
  const origin = new URL(env.MAIL_LINK_ORIGIN || env.PUBLIC_ORIGIN || "");
  const local =
    origin.protocol === "http:" &&
    ["127.0.0.1", "localhost"].includes(origin.hostname);
  if (
    (!local && origin.protocol !== "https:") ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw Error("Set a trusted MAIL_LINK_ORIGIN");
  let transport = injectedTransport;
  if (!transport && provider === "brevo") {
    transport = brevoTransport(env.BREVO_API_KEY, request);
    console.info("[relay-mail] Brevo HTTPS transport configured");
  }
  if (!transport) {
    const port = Number(env.SMTP_PORT || 587);
    if (
      !Number.isSafeInteger(port) ||
      port < 1 ||
      port > 65535 ||
      Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)
    )
      throw Error("Invalid SMTP configuration");
    transport = require("nodemailer").createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      ...(env.SMTP_USER
        ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }
        : {}),
      tls: { rejectUnauthorized: true },
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      logger: false,
      debug: false,
    });
  }
  // Bounded, best-effort queue. No token, recipient, provider response or credential
  // is logged. An unavailable transport cannot disclose account existence.
  const pending = [];
  let running, closing;
  function drain() {
    if (!running) {
      running = (async () => {
        while (pending.length) {
          try {
            await pending.shift()();
          } catch {
            /* user can request a new link */
          }
        }
      })().finally(() => {
        running = undefined;
      });
    }
    return running;
  }
  function enqueue(work) {
    if (closing || pending.length >= 100) return false;
    pending.push(work);
    setImmediate(drain);
    return true;
  }
  async function send({ to, subject, text, messageId }) {
    if (!validEmail(to)) throw Error("Invalid recipient");
    await transport.sendMail({
      from: { address: from },
      to: { address: to },
      subject,
      text,
      ...(messageId ? { messageId } : {}),
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
  function link(action, token) {
    return origin.origin + "/#" + action + "=" + token;
  }
  return {
    enabled,
    required,
    enqueue,
    send,
    link,
    close() {
      if (!closing)
        closing = (async () => {
          // No new queued work; finish what was accepted before closing.
          while (running || pending.length) await drain();
          transport.close?.();
        })();
      return closing;
    },
  };
}
module.exports = { createEmail, validEmail };
