const {
  CloudWatchClient,
  GetMetricDataCommand,
} = require("@aws-sdk/client-cloudwatch");
const MiB = 1024 ** 2;
function dockerPoint(s) {
  const a = s.cpu_stats,
    b = s.precpu_stats;
  const cpu = a?.cpu_usage?.total_usage - b?.cpu_usage?.total_usage;
  const system = a?.system_cpu_usage - b?.system_cpu_usage;
  const n = a?.online_cpus || a?.cpu_usage?.percpu_usage?.length;
  const net = Object.values(s.networks || {});
  const disk = s.blkio_stats?.io_service_bytes_recursive;
  return {
    at: Date.now(),
    cpu: cpu >= 0 && system > 0 && n ? (cpu / system) * n * 100 : null,
    memory: Number.isFinite(s.memory_stats?.usage)
      ? s.memory_stats.usage / MiB
      : null,
    bytes: net.length
      ? net.reduce((a, x) => a + x.rx_bytes + x.tx_bytes, 0)
      : null,
    io: disk?.length
      ? disk
          .filter((x) => /^read$|^write$/i.test(x.op))
          .reduce((a, x) => a + x.value, 0)
      : null,
  };
}
function kubePoint(s) {
  const total = (key, units) => {
    let sum = 0;
    for (const c of s.containers || []) {
      const match = String(c.usage?.[key]).match(/^([0-9.]+)([a-zA-Z]*)$/);
      if (!match || !Object.hasOwn(units, match[2])) return null;
      sum += Number(match[1]) * units[match[2]];
    }
    return s.containers?.length ? sum : null;
  };
  return {
    at: Date.now(),
    cpu: total("cpu", { "": 100, m: 0.1, u: 0.0001, n: 0.0000001 }),
    memory: total("memory", {
      "": 1 / MiB,
      Ki: 1 / 1024,
      Mi: 1,
      Gi: 1024,
      k: 1e3 / MiB,
      M: 1e6 / MiB,
      G: 1e9 / MiB,
    }),
  };
}
function rates(points) {
  return points.map((p, i) => {
    const prev = points[i - 1];
    function rate(k) {
      const dt = p.at - prev?.at;
      return prev &&
        dt > 0 &&
        dt < 150000 &&
        Number.isFinite(p[k]) &&
        Number.isFinite(prev[k]) &&
        p[k] >= prev[k]
        ? ((p[k] - prev[k]) * 1000) / 1024 / dt
        : null;
    }
    return {
      at: p.at,
      cpu: p.cpu,
      memory: p.memory,
      network: rate("bytes"),
      disk: rate("io"),
    };
  });
}
async function cloud(config, r, minutes) {
  const period = minutes >= 10080 ? 3600 : minutes >= 1440 ? 900 : 300;
  const queries = [
    "CPUUtilization",
    "NetworkIn",
    "NetworkOut",
    "DiskReadBytes",
    "DiskWriteBytes",
  ].map((MetricName, i) => ({
    Id: "m" + i,
    MetricStat: {
      Metric: {
        Namespace: "AWS/EC2",
        MetricName,
        Dimensions: [{ Name: "InstanceId", Value: r.id }],
      },
      Period: period,
      Stat: i ? "Sum" : "Average",
    },
  }));
  const data = await new CloudWatchClient(config).send(
    new GetMetricDataCommand({
      MetricDataQueries: queries,
      StartTime: new Date(Date.now() - minutes * 60000),
      EndTime: new Date(),
    }),
    { abortSignal: AbortSignal.timeout(15000) },
  );
  const series = {};
  for (const metric of data.MetricDataResults || [])
    metric.Timestamps?.forEach((stamp, i) => {
      const t = stamp.getTime();
      (series[t] ??= { at: t })[metric.Id] = metric.Values[i];
    });
  const combine = (a, b) =>
    a != null && b != null ? (a + b) / period / 1024 : null;
  return Object.values(series)
    .sort((a, b) => a.at - b.at)
    .map((v) => ({
      at: v.at,
      cpu: v.m0,
      network: combine(v.m1, v.m2),
      disk: combine(v.m3, v.m4),
    }));
}
module.exports = { rates, dockerPoint, kubePoint, cloud };
