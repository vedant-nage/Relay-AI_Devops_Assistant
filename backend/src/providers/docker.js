const { dockerHealth } = require("../monitoring/health");
const { decodeLogs, analyzeContainer } = require("./docker-logs");
const { dockerPoint } = require("../monitoring/metrics");
const { call } = require("./http-transport");
const { ensure } = require("../utils/ensure");
const enc = encodeURIComponent;
function docker(c) {
  async function logs(path, info) {
    const data = await call(
      c,
      path + "/logs?stdout=1&stderr=1&tail=60&timestamps=1",
      "GET",
      null,
      "buffer",
    );
    return decodeLogs(data, info.Config?.Tty);
  }
  return {
    async logAnalysis(r) {
      const path = "/containers/" + enc(r.id);
      const info = await call(c, path + "/json");
      return analyzeContainer(info, await logs(path, info));
    },
    metric: async (r) =>
      dockerPoint(
        await call(c, "/containers/" + enc(r.id) + "/stats?stream=false"),
      ),
    async group(tab) {
      if (tab === "Images")
        return (await call(c, "/images/json")).map((x) => ({
          name: x.RepoTags?.[0] || x.Id.slice(0, 18),
          detail: Math.round(x.Size / 1048576) + " MiB",
          state: "Image",
        }));
      if (tab === "Networks")
        return (await call(c, "/networks")).map((x) => ({
          name: x.Name,
          detail: x.Driver,
          state: x.Scope,
        }));
      if (tab === "Volumes")
        return ((await call(c, "/volumes")).Volumes || []).map((x) => ({
          name: x.Name,
          detail: x.Driver,
          state: x.Scope,
        }));
      ensure(false, "Unknown Docker view.");
    },
    async inventory() {
      const containers = await call(c, "/containers/json?all=true");
      return containers.map((x) => ({
        id: x.Id,
        name: x.Names?.[0]?.replace(/^\//, "") || x.Id.slice(0, 12),
        type: "Container",
        image: x.Image,
        ports: x.Ports?.map(
          (p) =>
            [p.PublicPort, p.PrivatePort].filter(Boolean).join("→") +
            "/" +
            p.Type,
        ).join(", "),
        created: x.Created ? x.Created * 1000 : null,
        state: x.State,
        health: dockerHealth(x.State, x.Status),
        detail: x.Status,
        issue:
          /unhealthy|restarting|dead/i.test(x.Status) ||
          ["dead", "restarting"].includes(x.State) ||
          /Exited \([1-9]/.test(x.Status),
      }));
    },
    async extra() {
      return (await call(c, "/images/json")).map(
        (x) => x.RepoTags?.[0] || x.Id.slice(0, 20),
      );
    },
    async inspect(r) {
      const path = "/containers/" + enc(r.id);
      const x = await call(c, path + "/json");
      const stats = await call(
        c,
        path + "/stats?stream=false&one-shot=true",
      ).catch(() => null);
      const usage = stats?.memory_stats?.usage;
      const limit = stats?.memory_stats?.limit;
      const memory =
        Number.isFinite(usage) && limit > 0
          ? Math.round(usage / 1048576) +
            " MiB of " +
            Math.round(limit / 1048576) +
            " MiB"
          : null;
      const current = stats?.cpu_stats,
        previous = stats?.precpu_stats;
      const cpuDelta =
        current?.cpu_usage?.total_usage - previous?.cpu_usage?.total_usage;
      const systemDelta =
        current?.system_cpu_usage - previous?.system_cpu_usage;
      const cpu =
        cpuDelta >= 0 && systemDelta > 0 && current.online_cpus
          ? (((100 * cpuDelta) / systemDelta) * current.online_cpus).toFixed(
              1,
            ) + "%"
          : null;
      const readings = [
        memory ? "Memory: " + memory : null,
        cpu ? "CPU: " + cpu : null,
      ]
        .filter(Boolean)
        .join(" · ");
      const log = await logs(path, x).catch(() => null);
      return {
        steps: [
          "Inspected container state",
          readings || "Usage snapshot unavailable",
          log === null ? "Logs unavailable" : "Read up to 60 log lines",
        ],
        signal:
          "Exit " + x.State.ExitCode + " · " + x.RestartCount + " restarts",
        ...analyzeContainer(x, log, stats),
      };
    },
    change: (r) =>
      call(c, "/containers/" + enc(r.id) + "/restart?t=10", "POST"),
  };
}
module.exports = { docker };
