import React, { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Boxes,
  Server,
  GitBranch,
  Container,
  Cloud,
  Workflow,
  Globe,
  GitFork,
  Sun,
  Moon,
  Monitor,
  Menu,
  X,
  Check,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  LockKeyhole,
  Users,
  UserRound,
  Database,
  Terminal,
  AlertCircle,
  LayoutDashboard,
  Bot,
  Clock,
  CheckCircle2,
  Layers,
  Mail,
  Eye,
  EyeOff,
  Play,
  Settings,
  RefreshCw,
} from "lucide-react";
import { Button, Card, Input, cn } from "./components/ui/primitives";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { providers, stages, demoApps, type Space } from "./model";

import type { Theme } from "../theme";
const icons = [Container, Cloud, Workflow, GitFork, Globe];
function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brandmark">
        <Activity size={21} strokeWidth={2.6} />
      </span>
      <span>
        Relay<span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
export function ThemeMenu({
  theme,
  onTheme,
}: {
  theme: Theme;
  onTheme: (t: Theme) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="theme-wrap">
      <Button
        size="icon"
        variant="ghost"
        aria-label="Change theme"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {theme === "light" ? (
          <Sun size={18} />
        ) : theme === "dark" ? (
          <Moon size={18} />
        ) : (
          <Monitor size={18} />
        )}
      </Button>
      {open && (
        <div className="theme-menu">
          {(["light", "dark", "system"] as Theme[]).map((t) => (
            <button
              key={t}
              onClick={() => {
                onTheme(t);
                setOpen(false);
              }}
            >
              {t === "light" ? (
                <Sun size={16} />
              ) : t === "dark" ? (
                <Moon size={16} />
              ) : (
                <Monitor size={16} />
              )}{" "}
              {t[0].toUpperCase() + t.slice(1)}
              {t === theme && <Check size={15} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function Header({
  theme,
  onTheme,
}: {
  theme: Theme;
  onTheme: (t: Theme) => void;
}) {
  const [menu, setMenu] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  function section(id: string) {
    setMenu(false);
    if (loc.pathname === "/")
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    else nav("/?section=" + id);
  }
  return (
    <header className="header">
      <div className="nav-inner">
        <Brand />
        <nav
          className={cn("nav-links", menu && "open")}
          aria-label="Main navigation"
        >
          {[
            ["Product", "product"],
            ["Integrations", "integrations"],
            ["Security", "security"],
            ["FAQ", "faq"],
          ].map(([label, id]) => (
            <button key={id} onClick={() => section(id)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="nav-actions">
          <ThemeMenu theme={theme} onTheme={onTheme} />
          <Link
            className="signin-link"
            to="/login"
            onClick={() => setMenu(false)}
          >
            Sign in
          </Link>
          <Button asChild size="sm">
            <Link to="/register" onClick={() => setMenu(false)}>
              Get started
            </Link>
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="mobile-toggle"
            aria-label="Toggle navigation"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X size={20} /> : <Menu size={20} />}
          </Button>
        </div>
      </div>
    </header>
  );
}
const trend = [
  99.9, 99.7, 99.9, 99.8, 99.9, 99.8, 99.9, 99.6, 99.8, 99.9, 98.7, 96.7, 98.1,
  99.1, 99.7, 99.8, 99.9, 99.9,
].map((v, i) => ({ time: i + 6 + ":00", uptime: v }));
const demoTabs = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "Infrastructure", icon: Server },
  { name: "Incidents", icon: AlertCircle },
  { name: "AI Assistant", icon: Bot },
  { name: "Timeline", icon: Clock },
];
function Status({ status }: { status: string }) {
  return (
    <span className={cn("status", status === "Degraded" ? "warn" : "good")}>
      <i />
      {status}
    </span>
  );
}
function DashboardPreview({
  initialSpace = "personal",
  customName,
}: {
  initialSpace?: Space;
  customName?: string;
}) {
  const [space, setSpace] = useState<Space>(initialSpace),
    [tab, setTab] = useState("Overview"),
    [range, setRange] = useState("24h"),
    [question, setQuestion] = useState(""),
    [answer, setAnswer] = useState(false);
  const rows = demoApps[space],
    focus = rows[1][0];
  const data =
    range === "24h"
      ? trend
      : [0, 3, 6, 9, 11, 14, 17].map((index, i) => ({
          ...trend[index],
          time: "Day " + (i + 1),
          uptime: Math.min(100, trend[index].uptime + 0.5),
        }));
  return (
    <div className="demo-frame">
      <div className="browser-bar">
        <div className="traffic">
          <i />
          <i />
          <i />
        </div>
        <span>
          <LockKeyhole size={12} /> relay / workspace
        </span>
        <span className="demo-pill">Interactive demo</span>
      </div>
      <div className="demo-shell">
        <aside className="demo-side">
          <div className="demo-brand">
            <Activity size={20} /> <b>Relay</b>
          </div>
          <label className="demo-workspace">
            <span className="workspace-avatar">
              {space === "personal" ? (
                <UserRound size={15} />
              ) : (
                <Users size={15} />
              )}
            </span>
            <select
              aria-label="Demo workspace"
              value={space}
              onChange={(e) => {
                setSpace(e.target.value as Space);
                setAnswer(false);
              }}
            >
              <option value="personal">
                {customName && initialSpace === "personal"
                  ? customName
                  : "Personal workspace"}
              </option>
              <option value="team">
                {customName && initialSpace === "team"
                  ? customName
                  : "OrderFlow team"}
              </option>
            </select>
            <ChevronDown size={12} />
          </label>
          <span className="side-label">Workspace</span>
          {demoTabs.map((t) => (
            <button
              key={t.name}
              className={cn("demo-nav", tab === t.name && "active")}
              onClick={() => {
                setTab(t.name);
                setAnswer(false);
              }}
            >
              <t.icon size={16} />
              <span>{t.name}</span>
            </button>
          ))}
          <div className="demo-side-bottom">
            <span className="avatar">R</span>
            <span>
              Demo account<small>Sample data only</small>
            </span>
          </div>
        </aside>
        <div className="demo-main">
          <div className="demo-crumb">
            {space === "personal" ? "Personal workspace" : "Team workspace"}{" "}
            <ChevronRight size={13} /> {tab}
          </div>
          <div className="demo-heading">
            <h3>{tab}</h3>
            <span className="demo-live">
              <i /> Sample data
            </span>
          </div>
          {tab === "Overview" && (
            <>
              <div className="demo-stats">
                {[
                  ["Applications", "3", Boxes],
                  ["Healthy", "2", CheckCircle2],
                  ["Active incidents", "1", AlertCircle],
                ].map(([label, num, Icon]) => {
                  const I = Icon as typeof Boxes;
                  return (
                    <div key={String(label)}>
                      <span>
                        {String(label)} <I size={15} />
                      </span>
                      <strong>{String(num)}</strong>
                    </div>
                  );
                })}
              </div>
              <div className="demo-chart">
                <div className="demo-chart-top">
                  <div>
                    <b>Application availability</b>
                    <strong>
                      {(
                        data.reduce((a, d) => a + d.uptime, 0) / data.length
                      ).toFixed(2)}
                      %
                    </strong>
                  </div>
                  <div className="range-switch">
                    {["24h", "7d"].map((r) => (
                      <button
                        key={r}
                        className={range === r ? "active" : ""}
                        onClick={() => setRange(r)}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="chart-size">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={data}
                      margin={{ left: -16, right: 8, top: 4, bottom: 0 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="hsl(var(--border))"
                        strokeDasharray="3 4"
                      />
                      <XAxis
                        dataKey="time"
                        tick={{
                          fontSize: 10,
                          fill: "hsl(var(--muted-foreground))",
                        }}
                        axisLine={false}
                        tickLine={false}
                        minTickGap={25}
                      />
                      <YAxis
                        domain={[96, 100]}
                        ticks={[96, 98, 100]}
                        tickFormatter={(n) => n + "%"}
                        tick={{
                          fontSize: 10,
                          fill: "hsl(var(--muted-foreground))",
                        }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "hsl(var(--card))",
                          border: "1px solid hsl(var(--border))",
                          borderRadius: 8,
                        }}
                        formatter={(v) => Number(v).toFixed(2) + "%"}
                      />
                      <Area
                        type="monotone"
                        dataKey="uptime"
                        stroke="var(--good)"
                        fill="var(--good)"
                        fillOpacity={0.1}
                        strokeWidth={2}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="demo-table">
                <div className="demo-table-head">
                  Applications <span>{rows.length} services</span>
                </div>
                {rows.map((r) => (
                  <div className="demo-row" key={r[0]}>
                    <span>
                      <BoxIcon /> <b>{r[0]}</b>
                    </span>
                    <span>{r[1]}</span>
                    <Status status={r[2]} />
                    <span>{r[3]}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === "Infrastructure" && (
            <div className="demo-panel">
              {[Container, Workflow, Cloud].map((I, i) => (
                <div className="demo-item" key={i}>
                  <I size={22} />
                  <div>
                    <b>
                      {["Docker host", "Kubernetes cluster", "AWS account"][i]}
                    </b>
                    <small>
                      {
                        [
                          "Local inventory",
                          "Staging cluster",
                          "Read-only preview",
                        ][i]
                      }
                    </small>
                  </div>
                  <Status status="Connected" />
                </div>
              ))}
            </div>
          )}
          {tab === "Incidents" && (
            <div className="demo-panel">
              <div className="notice">
                <AlertCircle />
                <div>
                  <b>{focus} — elevated latency</b>
                  <p>
                    Connection errors observed after deployment. The cause
                    remains unconfirmed.
                  </p>
                  <Status status="Degraded" />
                </div>
              </div>
              <Button variant="outline" onClick={() => setTab("Timeline")}>
                Review incident timeline
              </Button>
              <Button variant="outline" onClick={() => setTab("AI Assistant")}>
                Investigate with Relay
              </Button>
            </div>
          )}
          {tab === "AI Assistant" && (
            <div className="demo-panel">
              <div className="assistant-message">
                <Bot size={22} />
                <div>
                  <b>Relay assistant</b>
                  <p>
                    Ask about the sample incident. No external AI model is
                    contacted.
                  </p>
                </div>
              </div>
              <form
                className="demo-chat"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (question.trim()) setAnswer(true);
                }}
              >
                <Input
                  value={question}
                  onChange={(e) => {
                    setQuestion(e.target.value);
                    setAnswer(false);
                  }}
                  placeholder="Why did the service fail?"
                  aria-label="Demo question"
                />
                <Button type="submit" disabled={!question.trim()}>
                  Ask
                </Button>
              </form>
              {answer && (
                <div className="notice">
                  <Database size={20} />
                  <div>
                    <b>Sample diagnostic evidence</b>
                    <p>
                      {focus} showed a connection failure after a recent
                      deployment. Check database reachability and pool
                      configuration. This is a simulated response, not a
                      confirmed diagnosis.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}
          {tab === "Timeline" && (
            <div className="demo-panel timeline-small">
              {[
                ["10:34", "Deployment completed"],
                ["10:42", "First error spike observed"],
                ["10:44", "Related incident retrieved"],
                ["10:48", "Remediation proposed"],
              ].map(([time, label]) => (
                <div key={time}>
                  <span>{time}</span>
                  <i />
                  <strong>{label}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
function BoxIcon() {
  return <Boxes size={15} />;
}
const features = [
  {
    icon: Activity,
    title: "Infrastructure monitoring",
    body: "Review resource metrics, service health and logs across supported providers.",
  },
  {
    icon: Bot,
    title: "AI-assisted investigation",
    body: "Use diagnostic context to explore failures and suggested next steps.",
  },
  {
    icon: Database,
    title: "Incident memory",
    body: "Retrieve relevant prior observations using local embeddings and self-hosted Qdrant.",
  },
  {
    icon: GitBranch,
    title: "Deployment correlation",
    body: "Compare deployment events with the first observed errors on one timeline.",
  },
  {
    icon: ShieldCheck,
    title: "Approval-first actions",
    body: "Review proposed supported actions before execution, then verify recovery.",
  },
  {
    icon: Users,
    title: "Shared access",
    body: "Work individually or share a workspace using owner, analyst and viewer access.",
  },
];
const faqs = [
  [
    "What is Relay?",
    "Relay brings infrastructure observations, incidents and diagnostic assistance into one workspace so developers can investigate failures with context.",
  ],
  [
    "Do I need a Linux agent?",
    "Relay supports provider connections and application-level health monitoring. Docker, AWS and Kubernetes have different connection requirements; Relay does not install an agent automatically.",
  ],
  [
    "Does Relay take actions automatically?",
    "Relay is approval-first for supported remediation. Owners must review proposed changes; this website never executes actions.",
  ],
  [
    "How does incident memory work?",
    "Relay’s planned interface shows prior incident observations retrieved through the self-hosted Qdrant and local-embedding pipeline. This demo uses sample observations.",
  ],
  [
    "Can my team use Relay?",
    "The team preview illustrates shared workspace access and owner, analyst and viewer roles. Real membership and permissions are controlled by the backend, not this website.",
  ],
  [
    "Is this a live service?",
    "No. This is an interactive design template. No accounts, emails, provider connections, AI calls or infrastructure actions occur.",
  ],
];
function WorkflowDemo() {
  const [step, setStep] = useState(0),
    [approved, setApproved] = useState(false);
  const s = stages[step];
  return (
    <div className="workflow">
      <div
        className="workflow-tabs"
        role="group"
        aria-label="Incident workflow steps"
      >
        {stages.map((t, i) => (
          <button
            key={t.label}
            className={step === i ? "active" : ""}
            onClick={() => {
              setStep(i);
              setApproved(false);
            }}
          >
            <span>
              {i === 0 ? (
                <PlugIcon />
              ) : i === 1 ? (
                <Activity size={17} />
              ) : i === 2 ? (
                <Bot size={17} />
              ) : i === 3 ? (
                <ShieldCheck size={17} />
              ) : (
                <CheckCircle2 size={17} />
              )}
            </span>
            {t.label}
          </button>
        ))}
      </div>
      <div className="workflow-body">
        <div>
          <span className="kicker">
            Illustrative incident · Payment service
          </span>
          <h3>{s.title}</h3>
          <p>{s.body}</p>
          {step === 3 ? (
            <Button
              onClick={() => {
                setApproved(true);
                setStep(4);
              }}
            >
              Approve simulation
            </Button>
          ) : step < 4 ? (
            <Button variant="outline" onClick={() => setStep(step + 1)}>
              Next step
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => {
                setStep(0);
                setApproved(false);
              }}
            >
              <RefreshCw size={15} /> Restart demo
            </Button>
          )}
        </div>
        <div className="workflow-event">
          <div>
            <Terminal size={18} />
            <span>Incident timeline</span>
            <span className="demo-pill">Mock event</span>
          </div>
          {stages.slice(0, step + 1).map((e, i) => (
            <div className="event-row" key={e.label}>
              <span className={cn("event-dot", i === step && "current")} />
              <div>
                <b>{e.event}</b>
                <small>
                  {i === 3 && approved ? "Simulation approved" : e.status}
                </small>
              </div>
              {i === step && <Check size={16} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
function PlugIcon() {
  return <Container size={17} />;
}
export function Landing() {
  const [ws, setWs] = useState<Space>("personal");
  const loc = useLocation();
  useEffect(() => {
    const id = new URLSearchParams(loc.search).get("section");
    if (id)
      requestAnimationFrame(() =>
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }),
      );
  }, [loc.search]);
  return (
    <main>
      <section className="hero wrap" id="product">
        <div className="hero-copy">
          <div>
            <div className="kicker">
              <span className="signal" /> AI DevOps assistant
            </div>
            <h1>
              Know what broke.
              <br /> <span>Know what to do.</span>
            </h1>
          </div>
          <div className="hero-right">
            <p>
              Monitor your infrastructure, understand incidents and recover with
              confidence — from a single workspace.
            </p>
            <div className="hero-actions">
              <Button asChild>
                <Link to="/register">Get started</Link>
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  document
                    .getElementById("demo")
                    ?.scrollIntoView({ behavior: "smooth" })
                }
              >
                <Play size={15} /> Explore demo
              </Button>
            </div>
          </div>
        </div>
        <div className="hero-preview" id="demo">
          <DashboardPreview />
        </div>
      </section>
      <section className="integrations wrap" id="integrations">
        <div>
          <p className="kicker">Connect your existing stack</p>
          <h2>One workspace. Your tools.</h2>
        </div>
        <div className="provider-strip">
          {providers.map((p, i) => {
            const I = icons[i];
            return (
              <div key={p}>
                <I size={23} />
                <span>{p}</span>
              </div>
            );
          })}
        </div>
      </section>
      <section className="section wrap" id="workflow">
        <div className="section-heading">
          <p className="kicker">From signal to recovery</p>
          <h2>
            When something goes wrong,
            <br /> context changes everything.
          </h2>
          <p>
            Follow a sample incident from the first alert to a verified
            recovery.
          </p>
        </div>
        <WorkflowDemo />
      </section>
      <section className="section wrap" id="features">
        <div className="section-heading">
          <p className="kicker">Built for the work</p>
          <h2>Everything you need to investigate.</h2>
          <p>Less switching between tools. More context for each decision.</p>
        </div>
        <div className="feature-grid">
          {features.map((f) => (
            <Card key={f.title} className="feature">
              <span className="feature-icon">
                <f.icon size={23} />
              </span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </Card>
          ))}
        </div>
      </section>
      <section className="section wrap" id="workspaces">
        <div className="workspace-section">
          <div className="workspace-copy">
            <p className="kicker">Work your way</p>
            <h2>
              Personal projects.
              <br /> Shared infrastructure.
            </h2>
            <p>
              Start in your personal workspace, or access infrastructure shared
              by its owner.
            </p>
            <div className="workspace-tabs">
              {(["personal", "team"] as Space[]).map((w) => (
                <button
                  key={w}
                  onClick={() => setWs(w)}
                  className={ws === w ? "active" : ""}
                >
                  {w === "personal" ? (
                    <UserRound size={18} />
                  ) : (
                    <Users size={18} />
                  )}{" "}
                  {w === "personal" ? "Individual" : "Team"}
                </button>
              ))}
            </div>
            <h3>
              {ws === "personal"
                ? "Everything in your own space"
                : "Keep everyone on the same page"}
            </h3>
            <p>
              {ws === "personal"
                ? "Monitor your own projects, investigate incidents and manage integrations as the workspace owner."
                : "Share observations and resources. Preview owner, analyst and viewer access without exposing real credentials."}
            </p>
            <Button asChild variant="outline">
              <Link to="/register">Get started</Link>
            </Button>
          </div>
          <div className="workspace-visual">
            <div className="workspace-card-top">
              <span className="feature-icon">
                {ws === "personal" ? <UserRound /> : <Users />}
              </span>
              <div>
                <b>
                  {ws === "personal" ? "Personal workspace" : "OrderFlow team"}
                </b>
                <small>
                  {ws === "personal"
                    ? "Individual · Owner"
                    : "Shared workspace · Owner"}
                </small>
              </div>
            </div>
            {(ws === "personal"
              ? [
                  ["My applications", "3 services"],
                  ["My incidents", "1 active"],
                  ["My integrations", "2 connected"],
                ]
              : [
                  ["Vedant Nage", "Owner"],
                  ["Demo analyst", "Analyst"],
                  ["Demo viewer", "Viewer"],
                ]
            ).map(([name, role]) => (
              <div className="workspace-line" key={name}>
                <span>{name}</span>
                <span>{role}</span>
              </div>
            ))}
            <div className="workspace-foot">
              <LockKeyhole size={16} /> Illustrative access only
            </div>
          </div>
        </div>
      </section>
      <section className="section wrap" id="security">
        <div className="security-band">
          <div>
            <span className="feature-icon">
              <ShieldCheck size={24} />
            </span>
            <p className="kicker">Security by design</p>
            <h2>
              Control stays
              <br /> with your team.
            </h2>
            <p>Relay uses scoped access and human-reviewed remediation.</p>
          </div>
          <div className="security-list">
            {[
              [
                "Tenant-scoped access",
                "Server-side authorization governs workspace resources.",
              ],
              [
                "Read-only connections",
                "Read-only permissions where supported, including GitHub.",
              ],
              [
                "Explicit approvals",
                "Review proposed supported actions before executing.",
              ],
              [
                "Local incident memory",
                "Self-hosted vector storage and local embeddings.",
              ],
            ].map(([t, d]) => (
              <div key={t}>
                <CheckCircle2 size={20} />
                <div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="section wrap faq" id="faq">
        <div className="section-heading">
          <p className="kicker">Questions</p>
          <h2>Frequently asked.</h2>
        </div>
        <div>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>
                {q}
                <ChevronDown size={18} />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>
      <section className="wrap cta">
        <div className="cta-inner">
          <Activity size={35} />
          <h2>
            Make the next incident
            <br /> easier to understand.
          </h2>
          <p>
            Try the interactive product demo or connect your own infrastructure.
          </p>
          <Button asChild>
            <Link to="/register">Get started</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
export function Footer() {
  return (
    <footer className="wrap footer">
      <Brand />
      <span>DevOps workspace</span>
      <div>
        <Link to="/login">Sign in</Link>
        <Link to="/register">Get started</Link>
        <Link to="/demo">Product demo</Link>
      </div>
    </footer>
  );
}

export function ProductDemo() {
  return (
    <main className="section wrap">
      <div className="section-heading">
        <div className="kicker">Interactive product demo</div>
        <h1>Explore Relay</h1>
        <p>All observations are sample data. No infrastructure is connected.</p>
      </div>
      <DashboardPreview />
      <div className="demo-page-actions">
        <Button asChild variant="outline">
          <Link to="/">Back to website</Link>
        </Button>
        <Button asChild>
          <Link to="/register">Create an account</Link>
        </Button>
      </div>
    </main>
  );
}
