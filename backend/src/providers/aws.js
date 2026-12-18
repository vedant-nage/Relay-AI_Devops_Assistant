const { step } = require("../monitoring/trace");
const { cloud } = require("../monitoring/metrics");
const { EC2Client, DescribeInstancesCommand } = require("@aws-sdk/client-ec2");
const { S3Client, ListBucketsCommand } = require("@aws-sdk/client-s3");
const { STSClient, GetCallerIdentityCommand } = require("@aws-sdk/client-sts");
function aws(c, temporary) {
  const config = {
    region: c.region,
    credentials: temporary || {
      accessKeyId: c.accessKeyId,
      secretAccessKey: c.secretAccessKey,
      sessionToken: c.sessionToken || undefined,
    },
    maxAttempts: 2,
    ignoreConfiguredEndpointUrls: true,
  };
  const send = (Client, cmd) =>
    step("AWS " + cmd.constructor.name, () =>
      new Client(config).send(cmd, { abortSignal: AbortSignal.timeout(15000) }),
    );
  return {
    metric: (r, minutes) => cloud(config, r, minutes),
    async inventory() {
      await send(STSClient, new GetCallerIdentityCommand({}));
      const rows = [];
      let NextToken;
      do {
        const result = await send(
          EC2Client,
          new DescribeInstancesCommand({ NextToken }),
        );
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
        NextToken = result.NextToken;
      } while (NextToken);
      return rows;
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
module.exports = { aws };
