const { diagnose } = require("../diagnostics/analyze");
function samples() {
  return [
    {
      kind: "Docker",
      name: "Edge services",
      rows: [
        "checkout-api",
        "postgres",
        "redis",
        "worker",
        "gateway",
        "scheduler",
      ].map((name, i) => ({
        name,
        id: name,
        type: "Container",
        image: [
          "checkout:4",
          "postgres:16",
          "redis:7",
          "worker:2",
          "nginx:alpine",
          "scheduler:1",
        ][i],
        state: i ? "running" : "restarting",
        detail: i ? "Up 6 hours" : "Exit 1 · 6 restarts",
        issue: i === 0,
      })),
    },
    {
      kind: "Kubernetes",
      name: "Production",
      rows: [
        "web-86bcc",
        "orders-9k2",
        "payments-92f",
        "worker-b68",
        "cache-j4s",
        "metrics-97c",
        "web",
        "orders",
        "payments",
      ].map((name, i) => ({
        name,
        id: name,
        type: i < 6 ? "Pod" : "Deployment",
        state: i === 3 ? "CrashLoopBackOff" : i < 6 ? "Running" : "Ready",
        detail: i === 3 ? "8 restarts" : i < 6 ? "0 restarts" : "2/2 ready",
        issue: i === 3,
        ...(i >= 6 ? { desired: 2, ready: 2 } : {}),
      })),
    },
    {
      kind: "AWS",
      name: "Mumbai",
      rows: ["api-01", "api-02", "events", "reporting"].map((name) => ({
        name,
        id: name,
        type: "EC2",
        state: "running",
        detail: "t3.medium",
        issue: false,
      })),
    },
  ];
}
function simulated(c, save) {
  return {
    inventory: async () => c.rows,
    extra: async (what) =>
      ({
        images: ["postgres:16", "redis:7", "checkout:4"],
        nodes: ["node-01", "node-02"],
        services: ["web", "payments"],
        buckets: ["sample-invoices", "sample-reports"],
      })[what],
    async inspect(r) {
      const evidence = !r.issue
        ? "No recent errors in this simulation."
        : r.type === "Pod"
          ? "CrashLoopBackOff\nLast termination: OOMKilled\nExit code 137"
          : "DB connection failed: ECONNREFUSED postgres:5432\nRetry limit reached. Process exited.";
      return {
        steps: [
          "Checked resource state",
          "Reviewed recent events",
          "Read sample logs",
        ],
        signal: r.detail,
        ...diagnose(evidence),
      };
    },
    async change(r, n) {
      const item = c.rows.find((x) => x.id === r.id);
      if (n)
        Object.assign(item, {
          ready: n,
          desired: n,
          detail: n + "/" + n + " ready",
        });
      else
        Object.assign(item, {
          state: "running",
          issue: false,
          detail: "Restarted in demo",
        });
      await save(c);
    },
  };
}
module.exports = { samples, simulated };
function sampleSeries(row, minutes) {
  const seed = row.name.length;
  const end = Math.floor(Date.now() / 60000) * 60000;
  const count = Math.min(120, minutes);
  return Array.from({ length: count + 1 }, (_, i) => {
    const n = i / count;
    const wave =
      Math.sin(n * 20 + seed) +
      0.6 * Math.sin(n * 42 + 2) +
      Math.sin(n * 94) * 0.33;
    const peak = Math.exp(-Math.pow((n - 0.74) * 11, 2));
    return {
      at: end - (1 - n) * minutes * 60000,
      cpu: Math.max(1, 26 + seed + wave * 11 + peak * 43),
      memory:
        row.type === "EC2"
          ? null
          : 230 + seed * 8 + 85 * n + wave * 20 + peak * 76,
      network:
        row.type === "Pod"
          ? null
          : Math.max(0, 122 + Math.sin(n * 63) * 30 + wave * 34 + peak * 91),
      disk:
        row.type === "Pod"
          ? null
          : 50 + Math.cos(n * 86) * 12 + Math.sin(n * 25) * 21 + peak * 42,
    };
  });
}
function sampleGroup(tab) {
  const groups = {
    Images: ["postgres:16", "redis:7", "relay/checkout:v4"],
    Volumes: ["pg-data", "cache-data"],
    Networks: ["bridge", "edge-private"],
    Nodes: ["node-01", "node-02"],
    Services: ["web", "orders", "payments"],
    Namespaces: ["default", "production"],
    Events: ["worker-b68 · BackOff", "web-86bcc · Started"],
  };
  return (groups[tab] || []).map((name) => ({
    name,
    detail: "Simulated " + tab.toLowerCase(),
    state: "Demo",
  }));
}
module.exports.sampleSeries = sampleSeries;
module.exports.sampleGroup = sampleGroup;
