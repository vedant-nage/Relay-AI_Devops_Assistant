const { step } = require("../monitoring/trace");
const { cloud } = require("../monitoring/metrics");
const { EC2Client, DescribeInstancesCommand } = require("@aws-sdk/client-ec2");
const { S3Client, ListBucketsCommand } = require("@aws-sdk/client-s3");
const { STSClient, GetCallerIdentityCommand } = require("@aws-sdk/client-sts");
// Bound multi-page operations as a whole, not only individual AWS requests.
async function inventoryPages(readPage, signal) {
  const rows = [];
  const seen = new Set();
  let next;
  do {
    signal.throwIfAborted();
    if (seen.size >= 20 || seen.has(next)) throw Error("Inventory page limit");
    seen.add(next);
    const result = await readPage(next);
    signal.throwIfAborted();
    for (const rs of result.Reservations || [])
      for (const i of rs.Instances || [])
        rows.push({
          id: i.InstanceId,
          name: i.InstanceId,
          type: "EC2",
          state: i.State.Name,
          detail: i.InstanceType,
          issue: false,
        });
    next = result.NextToken;
  } while (next);
  return rows;
}
function aws(c, temporary) {
  if (typeof temporary !== "function")
    throw Error("AWS role credentials required");
  const config = {
    region: c.region,
    credentials: temporary,
    maxAttempts: 2,
    ignoreConfiguredEndpointUrls: true,
  };
  const send = (Client, cmd, deadline) =>
    step("AWS " + cmd.constructor.name, () =>
      new Client(config).send(cmd, {
        abortSignal: deadline
          ? AbortSignal.any([deadline, AbortSignal.timeout(15000)])
          : AbortSignal.timeout(15000),
      }),
    );
  return {
    metric: (r, minutes) => cloud(config, r, minutes),
    async inventory() {
      const deadline = AbortSignal.timeout(30000);
      const identity = await send(
        STSClient,
        new GetCallerIdentityCommand({}),
        deadline,
      );
      if (identity.Account !== c.roleArn.split(":")[4])
        throw Error("AWS account mismatch");
      return inventoryPages(
        (NextToken) =>
          send(
            EC2Client,
            new DescribeInstancesCommand({ NextToken }),
            deadline,
          ),
        deadline,
      );
    },
    async extra() {
      return (await send(S3Client, new ListBucketsCommand({}))).Buckets.map(
        (x) => x.Name,
      );
    },
    async inspect(r) {
      return {
        steps: ["Checked EC2 state"],
        signal: r.state + " · " + r.detail,
        findings: [],
        evidence: "",
      };
    },
  };
}
module.exports = { aws, inventoryPages };
