const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  roleCredentials,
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
      return {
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
