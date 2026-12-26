const { ensure } = require("../utils/ensure");
const { hash } = require("../storage/store");
const { accountId, publicUser, version } = require("../auth/password");

const memberType = "workspace-member";
const roles = ["viewer", "analyst"];
const validId = (id) =>
  typeof id === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    id,
  );
const memberKey = (owner, member) =>
  hash(JSON.stringify(["membership", owner, member]));
const summary = ({ owner, memberId, role, label }) => ({
  owner,
  memberId,
  role,
  label,
});

function registerTeamRoutes(app, { db, root, mail }) {
  const signedIn = (req) =>
    ensure(req.user && !req.user.demo, "Sign in with a real account.", 403);

  // All membership changes act on the caller's personal workspace, never on
  // a workspace selected in request headers or supplied in the body.
  app.get("/api/team", async (req, res) => {
    signedIn(req);
    const personal = db.scope(req.user.id);
    const [members, shared] = await Promise.all([
      personal.all(memberType, 100),
      db.membershipsFor(req.user.id),
    ]);
    res.json({ members: members.map(summary), shared: shared.map(summary) });
  });
  app.post("/api/team/members", async (req, res) => {
    signedIn(req);
    const { memberId, role, label } = req.body || {};
    ensure(
      validId(memberId) && memberId !== req.user.id,
      "Enter a different Relay account ID.",
    );
    ensure(roles.includes(role), "Choose viewer or analyst.");
    ensure(
      typeof label === "string" &&
        label.trim() &&
        label.length <= 80 &&
        !/[\p{C}<>]/u.test(label),
      "Enter a valid workspace name.",
    );
    await req.assertSession();
    const space = db.scope(req.user.id);
    const id = memberKey(req.user.id, memberId);
    const old = await space.get(memberType, id);
    const record = {
      memberId,
      role,
      label: label.trim(),
      accountKey: accountId(req.user.name),
    };
    if (old)
      ensure(
        await space.update(old, record),
        "Membership changed. Retry.",
        409,
      );
    else {
      ensure(
        (await space.all(memberType, 100)).length < 100,
        "Workspace member limit reached.",
        409,
      );
      try {
        await space.add(memberType, record, id);
      } catch (err) {
        if (await space.get(memberType, id))
          ensure(false, "Membership changed. Retry.", 409);
        throw err;
      }
    }
    await space.add("audit", {
      action: "Team access granted",
      label: role,
      detail: memberId,
      actor: req.user.id,
    });
    res.json({ memberId, role });
  });
  app.delete("/api/team/members/:id", async (req, res) => {
    signedIn(req);
    ensure(validId(req.params.id), "Membership unavailable.", 404);
    await req.assertSession();
    const space = db.scope(req.user.id);
    const removed = await space.remove(
      memberType,
      memberKey(req.user.id, req.params.id),
    );
    ensure(removed, "Membership unavailable.", 404);
    await space.add("audit", {
      action: "Team access revoked",
      label: removed.role,
      detail: removed.memberId,
      actor: req.user.id,
    });
    res.json({});
  });

  app.use("/api", async (req, _res, next) => {
    if (!req.user) return next();
    req.workspaceUser = req.user;
    req.workspaceVersion = req.authVersion;
    req.workspaceRole = "owner";
    const selected = req.headers["x-relay-workspace"];
    // Logout is account-scoped even when a shared workspace has been revoked.
    if (!selected || selected === req.user.id || req.path === "/logout")
      return next();
    ensure(!req.user.demo && validId(selected), "Workspace unavailable.", 404);
    const space = db.scope(selected);
    const resolve = async () => {
      const member = await space.get(
        memberType,
        memberKey(selected, req.user.id),
      );
      if (
        !member ||
        member.memberId !== req.user.id ||
        !roles.includes(member.role)
      )
        return null;
      const account = await root.get("account", member.accountKey);
      if (
        account?.user?.id !== selected ||
        (mail.required && !account.emailVerifiedAt)
      )
        return null;
      return { member, account };
    };
    const access = await resolve();
    ensure(access, "Workspace unavailable.", 404);
    const { member, account } = access;
    // Explicit allowlist: new routes are owner-only unless reviewed here.
    const read =
      (req.method === "GET" || req.method === "HEAD") &&
      /^\/(?:state|links\/[^/]+|resources\/[^/]+\/[^/]+|metrics\/[^/]+|log-analysis\/[^/]+\/[^/]+|hosting\/[^/]+\/deployments|runs\/[^/]+)\/?$/.test(
        req.path,
      );
    const localChat =
      member.role === "analyst" &&
      req.method === "POST" &&
      /^\/chat\/?$/.test(req.path) &&
      !req.body?.assist;
    ensure(
      read || localChat,
      "Your workspace role does not allow this operation.",
      403,
    );
    req.space = space;
    req.workspaceUser = publicUser(account);
    req.workspaceVersion = version(account);
    req.workspaceRole = member.role;
    const assertSession = req.assertSession;
    req.assertSession = async () => {
      await assertSession();
      const fresh = await resolve();
      ensure(
        fresh?.member.rev === member.rev &&
          fresh.member.owner === selected &&
          version(fresh.account) === req.workspaceVersion,
        "Workspace access changed.",
        403,
      );
    };
    next();
  });
}
module.exports = { registerTeamRoutes };
