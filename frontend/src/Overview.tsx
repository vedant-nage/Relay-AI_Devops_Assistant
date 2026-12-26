import Dropdown from "./Dropdown";
import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ArrowUpRight,
  Server,
  Activity,
  AlertTriangle,
  Plus,
  Users,
} from "lucide-react";
import { Card, Button } from "./public/components/ui/primitives";
import { WebsiteSummary } from "./WebsiteViews";
import { workspaceSelection } from "./api";
type Link = { _id: string; name: string; kind: string; paired?: boolean };
type Resource = {
  id: string;
  name: string;
  type: string;
  state: string;
  issue?: boolean;
  detail?: string;
  l: Link;
};
type Point = { at: number; cpu?: number | null };
type Props = {
  links: Link[];
  websites?: {
    id: string;
    health: string;
    blocked: boolean;
    samples: unknown[];
  }[];
  rows: Resource[];
  problems: Resource[];
  online: Link[];
  snap: Record<string, any>;
  api: (
    path: string,
    data?: unknown,
    method?: string,
    signal?: AbortSignal,
  ) => Promise<any>;
  user: { id?: string; demo?: boolean };
  sharedWorkspace: boolean;
  onConnect: () => void;
  onApplications: () => void;
  onTeam: () => void;
  onInfrastructure: () => void;
  onMonitor: (r: Resource) => void;
};
const ranges = [
  { minutes: 15, label: "15m" },
  { minutes: 60, label: "1h" },
  { minutes: 1440, label: "24h" },
  { minutes: 10080, label: "7d" },
];
const resourceKey = (r: Resource) => JSON.stringify([r.l._id, r.id]);
export function Overview({
  links,
  websites = [],
  rows,
  problems,
  online,
  api,
  user,
  sharedWorkspace,
  onConnect,
  onApplications,
  onTeam,
  onInfrastructure,
  onMonitor,
}: Props) {
  const [selection, setSelection] = useState(""),
    [minutes, setMinutes] = useState(60);
  const eligible = rows.filter(
    (r) =>
      !["Deployment", "Hosted service"].includes(r.type) &&
      !(r.l.kind === "Kubernetes" && r.l.paired),
  );
  // Avoid automatic CloudWatch requests on overview. AWS metrics remain a
  // deliberate selection; no data is fabricated for an unqueried resource.
  const current =
    eligible.find((r) => resourceKey(r) === selection) ||
    eligible.find((r) => r.l.kind !== "AWS");
  const currentKey = current ? resourceKey(current) : "";
  const query = useQuery({
    queryKey: [
      "overview-metrics",
      user.id || "demo",
      workspaceSelection(),
      current?.l._id,
      current?.id,
      minutes,
    ],
    enabled: !!current,
    retry: false,
    staleTime: 55_000,
    gcTime: 0,
    queryFn: ({ signal }) =>
      api(
        "metrics/" +
          encodeURIComponent(current!.l._id) +
          "?resource=" +
          encodeURIComponent(current!.id) +
          "&minutes=" +
          minutes,
        undefined,
        undefined,
        signal,
      ),
  });
  const points: Point[] = query.data?.points || [];
  const cpu = points
    .filter((p) => Number.isFinite(p.at))
    .map((p) => ({ time: p.at, cpu: Number.isFinite(p.cpu) ? p.cpu : null }));
  const known = cpu.filter((p) => p.cpu !== null);
  const failedSites = websites.filter(
    (w) => w.health === "failed" && !w.blocked,
  ).length;
  const blockedSites = websites.filter((w) => w.blocked).length;
  const cards = [
    {
      label: websites.length ? "Connected targets" : "Connections",
      value: links.length + websites.length,
      detail: websites.length
        ? websites.length + " websites · " + links.length + " infrastructure"
        : online.length + " responding",
      icon: Server,
    },
    {
      label:
        websites.length && !links.length
          ? "Recorded checks"
          : "Observed resources",
      value:
        websites.length && !links.length
          ? websites.reduce((n, w) => n + w.samples.length, 0)
          : online.length
            ? rows.length
            : links.length
              ? "—"
              : 0,
      detail:
        websites.length && !links.length
          ? "Retained HTTPS checks"
          : online.length === links.length
            ? "Latest inventory"
            : "Partial inventory",
      icon: Activity,
    },
    {
      label: "Needs attention",
      value:
        links.length && !online.length
          ? "—"
          : problems.length + failedSites + blockedSites,
      detail: websites.length
        ? failedSites +
          " failed websites · " +
          blockedSites +
          " policy blocks" +
          (online.length !== links.length ? " · partial infrastructure" : "")
        : online.length === links.length
          ? "Latest checks"
          : "Some connections unavailable",
      icon: AlertTriangle,
      warn: problems.length + failedSites + blockedSites > 0,
    },
  ];
  return (
    <section className="overview">
      <div className="overview-summary">
        {cards.map(({ label, value, detail, icon: Icon, warn }) => (
          <Card className="summary-card" key={label}>
            <div className="row between">
              <span>{label}</span>
              <Icon size={18} />
            </div>
            <strong className={warn ? "warning" : ""}>{value}</strong>
            <p>{detail}</p>
          </Card>
        ))}
      </div>
      <WebsiteSummary websites={websites} onApplications={onApplications} />
      {!links.length && !websites.length ? (
        <section className="panel first-connection">
          <div>
            <Server size={25} />
            <h2>No infrastructure connected</h2>
            <p>
              {sharedWorkspace
                ? "The workspace owner can connect infrastructure."
                : "Connect Docker, Kubernetes or AWS to inspect real resources."}
            </p>
          </div>
          {!sharedWorkspace && !user.demo && (
            <div className="row wrap">
              <Button onClick={onConnect}>
                <Plus size={16} /> Connect environment
              </Button>
              <Button variant="outline" onClick={onApplications}>
                <Plus size={16} /> Add public website
              </Button>
              <Button variant="outline" onClick={onTeam}>
                <Users size={16} /> Team access
              </Button>
            </div>
          )}
        </section>
      ) : links.length ? (
        <>
          <Card className="overview-chart">
            <div className="row between wrap">
              <div>
                <h2>Resource CPU usage</h2>
                <p>
                  {user.demo ? "Simulated samples" : "Provider samples"} ·{" "}
                  {query.data?.source || "Select a resource"}
                </p>
              </div>
              <div className="row wrap">
                <Dropdown
                  aria-label="Overview resource"
                  value={currentKey}
                  onChange={(e) => setSelection(e.target.value)}
                >
                  <option value="">Select resource</option>
                  {eligible.map((r) => (
                    <option key={resourceKey(r)} value={resourceKey(r)}>
                      {r.name} · {r.l.name}
                    </option>
                  ))}
                </Dropdown>
                <Dropdown
                  aria-label="Metric range"
                  value={minutes}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                >
                  {ranges.map((x) => (
                    <option value={x.minutes} key={x.minutes}>
                      {x.label}
                    </option>
                  ))}
                </Dropdown>
              </div>
            </div>
            {query.isError ? (
              <p role="alert" className="err">
                {(query.error as Error).message}
              </p>
            ) : query.isFetching ? (
              <div className="overview-chart-empty" role="status">
                Loading metrics…
              </div>
            ) : !known.length ? (
              <div className="overview-chart-empty">
                {current
                  ? "No CPU samples available yet."
                  : "Select a supported resource to view metrics."}
              </div>
            ) : (
              <div className="overview-chart-plot">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={cpu}
                    margin={{ top: 15, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="hsl(var(--border))"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="time"
                      tickFormatter={(v) =>
                        new Date(v).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      }
                      tick={{
                        fill: "hsl(var(--muted-foreground))",
                        fontSize: 11,
                      }}
                      minTickGap={40}
                    />
                    <YAxis
                      domain={[0, (max: number) => Math.max(100, max)]}
                      unit="%"
                      tick={{
                        fill: "hsl(var(--muted-foreground))",
                        fontSize: 11,
                      }}
                      width={48}
                    />
                    <Tooltip
                      formatter={(value: any) => [
                        typeof value === "number"
                          ? value.toFixed(1) + "%"
                          : "Unavailable",
                        "CPU",
                      ]}
                      labelFormatter={(value) =>
                        new Date(Number(value)).toLocaleString()
                      }
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        color: "hsl(var(--foreground))",
                        borderRadius: 8,
                      }}
                    />
                    <Area
                      type="linear"
                      dataKey="cpu"
                      stroke="hsl(var(--foreground))"
                      fill="hsl(var(--foreground)/0.08)"
                      connectNulls={false}
                      dot={known.length === 1}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            {query.data?.warning && (
              <p className="warning">{query.data.warning}</p>
            )}
          </Card>
          <div className="panel resources overview-resources">
            <div className="row between">
              <div>
                <h2>Resources</h2>
                <p>Latest available inventory</p>
              </div>
              <Button variant="outline" size="sm" onClick={onInfrastructure}>
                View infrastructure <ArrowUpRight size={14} />
              </Button>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Resource</th>
                    <th>Connection</th>
                    <th>Type</th>
                    <th>State</th>
                    <th>Details</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 10).map((r) => (
                    <tr key={resourceKey(r)}>
                      <td>{r.name}</td>
                      <td>{r.l.name}</td>
                      <td>{r.type}</td>
                      <td>
                        <span
                          className={"pill " + (r.issue ? "demo" : "role-pill")}
                        >
                          {r.state}
                        </span>
                      </td>
                      <td>{r.detail || "—"}</td>
                      <td>
                        {!["Deployment", "Hosted service"].includes(r.type) &&
                          !(r.l.kind === "Kubernetes" && r.l.paired) && (
                            <button
                              className="plain"
                              onClick={() => onMonitor(r)}
                              aria-label={"Monitor " + r.name}
                            >
                              <ArrowUpRight size={16} />
                            </button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!rows.length && (
              <p className="table-empty">
                No resources returned by the latest checks.
              </p>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
