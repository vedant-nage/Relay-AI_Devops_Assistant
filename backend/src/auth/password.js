const { promisify } = require("node:util");
const { scrypt, timingSafeEqual } = require("node:crypto");
const { uuid, hash } = require("../storage/store");
const passwordHash = async (password, salt) =>
  (await promisify(scrypt)(password, salt, 64)).toString("hex");
const validPassword = (p) =>
  typeof p === "string" && p.length >= 10 && p.length <= 256;
const accountId = (email) => hash("account:" + email);
const version = (account) => account.authVersion || null;
const publicUser = (account) => ({
  id: account.user.id,
  name: account.user.name,
  displayName: account.profile?.displayName || "",
  organization: account.profile?.organization || "",
  emailVerified: Boolean(account.emailVerifiedAt),
});
async function newPassword(password) {
  const salt = uuid();
  return {
    salt,
    digest: await passwordHash(password, salt),
    authVersion: uuid(),
  };
}
async function matches(account, password) {
  const digest = await passwordHash(password, account?.salt || uuid());
  return Boolean(
    account &&
    timingSafeEqual(Buffer.from(digest), Buffer.from(account.digest)),
  );
}
module.exports = {
  validPassword,
  accountId,
  version,
  publicUser,
  newPassword,
  matches,
};
