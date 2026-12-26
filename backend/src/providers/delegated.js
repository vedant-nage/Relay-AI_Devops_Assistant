const { STSClient, AssumeRoleCommand } = require("@aws-sdk/client-sts");
const { ensure } = require("../utils/ensure");
const { validate } = require("../config/provider-validation");
const { aws } = require("./aws");
const { kubernetes } = require("./kubernetes");

// Restrict effective session permissions even when the customer role itself is
// overprivileged. Keep this list in sync with the AWS reader and its IAM docs.
const regionalReads = ["ec2:DescribeInstances", "cloudwatch:GetMetricData"];
const globalReads = ["s3:ListAllMyBuckets", "sts:GetCallerIdentity"];
function monitoringPolicy(region) {
  return {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Action: regionalReads,
        Resource: "*",
        Condition: { StringEquals: { "aws:RequestedRegion": region } },
      },
      { Effect: "Allow", Action: globalReads, Resource: "*" },
      {
        Effect: "Deny",
        NotAction: [...regionalReads, ...globalReads],
        Resource: "*",
      },
      {
        Effect: "Deny",
        Action: regionalReads,
        Resource: "*",
        Condition: { StringNotEquals: { "aws:RequestedRegion": region } },
      },
    ],
  };
}
function roleCredentials(c, owner, env, client) {
  const match =
    /^arn:aws:iam::(\d{12}):role\/([A-Za-z0-9+=,.@_/-]{1,512})$/.exec(
      c.roleArn,
    );
  ensure(
    match &&
      /^[a-z]{2}-[a-z]+-\d$/.test(c.region) &&
      /^[A-Za-z0-9-]{2,58}$/.test(owner) &&
      !match[2].split("/").some((p) => !p || p === "." || p === "..") &&
      match[2].split("/").at(-1).length <= 64,
    "Invalid role or region.",
  );
  function checkAllowed() {
    let allowed;
    try {
      allowed = JSON.parse(env.RELAY_AWS_ROLES || "{}");
    } catch {}
    ensure(
      allowed &&
        typeof allowed === "object" &&
        !Array.isArray(allowed) &&
        Object.hasOwn(allowed, owner) &&
        Array.isArray(allowed[owner]) &&
        allowed[owner].includes(c.roleArn) &&
        !Object.entries(allowed).some(
          ([id, roles]) =>
            id !== owner && Array.isArray(roles) && roles.includes(c.roleArn),
        ),
      "Ask the administrator to allow a dedicated role for your Relay account.",
      403,
    );
  }
  checkAllowed();
  const sessionName = "relay-" + owner;
  const expectedArn =
    "arn:aws:sts::" +
    match[1] +
    ":assumed-role/" +
    match[2].split("/").at(-1) +
    "/" +
    sessionName;
  const policy = JSON.stringify(monitoringPolicy(c.region));
  async function assume(externalId) {
    checkAllowed();
    const sts =
      client ||
      new STSClient({
        region: c.region,
        ignoreConfiguredEndpointUrls: true,
        maxAttempts: 2,
      });
    try {
      return await sts.send(
        new AssumeRoleCommand({
          RoleArn: c.roleArn,
          ...(externalId === undefined ? {} : { ExternalId: externalId }),
          RoleSessionName: sessionName,
          DurationSeconds: 900,
          Policy: policy,
        }),
        { abortSignal: AbortSignal.timeout(12000) },
      );
    } finally {
      if (!client) sts.destroy();
    }
  }
  // Only run negative trust probes when onboarding/replacing a connection.
  // Never accept a role if either probe succeeds or its denial is ambiguous.
  async function verifyTrust() {
    for (const id of [
      undefined,
      "relay-invalid-" + require("node:crypto").randomUUID(),
    ]) {
      try {
        await assume(id);
      } catch (error) {
        if (["AccessDenied", "AccessDeniedException"].includes(error.name))
          continue;
        ensure(false, "Could not verify AWS role trust restrictions.", 502);
      }
      ensure(
        false,
        "AWS role must reject missing or incorrect external IDs.",
        403,
      );
    }
  }
  let session, pending;
  async function get() {
    checkAllowed();
    if (session && session.expiration.getTime() > Date.now() + 60000)
      return session;
    if (!pending)
      pending = (async () => {
        const { Credentials: v, AssumedRoleUser: identity } =
          await assume(owner);
        const now = Date.now();
        ensure(
          v?.AccessKeyId &&
            v.SecretAccessKey &&
            v.SessionToken &&
            v.Expiration instanceof Date &&
            v.Expiration.getTime() > now + 60000 &&
            v.Expiration.getTime() <= now + 960000 &&
            identity?.Arn === expectedArn,
          "Role session unavailable or identity mismatch.",
          502,
        );
        checkAllowed();
        session = {
          accessKeyId: v.AccessKeyId,
          secretAccessKey: v.SecretAccessKey,
          sessionToken: v.SessionToken,
          expiration: v.Expiration,
        };
        return session;
      })().finally(() => {
        pending = undefined;
      });
    return pending;
  }
  get.verifyTrust = verifyTrust;
  return get;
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
  const reader = kubernetes({
    ...settings,
    network: require("../security/provider-network").providerNetwork(env),
  });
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
function delegated(kind, c, owner, env, hostingFetch) {
  if (require("./hosting").KINDS.includes(kind))
    return require("./hosting").hosting(kind, c, hostingFetch);
  if (kind === "AWS" && c?.mode === "role") {
    ensure(
      Object.keys(c).every((k) => ["mode", "region", "roleArn"].includes(k)) &&
        typeof c.roleArn === "string" &&
        typeof c.region === "string",
      "Provide only the role ARN and region.",
    );
    const credentials = roleCredentials(c, owner, env);
    return { ...aws(c, credentials), verifyTrust: credentials.verifyTrust };
  }
  if (kind === "Kubernetes" && c?.mode === "serviceAccount")
    return serviceAccount(c, env);
  ensure(false, "Unknown authentication method.");
}
module.exports = {
  delegated,
  roleCredentials,
  monitoringPolicy,
  serviceAccount,
};
