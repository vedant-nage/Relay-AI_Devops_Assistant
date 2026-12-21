const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  roleCredentials,
  monitoringPolicy,
  delegated,
  serviceAccount,
} = require("../../src/providers/delegated");
const { collect } = require("../../connector/docker");
test("STS uses an allowlisted role, owner external ID and short lived session", async () => {
  const roleArn = "arn:aws:iam::123456789012:role/RelayReader",
    c = { roleArn, region: "ap-south-1" };
  const env = { RELAY_AWS_ROLES: JSON.stringify({ owner: [roleArn] }) };
  assert.throws(() => roleCredentials(c, "other", env), /allow/);
  let calls = 0;
  const get = roleCredentials(c, "owner", env, {
    send: async (cmd) => {
      calls++;
      assert.equal(cmd.input.ExternalId, "owner");
      assert.equal(cmd.input.DurationSeconds, 900);
      assert.equal(cmd.input.RoleArn, roleArn);
      assert.deepEqual(
        JSON.parse(cmd.input.Policy),
        monitoringPolicy(c.region),
      );
      return {
        AssumedRoleUser: {
          Arn: "arn:aws:sts::123456789012:assumed-role/RelayReader/relay-owner",
        },
        Credentials: {
          AccessKeyId: "fixture",
          SecretAccessKey: "synthetic",
          SessionToken: "temporary",
          Expiration: new Date(Date.now() + 900000),
        },
      };
    },
  });
  assert.equal((await get()).sessionToken, "temporary");
  await get();
  assert.equal(calls, 1);
});
test("service account accepts only matching namespace and short lifetime", async () => {
  const now = Math.floor(Date.now() / 1000),
    endpoint = "https://cluster.example.org";
  const create = (ns, life) =>
    serviceAccount(
      {
        namespace: "team",
        endpoint,
        token:
          "hdr." +
          Buffer.from(
            JSON.stringify({
              sub: "system:serviceaccount:" + ns + ":relay-reader",
              iat: now,
              exp: now + life,
            }),
          ).toString("base64url") +
          ".sig",
      },
      { KUBE_ORIGINS: endpoint },
    );
  const reader = create("team", 900);
  assert.equal(typeof reader.inventory, "function");
  assert.equal(reader.change, undefined);
  await assert.rejects(reader.group("Nodes"), /restricted/);
  await assert.rejects(reader.group("Namespaces"), /restricted/);
  await assert.rejects(reader.extra("nodes"), /restricted/);
  for (const [ns, lifetime] of [
    ["other", 900],
    ["team", -5],
    ["team", 9000],
  ])
    assert.throws(() => create(ns, lifetime));
});
test("connector only releases derived signals and selected container fields", async () => {
  const rows = await collect(
    async (op) =>
      ({
        ps: JSON.stringify({
          ID: "a".repeat(64),
          Names: "worker",
          State: "running",
          Command: "private-text",
        }),
        logs: "private-text ECONNREFUSED",
        stats: JSON.stringify({
          ID: "a".repeat(64),
          CPUPerc: "2%",
          MemUsage: "10MiB / 1GiB",
        }),
      })[op],
  );
  assert.doesNotMatch(JSON.stringify(rows), /private-text/);
  assert.match(rows[0].signals, /ECONNREFUSED/);
  assert.equal(rows[0].point.memory, 10);
});

test("AWS role sessions enforce a narrow read-only regional policy and no direct key path", () => {
  const { connect } = require("../../src/providers");
  assert.throws(
    () =>
      connect(
        "AWS",
        {
          region: "ap-south-1",
          accessKeyId: "fixture",
          secretAccessKey: "fixture",
        },
        {},
      ),
    /approved IAM role/,
  );
  const policy = monitoringPolicy("ap-south-1");
  assert.deepEqual(policy.Statement[0].Action, [
    "ec2:DescribeInstances",
    "cloudwatch:GetMetricData",
  ]);
  assert.deepEqual(policy.Statement[1].Action, [
    "s3:ListAllMyBuckets",
    "sts:GetCallerIdentity",
  ]);
  assert.equal(policy.Statement[2].Effect, "Deny");
  assert.deepEqual(policy.Statement[2].NotAction, [
    ...policy.Statement[0].Action,
    ...policy.Statement[1].Action,
  ]);
  assert.equal(
    policy.Statement[3].Condition.StringNotEquals["aws:RequestedRegion"],
    "ap-south-1",
  );
  const roleArn = "arn:aws:iam::123456789012:role/RelayReader";
  const c = { mode: "role", roleArn, region: "ap-south-1" };
  const env = { RELAY_AWS_ROLES: JSON.stringify({ owner: [roleArn] }) };
  assert.equal(delegated("AWS", c, "owner", env).change, undefined);
  assert.throws(
    () => delegated("AWS", { ...c, externalId: "other" }, "owner", env),
    /only the role/,
  );
  assert.throws(
    () =>
      roleCredentials(c, "owner", {
        RELAY_AWS_ROLES: JSON.stringify({ owner: [roleArn], other: [roleArn] }),
      }),
    /dedicated role/,
  );
});

