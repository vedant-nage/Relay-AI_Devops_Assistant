import Dropdown from "./Dropdown";
import LogAnalysis from "./LogAnalysis";
import React, { useEffect, useState } from "react";
import {
  Cpu,
  MemoryStick,
  Network,
  HardDrive,
  ArrowRight,
  AlertTriangle,
  RefreshCw,
  Search,
  ChevronRight,
  X,
  ArrowUpRight,
} from "lucide-react";
const tabs = {
  Docker: ["Containers", "Images", "Volumes", "Networks"],
  Kubernetes: [
    "Pods",
    "Deployments",
    "Nodes",
    "Services",
    "Namespaces",
    "Events",
  ],
};
const localTime = (t) =>
  new Date(t).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
const ranges = [
  [15, "15 min"],
  [60, "1 hour"],
  [1440, "24 hours"],
  [10080, "7 days"],
];
const series = [
  ["cpu", "CPU usage", "%", Cpu, "#737373"],
  ["memory", "Memory", "MiB", MemoryStick, "#8a8a8a"],
  ["network", "Network traffic", "KiB/s", Network, "#929292"],
  ["disk", "Disk I/O", "KiB/s", HardDrive, "#666666"],
];
function Chart({ points, metric, minutes, source }) {
  const [key, title, unit, Icon, color] = metric;
  const [cursor, set] = useState(null);
  const nums = points.filter((p) => Number.isFinite(p[key]));
  const high = Math.max(1, ...nums.map((p) => p[key]));
  const top = key === "cpu" && high <= 100 ? 100 : Math.ceil(high * 1.15);
  const current = points[points.length - 1];
  const right = Date.now(),
    left = right - minutes * 60000;
  const label = (t) =>
    minutes >= 1440
      ? new Date(t).toLocaleString("en-GB", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : localTime(t);
  const x = (p) =>
    Math.max(0, Math.min(400, ((p.at - left) * 400) / (right - left)));
  const y = (p) => 100 - (97 * p[key]) / top;
  const gap =
    source === "Simulated telemetry"
      ? Infinity
      : source === "CloudWatch"
        ? (minutes === 10080 ? 5400 : minutes === 1440 ? 1350 : 450) * 1000
        : 150000;
  const groups = [];
  nums.forEach((p, i) => {
    if (!i || p.at - nums[i - 1].at > gap) groups.push([]);
    groups.at(-1).push(p);
  });
  const focus =
    cursor == null
      ? current
      : nums.reduce(
          (a, p) =>
            !a || Math.abs(x(p) - cursor) < Math.abs(x(a) - cursor) ? p : a,
          null,
        );
  return (
    <section className="chart">
      <div className="row">
        <Icon size={16} color={color} />
        <b>{title}</b>
        <span className="last">
          {focus && Number.isFinite(focus[key])
            ? focus[key].toFixed(1) + " " + unit
            : "—"}
        </span>
      </div>
      {!nums.length ? (
        <div className="noData">
          {key === "network" || key === "disk"
            ? "No rate samples available"
            : "No samples available"}
        </div>
      ) : (
        <>
          <div className="axis">
            <span>
              {top} {unit}
            </span>
            <span>
              {cursor !== null
                ? label(focus.at)
                : "Peak " + high.toFixed(1) + " " + unit}
            </span>
          </div>
          <svg
            viewBox="0 0 400 104"
            preserveAspectRatio="none"
            className="plot"
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              set((400 * (e.clientX - r.left)) / r.width);
            }}
            onPointerLeave={() => set(null)}
            aria-label={title + " history"}
          >
            <defs>
              <linearGradient id={key} x1="0" y1="0" x2="0" y2="1">
                <stop stopColor={color} stopOpacity=".18" />
                <stop offset="1" stopColor={color} stopOpacity=".015" />
              </linearGradient>
            </defs>
            {[3, 35, 67, 100].map((n) => (
              <path
                key={n}
                d={"M0 " + n + "h400"}
                stroke="#dfe7e4"
                strokeDasharray="3 4"
              />
            ))}
            {groups.map((g, i) => {
              const line = g.map((p) => x(p) + "," + y(p)).join(" ");
              return g.length === 1 ? (
                <circle key={i} cx={x(g[0])} cy={y(g[0])} r="3" fill={color} />
              ) : (
                <g key={i}>
                  <polygon
                    points={
                      x(g[0]) + ",100 " + line + " " + x(g.at(-1)) + ",100"
                    }
                    fill={"url(#" + key + ")"}
                  />
                  <polyline
                    points={line}
                    fill="none"
                    stroke={color}
                    strokeWidth="2"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
            {focus && Number.isFinite(focus[key]) && (
              <g>
                <path
                  d={"M" + x(focus) + " 0v100"}
                  stroke={color}
                  strokeDasharray="3 3"
                />
                <circle cx={x(focus)} cy={y(focus)} r="3" fill={color} />
              </g>
            )}
          </svg>
          <div className="axis">
            <span>{label(left)}</span>
            <span>Now</span>
          </div>
        </>
      )}
    </section>
  );
}
function Source({ links, l, change }) {
  return (
    <Dropdown
      aria-label="Environment"
      value={l._id}
      onChange={(e) => change(e.target.value)}
    >
      {links.map((x) => (
        <option key={x._id} value={x._id}>
          {x.name} · {x.kind}
        </option>
      ))}
    </Dropdown>
  );
}
export function Monitoring({ links, snap, api, ask, initial }) {
  const [id, choose] = useState(initial?.link),
    [rid, pick] = useState(initial?.id),
    [minutes, range] = useState(60),
    [result, save] = useState(null),
    [tick, reload] = useState(0);
  const l =
    links.find((x) => x._id === id) ||
    links.find((x) => x.kind === "Docker") ||
    links[0];
  const all = snap[l._id]?.rows || [];
  const rows = all.filter(
    (r) =>
      !["Deployment", "Hosted service"].includes(r.type) &&
      !(l.kind === "Kubernetes" && l.paired),
  );
  const r = rows.find((x) => x.id === rid) || rows[0];
  const alerts = all.filter((x) => x.issue);
  const latest = result?.points?.at(-1);
  if (latest && latest.cpu >= 90 && Date.now() - latest.at < 600000 && r)
    alerts.push({
      ...r,
      id: r.id + "-cpu",
      state: "CPU threshold",
      detail:
        latest.cpu.toFixed(1) +
        "% · " +
        (r.type === "EC2" ? "above 90%" : "at least 0.9 cores"),
    });
  useEffect(() => {
    let active = true;
    save(null);
    if (!r) return;
    async function run() {
      try {
        const v = await api(
          "metrics/" +
            l._id +
            "?resource=" +
            encodeURIComponent(r.id) +
            "&minutes=" +
            minutes,
        );
        if (active) save(v);
      } catch (e) {
        if (active) save({ points: [], warning: e.message });
      }
    }
    run();
    const timer = setInterval(() => {
      if (!document.hidden) run();
    }, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [l._id, r?.id, minutes, tick]);
  return (
    <>
      <div className="toolsRow">
        <Source links={links} l={l} change={choose} />
        <Dropdown
          aria-label="Resource"
          onChange={(e) => pick(e.target.value)}
          value={r?.id || ""}
        >
          {rows.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Dropdown>
        <div className="range">
          {ranges.map(([n, title]) => (
            <button
              className={n === minutes ? "current" : ""}
              key={n}
              onClick={() => range(n)}
            >
              {title}
            </button>
          ))}
        </div>
        <button title="Refresh metrics" onClick={() => reload(tick + 1)}>
          <RefreshCw />
        </button>
      </div>
      {!r ? (
        <p>
          {snap[l._id]?.error ||
            (["Render", "Railway", "Vercel"].includes(l.kind) ||
            (l.kind === "Kubernetes" && l.paired)
              ? "Runtime metrics are not available for this connection. See Deployments for provider status or add a public website for availability."
              : "No measurable resources on this connection.")}
        </p>
      ) : !result ? (
        <p>Reading metrics…</p>
      ) : (
        <>
          <div className="row captionline">
            <i className={result.warning ? "gray" : "green"} />
            {result.source || "Metrics unavailable"} · {result.points.length}{" "}
            samples ·{" "}
            {result.points.length
              ? "Last sample " + localTime(result.points.at(-1).at)
              : "No samples yet"}
          </div>
          {result.warning && <p className="err">{result.warning}</p>}
          <div className="plots">
            {series.map((m) => (
              <Chart
                key={m[0] + minutes + r.id}
                metric={m}
                points={result.points}
                minutes={minutes}
                source={result.source}
              />
            ))}
          </div>
          <p className="muted">
            {l.kind === "AWS"
              ? "EC2 memory is unavailable without a custom metric."
              : "CPU is measured as a percentage of one core. Sampling refreshes every minute while this view is open."}
          </p>
        </>
      )}
      <div className="panel">
        <div className="row between">
          <h2>Environment alerts</h2>
          <span className="pill">{alerts.length}</span>
        </div>
        {alerts.map((x) => (
          <div className="issue row" key={x.id}>
            <AlertTriangle />
            <div>
              <b>{x.name}</b>
              <p>
                {x.state} · {x.detail}
              </p>
            </div>
            <button
              className="last"
              onClick={() => ask(l, "Investigate " + x.name)}
            >
              Investigate <ArrowRight />
            </button>
          </div>
        ))}
        {!alerts.length && (
          <p>
            {snap[l._id]?.error
              ? "No fresh inventory."
              : l.kind === "AWS"
                ? "EC2 reports instance state only. CloudWatch alarms are not connected."
                : "No current resource warnings."}
          </p>
        )}
      </div>
    </>
  );
}
export function Resources({
  kind,
  links,
  api,
  snap,
  ask,
  busy,
  monitor,
  connect,
}) {
  const pool = links.filter((x) => x.kind === kind);
  const [id, choose] = useState(""),
    [tab, setTab] = useState(tabs[kind][0]),
    [query, filter] = useState(""),
    [extra, save] = useState(null),
    [err, fail] = useState(""),
    [target, open] = useState(""),
    [count, set] = useState(1),
    [tick, reload] = useState(0);
  const l = pool.find((x) => x._id === id) || pool[0];
  const primary = ["Containers", "Pods", "Deployments"].includes(tab);
  const captured = snap[l?._id];
  const rows = primary
    ? (captured?.rows || []).filter((r) => r.type + "s" === tab)
    : extra || [];
  const filtered = rows.filter((x) =>
    [x.name, x.detail, x.state, x.image]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const selected = rows.find((r) => r.id === target);
  useEffect(() => {
    let active = true;
    fail("");
    save(null);
    open("");
    filter("");
    if (l && !primary)
      api("resources/" + l._id + "/" + tab)
        .then((r) => {
          if (active) save(r.items);
        })
        .catch((e) => {
          if (active) fail(e.message);
        });
    return () => {
      active = false;
    };
  }, [l?._id, tab, tick, captured?.at]);
  if (!l)
    return (
      <div className="empty">
        <h2>Connect {kind}</h2>
        <p>Inventory and operations require a tested connection.</p>
        <button onClick={() => connect({ kind })}>Connect {kind}</button>
      </div>
    );
  return (
    <>
      <div className="toolsRow">
        <Source links={pool} l={l} change={choose} />
        <span className="muted">
          {l.writable ? "Changes require approval" : "Read only"}
        </span>
        <input
          type="search"
          className="last"
          placeholder="Filter resources…"
          aria-label="Filter resources"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      <div className="resourceTabs">
        {tabs[kind].map((t) => (
          <button
            className={t === tab ? "current" : ""}
            key={t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="panel resources">
        <div className="row between">
          <h2>
            {tab} <span className="pill">{filtered.length}</span>
          </h2>
          {!primary && (
            <button title="Reload" onClick={() => reload(tick + 1)}>
              <RefreshCw />
            </button>
          )}
        </div>
        {(primary ? captured?.error : err) ? (
          <p className="empty">{primary ? captured.error : err}</p>
        ) : !primary && !extra ? (
          <p className="empty">Reading {tab.toLowerCase()}…</p>
        ) : !filtered.length ? (
          <p className="empty">No matching resources.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  {tab === "Containers" && <th>Image</th>}
                  <th>State</th>
                  <th>Details</th>
                  {primary && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, i) => (
                  <tr key={r.id || i}>
                    <td>
                      {r.name}
                      {r.alertRef && (
                        <div className="resourceDetail">
                          Alert ref: {r.alertRef}
                        </div>
                      )}
                    </td>
                    {tab === "Containers" && <td>{r.image || "—"}</td>}
                    <td>
                      <span
                        className={
                          "pill " +
                          (r.issue ||
                          r.state === "NotReady" ||
                          r.state === "Warning"
                            ? "demo"
                            : "")
                        }
                      >
                        {r.state}
                      </span>
                    </td>
                    <td className="resourceDetail">{r.detail}</td>
                    {primary && (
                      <td>
                        <button
                          className="plain"
                          onClick={() => {
                            open(r.id);
                            set(Math.min(20, (r.desired || 0) + 1));
                          }}
                        >
                          Manage <ChevronRight />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selected && (
        <div className="shade">
          <section className="modal" role="dialog" aria-label="Manage resource">
            <div className="row between">
              <h2>{selected.name}</h2>
              <button
                className="plain"
                onClick={() => open("")}
                aria-label="Close"
              >
                <X />
              </button>
            </div>
            <p>
              {l.name} · {selected.type} · {selected.state}
            </p>
            <p>{selected.detail}</p>
            {kind === "Docker" && selected.type === "Container" && (
              <LogAnalysis
                key={l._id + selected.id}
                api={api}
                link={l._id}
                container={selected.id}
              />
            )}
            {selected.image && <p>Image · {selected.image}</p>}
            {selected.ports && <p>Ports · {selected.ports}</p>}
            {selected.created && (
              <p>Created · {new Date(selected.created).toLocaleString()}</p>
            )}
            <div className="toolsRow">
              <button
                disabled={busy}
                onClick={() => ask(l, "Inspect " + selected.name)}
              >
                {selected.type === "Deployment"
                  ? "Inspect rollout"
                  : "Inspect and view logs"}{" "}
                <ArrowUpRight />
              </button>
              {selected.type !== "Deployment" && (
                <button onClick={() => monitor(l, selected)}>
                  View metrics
                </button>
              )}
            </div>
            {l.writable && selected.type === "Deployment" && (
              <label>
                Requested replicas
                <input
                  type="number"
                  value={count}
                  min="1"
                  max="20"
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            )}
            {l.writable && selected.type !== "Pod" && (
              <>
                <p>
                  Review the proposed change in AI Assistant before anything
                  runs.
                </p>
                {selected.type === "Deployment" ? (
                  <button
                    className="primary"
                    disabled={
                      busy ||
                      !Number.isInteger(+count) ||
                      count < 1 ||
                      count > 20 ||
                      +count === selected.desired
                    }
                    onClick={() =>
                      ask(l, "Scale " + selected.name + " to " + count)
                    }
                  >
                    Preview scaling
                  </button>
                ) : (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => ask(l, "Restart " + selected.name)}
                  >
                    Preview restart
                  </button>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}
