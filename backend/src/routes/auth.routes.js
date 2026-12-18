const { rateLimit } = require("express-rate-limit");
const { promisify } = require("node:util");
const { randomBytes, timingSafeEqual, scrypt } = require("node:crypto");
const { hash, uuid } = require("../storage/store");
const { ensure } = require("../utils/ensure");
const { samples } = require("../demo/samples");
const { hours } = require("../config/session");
const passwordHash = async (p, s) =>
  (await promisify(scrypt)(p, s, 64)).toString("hex");
function registerAuthRoutes(app, { env, root, db, cookie }) {
  app.post(
    "/api/auth/:action",
    rateLimit({ windowMs: 60000, limit: 15 }),
    async (req, res) => {
      const { action } = req.params;
      let user;
      if (action === "demo") {
        ensure(env.DEMO !== "false", "Demo disabled.", 403);
        user = { id: uuid(), name: "Demo workspace", demo: true };
        const space = db.scope(user.id);
        for (const c of samples())
          await space.add(
            "link",
            { ...c, writable: c.kind !== "AWS" },
            uuid(),
            hours,
          );
      } else {
        ensure(["register", "login"].includes(action), "Invalid action.");
        const email = String(req.body.email || "")
            .toLowerCase()
            .trim(),
          p = req.body.password;
        ensure(
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
            email.length <= 180 &&
            typeof p === "string" &&
            p.length >= 10 &&
            p.length <= 256,
          "Enter a valid email and a password of 10–256 characters.",
        );
        const id = hash("account:" + email),
          existing = await root.get("account", id);
        if (action === "register") {
          ensure(
            !env.INVITE_CODE || req.body.invite === env.INVITE_CODE,
            "An invitation code is required.",
            403,
          );
          ensure(!existing, "Account already exists.", 409);
          const salt = uuid();
          user = { id: uuid(), name: email };
          await root.add(
            "account",
            { user, salt, digest: await passwordHash(p, salt) },
            id,
          );
        } else {
          const candidate = await passwordHash(p, existing?.salt || uuid());
          ensure(
            existing &&
              timingSafeEqual(
                Buffer.from(candidate),
                Buffer.from(existing.digest),
              ),
            "Invalid email or password.",
            401,
          );
          user = existing.user;
        }
      }
      if (req.user) await root.remove("session", req.sid);
      const token = randomBytes(32).toString("hex");
      await root.add("session", { user }, hash(token), hours);
      res.cookie("desk", token, { ...cookie, maxAge: hours }).json(user);
    },
  );
  app.get("/api/session", (req, res) =>
    res.json({
      user: req.user || null,
      demo: env.DEMO !== "false",
      invite: !!env.INVITE_CODE,
    }),
  );
}
module.exports = { registerAuthRoutes };