test("AWS verifies both absent and incorrect external ID and fails closed on ambiguity", async () => {
  const roleArn = "arn:aws:iam::123456789012:role/RelayReader",
    c = { roleArn, region: "ap-south-1" };
  const env = { RELAY_AWS_ROLES: JSON.stringify({ owner: [roleArn] }) };
  const seen = [];
  const deny = Object.assign(Error("denied"), { name: "AccessDenied" });
  const valid = roleCredentials(c, "owner", env, {
    send: async (cmd) => {
      seen.push(cmd.input.ExternalId);
      throw deny;
    },
  });
  await valid.verifyTrust();
  assert.equal(seen[0], undefined);
  assert.match(seen[1], /^relay-invalid-/);
  for (const accept of [undefined, "wrong"]) {
    const insecure = roleCredentials(c, "owner", env, {
      send: async (cmd) => {
        if (
          accept === undefined
            ? cmd.input.ExternalId === undefined
            : cmd.input.ExternalId !== undefined
        )
          return {};
        throw deny;
      },
    });
    await assert.rejects(insecure.verifyTrust(), /must reject/);
  }
  const unavailable = roleCredentials(c, "owner", env, {
    send: async () => {
      throw Error("network failed");
    },
  });
  await assert.rejects(unavailable.verifyTrust(), /Could not verify/);
});

test("AWS rejects incorrect session identity or lifetime and rechecks allowlist on cached sessions", async () => {
  const roleArn = "arn:aws:iam::123456789012:role/RelayReader",
    c = { roleArn, region: "ap-south-1" };
  const env = { RELAY_AWS_ROLES: JSON.stringify({ owner: [roleArn] }) };
  const fixture = (
    arn = "arn:aws:sts::123456789012:assumed-role/RelayReader/relay-owner",
    expiration = new Date(Date.now() + 900000),
  ) => ({
    AssumedRoleUser: { Arn: arn },
    Credentials: {
      AccessKeyId: "fixture",
      SecretAccessKey: "fixture",
      SessionToken: "fixture",
      Expiration: expiration,
    },
  });
  for (const response of [
    fixture("arn:aws:sts::999999999999:assumed-role/RelayReader/relay-owner"),
    fixture(undefined, new Date(Date.now() + 3600000)),
    fixture(undefined, new Date(Date.now() - 1000)),
  ]) {
    await assert.rejects(
      roleCredentials(c, "owner", env, { send: async () => response })(),
      /identity mismatch/,
    );
  }
  let calls = 0;
  const get = roleCredentials(c, "owner", env, {
    send: async () => {
      calls++;
      return fixture();
    },
  });
  await Promise.all([get(), get(), get()]);
  assert.equal(calls, 1);
  env.RELAY_AWS_ROLES = "{}";
  await assert.rejects(get(), /dedicated role/);
});

test("existing AWS connections must be reverified before any provider access", async () => {
  const { registerWorkspace } = require("../../src/middleware/workspace");
  let middleware;
  const app = {
    use(_path, fn) {
      middleware = fn;
    },
  };
  const user = { id: "owner", demo: false };
  let link = { _id: "old", owner: user.id, kind: "AWS", secret: "ciphertext" };
  let credential = {
    mode: "role",
    region: "ap-south-1",
    roleArn: "arn:aws:iam::123456789012:role/RelayReader",
  };
  const req = {
    user,
    workspaceUser: user,
    workspaceRole: "owner",
    space: { get: async () => link },
    assertSession: async () => {},
  };
  registerWorkspace(app, {
    connector: {},
    db: { open: () => credential },
    env: { AI_PROVIDER: "off" },
    adapter: () => assert.fail("provider must not be invoked"),
    models: new Map(),
  });
  middleware(req, { json() {} }, () => {});
  await assert.rejects(req.link("old"), /Replace this AWS connection/);
  link = { ...link, awsTrustVerified: true };
  credential = {
    region: "ap-south-1",
    accessKeyId: "fixture",
    secretAccessKey: "fixture",
  };
  await assert.rejects(req.link("old"), /Replace this AWS connection/);
});
