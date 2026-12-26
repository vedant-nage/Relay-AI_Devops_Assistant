const { scopeFor, allowsReference } = require("../providers/docker-scope");
const { randomUUID } = require("node:crypto");
const { accountId } = require("../auth/password");
const MAX_ATTEMPTS = 5;
const LEASE_MS = 5 * 60_000;
const RETRY_MS = [30_000, 120_000, 600_000, 1800_000];

// Incident transitions and their outbox entries share a single atomic document.
// Materialization is repeatable: a crash after inserting a job but before
// removing its outbox entry cannot create a second job.
function createIncidentDelivery({
  db,
  mail,
  enabled,
  now = Date.now,
  auto = true,
}) {
  let closed = false,
    running = null,
    requested = false,
    timer;
  async function materialize(state) {
    const space = db.scope(state.owner);
    for (const staged of state.outbox.slice(0, 20)) {
      // Verify the outbox still belongs to the selected tenant before copying it.
      const current = await space.get(state.type, state._id);
      const entry = current?.outbox?.find((x) => x.id === staged.id);
      if (!entry) continue;
      try {
        await space.add(
          "incident-email",
          { ...entry, status: "pending", attempts: 0, dueAt: entry.createdAt },
          entry.id,
        );
      } catch (err) {
        if (!(await space.get("incident-email", entry.id))) throw err;
      }
      // Preserve new transitions from a concurrent observer.
      for (let i = 0; i < 5; i++) {
        const current = await space.get(state.type, state._id);
        if (!current?.outbox?.some((x) => x.id === entry.id)) break;
        if (
          await space.update(current, {
            outbox: current.outbox.filter((x) => x.id !== entry.id),
          })
        )
          break;
      }
    }
  }
  async function process(job) {
    const space = db.scope(job.owner);
    if (job.attempts >= MAX_ATTEMPTS) {
      await space.update(job, {
        status: "failed",
        dueAt: null,
        finishedAt: now(),
        reason: "attempts-exhausted",
      });
      return;
    }
    const claimToken = randomUUID();
    if (
      !(await space.update(job, {
        status: "sending",
        claimToken,
        attempts: job.attempts + 1,
        dueAt: now() + LEASE_MS,
      }))
    )
      return;
    const claimed = await space.get("incident-email", job._id);
    // Never act on a superseding claim, even if a process was suspended.
    if (
      claimed?.status !== "sending" ||
      claimed.claimToken !== claimToken ||
      claimed.dueAt <= now()
    )
      return;
    const account = await db.scope("auth").get("account", claimed.accountKey);
    const website = claimed.targetType === "website-monitor";
    const link = await space.get(
      website ? "website-monitor" : "link",
      claimed.linkId,
    );
    if (
      account?.user?.id !== job.owner ||
      !account.emailVerifiedAt ||
      accountId(account.user.name) !== claimed.accountKey ||
      (website ? link?.generation : link?.rev) !== claimed.linkRev ||
      (!website &&
        link &&
        !allowsReference(await scopeFor(space, link), link, claimed.reference))
    ) {
      await space.update(claimed, {
        status: "cancelled",
        dueAt: null,
        finishedAt: now(),
        reason: "recipient-or-connection-changed",
      });
      return;
    }
    const incident = claimed.event === "incident";
    const connector = ["connector-offline", "connector-online"].includes(
      claimed.event,
    );
    const offline = claimed.event === "connector-offline";
    let accepted = false;
    try {
      await mail.send({
        to: account.user.name,
        subject: connector
          ? offline
            ? "Relay connection unavailable"
            : "Relay connection restored"
          : incident
            ? "Relay incident detected"
            : "Relay recovery observed",
        text: [
          claimed.kind + " · Reference: " + claimed.reference,
          connector
            ? "Connection status only; application health is not established."
            : incident
              ? "Relay observed a new incident."
              : "Relay observed positive recovery evidence for the previously tracked incident.",
          ...claimed.reasons,
          connector
            ? "Open Relay Connections to investigate monitoring access."
            : "Open Relay and match the alert reference in the resource list. This is not proof of complete application health.",
        ].join("\n"),
        messageId: "<" + claimed._id + "@relay.notification>",
      });
      accepted = true;
    } catch {
      /* Never persist raw SMTP replies, addresses or credentials. */
    }
    if (accepted)
      await space.update(claimed, {
        status: "sent",
        dueAt: null,
        finishedAt: now(),
        reason: null,
      });
    else if (claimed.attempts >= MAX_ATTEMPTS)
      await space.update(claimed, {
        status: "failed",
        dueAt: null,
        finishedAt: now(),
        reason: "attempts-exhausted",
      });
    else
      await space.update(claimed, {
        status: "retrying",
        dueAt: now() + RETRY_MS[claimed.attempts - 1],
        reason: "smtp-unavailable",
      });
  }
  async function run() {
    for (const state of await db.stagedAlerts(10)) {
      if (closed) return;
      try {
        await materialize(state);
      } catch {
        /* Retry durable staging later. */
      }
    }
    for (const job of await db.dueAlerts(now(), 5)) {
      if (closed) return;
      try {
        await process(job);
      } catch {
        /* A claimed job becomes eligible after its lease. */
      }
    }
  }
  function tick() {
    if (!enabled || closed) return Promise.resolve();
    if (!running)
      running = run()
        .catch(() => {})
        .finally(() => {
          running = null;
          if (requested && !closed) {
            requested = false;
            kick();
          }
        });
    return running;
  }
  function kick() {
    if (!enabled || closed || !auto) return;
    if (running) {
      requested = true;
      return;
    }
    void tick();
  }
  if (enabled && auto) {
    timer = setInterval(kick, 5000);
    timer.unref();
    kick();
  }
  return {
    tick,
    kick,
    async close() {
      closed = true;
      clearInterval(timer);
      await running;
    },
  };
}
module.exports = { createIncidentDelivery, MAX_ATTEMPTS, LEASE_MS, RETRY_MS };
