const { STSClient, AssumeRoleCommand } = require("@aws-sdk/client-sts");
const { ensure } = require("../utils/ensure");
const { validate } = require("../config/provider-validation");
const { aws } = require("./aws");
const { kubernetes } = require("./kubernetes");

function roleCredentials(c, owner, env, client) {
  ensure(
    /^arn:aws:iam::\d{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/.test(c.roleArn) &&
      /^[a-z]{2}-[a-z]+-\d$/.test(c.region),
    "Invalid role or region.",
  );
  const allowed = JSON.parse(env.RELAY_AWS_ROLES || "{}");
  ensure(
    Array.isArray(allowed[owner]) && allowed[owner].includes(c.roleArn),
    "Ask the administrator to allow this role for your Relay account.",
    403,
  );
  let session;
  return async () => {
    if (session && session.expiration.getTime() > Date.now() + 60000)
      return session;
    const sts =
      client ||
      new STSClient({
        region: c.region,
        ignoreConfiguredEndpointUrls: true,
        maxAttempts: 2,
      });
    const { Credentials: v } = await sts.send(
      new AssumeRoleCommand({
        RoleArn: c.roleArn,
        ExternalId: owner,
        RoleSessionName: "relay-" + owner,
        DurationSeconds: 900,
      }),
      { abortSignal: AbortSignal.timeout(12000) },
    );
    ensure(
      v?.AccessKeyId &&
        v.SecretAccessKey &&
        v.SessionToken &&
        v.Expiration > Date.now(),
      "Role session unavailable.",
      502,
    );
    session = {
      accessKeyId: v.AccessKeyId,
      secretAccessKey: v.SecretAccessKey,
      sessionToken: v.SessionToken,
      expiration: v.Expiration,
    };
    return session;
  };
}
function serviceAccount(c, env) {
  const { mode, ...settings } = c;
  validate("Kubernetes", settings, env);
  let claims;
  try {
    claims = JSON.parse(
      Buffer.from(c.token.split(".")[1], "base64url").toString(),
    );
  } catch {}
  const now = Date.now() / 1000;
  // Local checks constrain lifetime and scope. The cluster validates the signature.
  ensure(
    c.token.split(".").length === 3 &&
      claims?.sub ===
        "system:serviceaccount:" + c.namespace + ":relay-reader" &&
      Number.isInteger(claims.exp) &&
      Number.isInteger(claims.iat) &&
      claims.iat <= now + 30 &&
      claims.exp > now &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= 3600 &&
      claims.exp <= now + 3630,
    "Use a current relay-reader token issued for at most one hour.",
    403,
  );
  const reader = kubernetes(settings);
  // Restrict Relay itself even when the supplied service account has wider RBAC.
  return {
    inventory: reader.inventory,
    inspect: reader.inspect,
    metric: reader.metric,
    async group(tab) {
      ensure(
        ["Services", "Events"].includes(tab),
        "This connection is restricted to its namespace.",
        403,
      );
      return reader.group(tab);
    },
    async extra(what) {
      ensure(
        what === "services",
        "This connection is restricted to its namespace.",
        403,
      );
      return reader.extra(what);
    },
  };
}
function delegated(kind, c, owner, env) {
  if (kind === "AWS" && c?.mode === "role") {
    ensure(
      Object.keys(c).every((k) => ["mode", "region", "roleArn"].includes(k)) &&
        typeof c.roleArn === "string" &&
        typeof c.region === "string",
      "Provide only the role ARN and region.",
    );
    return aws(c, roleCredentials(c, owner, env));
  }
  if (kind === "Kubernetes" && c?.mode === "serviceAccount")
    return serviceAccount(c, env);
  ensure(false, "Unknown authentication method.");
}
module.exports = { delegated, roleCredentials, serviceAccount };
