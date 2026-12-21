const emailPattern = /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const validEmail = (value) =>
  typeof value === "string" &&
  value.length <= 180 &&
  emailPattern.test(value) &&
  !/[,;"]/u.test(value);

function createEmail(env, injectedTransport) {
  const enabled = Boolean(injectedTransport || env.SMTP_HOST);
  const required =
    env.REQUIRE_EMAIL_VERIFICATION === "true" ||
    (env.REQUIRE_EMAIL_VERIFICATION !== "false" &&
      (enabled || Boolean(env.PUBLIC_ORIGIN)));
  if (!enabled) {
    if (required) throw Error("Email verification requires configured SMTP");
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
  // Bounded, best-effort queue. No token, recipient, SMTP response or credential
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
