import DockerScope from "./DockerScope";
import Dropdown from "./Dropdown";
import { Monitoring, Resources } from "./Operations";
import Assistant from "./Assistant";
import Incidents from "./Incidents";
import Websites from "./Websites";
import {
  WebsiteSelector,
  WebsiteMonitoring,
  WebsiteTimeline,
  WebsiteAssistant,
  WebsiteDeployments,
  WebsiteNotifications,
} from "./WebsiteViews";
import ThemeMenu from "./ThemeMenu";
import WorkspaceMenu from "./WorkspaceMenu";
import RoleMenu from "./RoleMenu";
import HostingDeployments from "./HostingDeployments";
import { DockerSetup, KubernetesSetup } from "./ConnectorSetup";
import React, { useState as state, useEffect as effect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  HashRouter,
  useLocation,
  useNavigate,
  Navigate,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api, workspaceSelection } from "./api";
import { useRelayTheme } from "./theme";
import { Header, Footer, Landing, ProductDemo } from "./public/Landing";
import Auth from "./public/Auth";
import {
  allowedPage,
  pageFor,
  parseAccountLink,
  legacyRoute,
  routeUrl,
  dashboardPath,
} from "./navigation";
import { Overview } from "./Overview";
import { Onboarding } from "./Onboarding";
import { Globe, GitBranch, Users } from "lucide-react";
import {
  LayoutGrid,
  MessageSquareText,
  Cable,
  ListChecks,
  History,
  ChevronRight,
  Plus,
  ArrowUp,
  ArrowRight,
  Cloud,
  Layers,
  Boxes,
  AlertTriangle,
  LogOut,
  RefreshCw,
  X,
  Check,
  Menu,
  ShieldCheck,
  Activity,
  Bell,
  Clock,
  Server,
  Container,
  CircleDot,
  Settings2,
  Terminal,
  ArrowUpRight,
  Radio,
  ChevronDown,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";
import "./public/public.css";
const offlinePreview = Boolean(window.relayPreview);
function switchWorkspace(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("workspace", id);
  else url.searchParams.delete("workspace");
  location.assign(routeUrl(url, "/app/overview", offlinePreview));
}
const names = [
  ["Overview", LayoutGrid],
  ["Applications", Globe],
  ["Infrastructure", Server],
  ["Monitoring", Activity],
  ["Incidents", Clock],
  ["Deployments", GitBranch],
  ["AI Assistant", MessageSquareText],
  ["Docker", Container],
  ["Kubernetes", Boxes],
  ["Integrations", Cable],
  ["Approvals", ListChecks],
  ["Activity", History],
  ["Notifications", Bell],
  ["Team", Users],
  ["Settings", Settings2],
];
const clock = (n) =>
  new Date(n).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
const hostedKinds = ["Render", "Railway", "Vercel"];
const kinds = ["Docker", "Kubernetes", "AWS", ...hostedKinds];
function Mark() {
  return (
    <div className="brand">
      <svg
        width="29"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
      >
        <path d="M3 12L16 5l13 7M3 19l13-7 13 7M3 26l13-7 13 7" />
      </svg>
      Relay
    </div>
  );
}
function Badge({ kind }) {
  const Icon =
    { Docker: Container, Kubernetes: Boxes, AWS: Cloud }[kind] || Layers;
  return (
    <span className={"badge " + kind}>
      <Icon size={21} />
    </span>
  );
}
const fields = {
  Docker: ["endpoint", "ca", "cert", "key"],
  Kubernetes: ["endpoint", "namespace", "token", "ca"],
  AWS: ["region", "roleArn"],
  Render: ["resource", "token"],
  Railway: ["resource", "projectId", "environmentId", "token"],
  Vercel: ["resource", "teamId", "token"],
};
const labels = {
  endpoint: "HTTPS endpoint",
  ca: "CA certificate (PEM)",
  cert: "Client certificate (PEM)",
  key: "Client private key (PEM)",
  token: "Scoped API token",
  resource: "Service / project ID",
  projectId: "Project ID",
  environmentId: "Environment ID",
  teamId: "Team ID (optional)",
  namespace: "Namespace",
  region: "Region",
  accessKeyId: "Access key ID",
  secretAccessKey: "Secret access key",
  sessionToken: "Session token (optional)",
};
function Connect({ edit, close, save, busy, err, user }) {
  const [kind, choose] = state(edit.kind || "Docker");
  const [direct, setDirect] = state(false);
  const [code, setCode] = state("");
  const [scopeMode, setScopeMode] = state("all");
  const paired =
    !direct && ["Docker", "Kubernetes"].includes(kind) && !edit._id;
  const hosted = hostedKinds.includes(kind);
  const specialized =
    hosted || kind === "AWS" || (!direct && kind !== "Docker");
  const [pasteKey, setPasteKey] = state(false);
  const [keyError, setKeyError] = state("");
  const [reading, setReading] = state(false);
  return (
    <div className="shade">
      <form
        className="modal"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || reading) return;
          const form = e.currentTarget;
          const { name, writable, ...credentials } = Object.fromEntries(
            new FormData(form),
          );
          setKeyError("");
          setReading(true);
          try {
            if (paired) {
              const result = await api("docker/pair", {
                name,
                kind,
                mode: scopeMode,
              });
              setCode(result.code);
              return;
            }
            if (specialized)
              credentials.mode = hosted
                ? "hosting"
                : kind === "AWS"
                  ? "role"
                  : "serviceAccount";
            if (kind === "Docker" && credentials.key instanceof File) {
              if (!credentials.key.size || credentials.key.size >= 32000) {
                setKeyError(
                  "Choose a PEM private key file smaller than 32 KB.",
                );
                return;
              }
              credentials.key = await credentials.key.text();
            }
            // Clear credential fields after reading them; never save them in component state.
            for (const field of [
              "key",
              "token",
              "accessKeyId",
              "secretAccessKey",
              "sessionToken",
            ])
              if (form.elements.namedItem(field))
                form.elements.namedItem(field).value = "";
            save({
              id: edit._id,
              name,
              kind,
              credentials,
              writable: !!writable,
            });
          } catch (error) {
            setKeyError(error.message || "Could not read connection details.");
          } finally {
            setReading(false);
          }
        }}
      >
        <div className="row between">
          <h2>{edit._id ? "Replace credentials" : "Connect infrastructure"}</h2>
          <button
            type="button"
            className="plain"
            aria-label="Close connection dialog"
            onClick={close}
          >
            <X />
          </button>
        </div>
        {!edit._id && (
          <div className="row types wrap">
            {kinds.map((k) => (
              <button
                type="button"
                key={k}
                className={kind === k ? "active" : ""}
                onClick={() => {
                  choose(k);
                  setCode("");
                  setDirect(false);
                  setKeyError("");
                }}
              >
                {k}
              </button>
            ))}
          </div>
        )}
        <label>
          Connection name
          <input
            required
            maxLength="49"
            name="name"
            defaultValue={edit.name}
            placeholder="e.g. Staging"
          />
        </label>
        {!hosted && kind !== "AWS" && (!edit._id || kind !== "Docker") && (
          <label className="row">
            <input
              type="checkbox"
              checked={direct}
              onChange={(e) => {
                setDirect(e.target.checked);
                setCode("");
                setKeyError("");
              }}
            />{" "}
            Use existing direct credentials
          </label>
        )}
        {paired && kind === "Docker" && (
          <>
            <label>
              Monitoring scope
              <Dropdown
                aria-label="Initial Docker monitoring scope"
                value={scopeMode}
                onChange={(e) => {
                  setScopeMode(e.target.value);
                  setCode("");
                }}
              >
                <option value="all">All host containers</option>
                <option value="selected">Selected containers only</option>
              </Dropdown>
            </label>
            {scopeMode === "selected" && (
              <p>
                After pairing, choose containers in Integrations. No container
                telemetry is collected until selected.
              </p>
            )}
          </>
        )}
        {paired ? (
          <p>
            {kind === "Docker"
              ? "Run a packaged connector on your Docker host without installing Relay or Node.js locally."
              : "Deploy a namespace-scoped outbound collector. No publicly exposed Kubernetes endpoint required."}{" "}
            Generate a code to begin.
          </p>
        ) : hosted ? (
          <div>
            <p>
              {kind === "Render"
                ? "Create a scoped API key with deployment-read access in Render; use your service ID (srv-…)."
                : kind === "Railway"
                  ? "Create an environment-scoped project token under Project Settings → Tokens. Copy the service, project and environment IDs."
                  : "Create a project-scoped Vercel token and copy the project ID (prj_…). Add a team ID only if needed."}
            </p>
            <p>
              Relay reads the latest deployments only. Scope tokens as narrowly
              as possible; some provider tokens also allow writes. Relay never
              calls write operations. Add a website URL separately for actual
              availability monitoring.
            </p>
          </div>
        ) : specialized ? (
          kind === "AWS" ? (
            <div>
              <p>
                Download the CloudFormation template, create a stack in your AWS
                account, and enter your Relay operator’s trusted workload role
                ARN, the monitoring region, and your external ID:{" "}
                <code>{user.id}</code>.
              </p>
              <a href="/connectors/relay-reader.template.json" download>
                Download AWS setup template
              </a>
              <p>
                Copy the stack’s RoleArn output below. The Relay operator must
                bind that ARN to your account and configure AWS workload
                credentials. No permanent customer access keys. AWS API usage
                may incur charges.
              </p>
            </div>
          ) : (
            <p>
              Use a temporary relay-reader token for this namespace. Replace it
              before expiry.
            </p>
          )
        ) : (
          <p>Use approved endpoints and scoped credentials.</p>
        )}
        {paired && kind === "Docker" && !code && <DockerSetup />}
        {paired && code && (
          <div>
            {kind === "Docker" ? (
              <DockerSetup code={code} />
            ) : (
              <KubernetesSetup code={code} />
            )}
            <p>After pairing, close this window and refresh Connections.</p>
          </div>
        )}
        <div key={kind + direct}>
          {(paired
            ? []
            : specialized && kind === "AWS"
              ? ["region", "roleArn"]
              : fields[kind]
          ).map((f) => (
            <label key={f}>
              {f === "roleArn" ? "IAM role ARN" : labels[f]}
              {kind === "Kubernetes" && f === "ca" ? " (optional)" : ""}
              {f === "key" ? (
                <>
                  {pasteKey ? (
                    <textarea
                      name={f}
                      rows="3"
                      autoComplete="off"
                      spellCheck={false}
                      autoCapitalize="none"
                      required
                      placeholder="Paste PEM private key"
                      style={{ WebkitTextSecurity: "disc" }}
                    />
                  ) : (
                    <input
                      name={f}
                      type="file"
                      accept=".pem,.key,.txt"
                      required
                    />
                  )}
                  <button
                    type="button"
                    className="plain"
                    onClick={() => setPasteKey(!pasteKey)}
                  >
                    {pasteKey
                      ? "Choose a key file instead"
                      : "Paste key instead"}
                  </button>
                  {pasteKey && (
                    <small>
                      Private key text may be visible in some browsers.
                    </small>
                  )}
                </>
              ) : ["ca", "cert"].includes(f) ? (
                <textarea
                  rows="2"
                  autoComplete="off"
                  spellCheck={false}
                  name={f}
                  required={kind === "Docker"}
                />
              ) : (
                <input
                  required={!["sessionToken", "teamId"].includes(f)}
                  type={/token|key/i.test(f) ? "password" : "text"}
                  spellCheck={false}
                  autoCapitalize="none"
                  placeholder={
                    f === "endpoint"
                      ? "https://host:port"
                      : f === "region"
                        ? "ap-south-1"
                        : ""
                  }
                  autoComplete="off"
                  name={f}
                />
              )}
            </label>
          ))}
        </div>
        {!specialized && !paired && kind !== "AWS" && (
          <label className="row">
            <input
              type="checkbox"
              name="writable"
              defaultChecked={edit.writable}
            />{" "}
            Allow approved{" "}
            {kind === "Docker" ? "container restarts" : "deployment scaling"}
          </label>
        )}
        <div className="err">{keyError || err}</div>
        <button disabled={busy || reading} className="primary">
          {paired ? "Generate pairing code" : "Test and save"} <ArrowRight />
        </button>
      </form>
    </div>
  );
}
function AccountProfile({ user, onUpdated }) {
  const [displayName, setDisplayName] = state(user.displayName || "");
  const [organization, setOrganization] = state(user.organization || "");
  const [busy, setBusy] = state(false);
  const [error, setError] = state("");
  const [notice, setNotice] = state("");
  const submitting = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await api(
        "auth/profile",
        { displayName, organization },
        "PATCH",
      );
      setDisplayName(updated.displayName);
      setOrganization(updated.organization);
      onUpdated(updated);
      setNotice("Account settings saved.");
    } catch (e) {
      setError(e.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="panel">
      <h2>Account settings</h2>
      <form className="password-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Email address
            <input
              type="email"
              value={user.name}
              readOnly
              autoComplete="email"
            />
            <span className="help">
              {user.emailVerified ? "Verified email" : "Email not verified"} ·
              Email changes are not available.
            </span>
          </label>
          <label>
            Display name
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              autoComplete="name"
              maxLength={80}
              placeholder="Your name"
            />
          </label>
          <label>
            Organization (optional)
            <input
              value={organization}
              onChange={(e) => setOrganization(e.target.value)}
              autoComplete="organization"
              maxLength={120}
              placeholder="Organization name"
            />
          </label>
          {notice && (
            <p className="notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <button className="primary" type="submit">
            {busy ? "Saving…" : "Save changes"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
function ChangePassword({ onChanged }) {
  const [busy, setBusy] = state(false);
  const [error, setError] = state("");
  const submitting = useRef(false);
  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setError("");
    if (data.password !== data.confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (data.currentPassword === data.password) {
      setError("Choose a different new password.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const result = await api("auth/change-password", data);
      form.reset();
      onChanged(result.message);
    } catch (e) {
      form.reset();
      setError(e.message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="panel">
      <h2>Change password</h2>
      <p>After changing your password, sign in again on all devices.</p>
      <form onSubmit={submit} className="password-form">
        <fieldset disabled={busy}>
          <label>
            Current password
            <input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              minLength={10}
              maxLength={256}
              required
            />
          </label>
          <label>
            New password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={256}
              placeholder="At least 10 characters"
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={256}
              required
            />
          </label>
          {error && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          <button className="primary" type="submit">
            {busy ? "Updating…" : "Change password"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
function TeamSettings({ user, team, reload }) {
  const [memberId, setMember] = state("");
  const [label, setLabel] = state("Team workspace");
  const [role, setRole] = state("viewer");
  const [message, setMessage] = state("");
  const [busy, setBusy] = state(false);
  async function change(fn) {
    setBusy(true);
    setMessage("");
    try {
      await fn();
      await reload();
      setMessage("Team access updated.");
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="panel">
      <h2>Personal workspace sharing</h2>
      <p>
        Share your Relay account ID with a trusted workspace owner to receive
        team access.
      </p>
      <p>
        <code>{user.id}</code>
      </p>
      <p>
        Enter a teammate’s account ID to share your personal workspace. Viewers
        can monitor; analysts can also run local investigations. Only the owner
        can manage credentials and approve infrastructure changes.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          change(() =>
            api("team/members", { memberId: memberId.trim(), role, label }),
          );
        }}
      >
        <label>
          Teammate account ID
          <input
            required
            value={memberId}
            onChange={(e) => setMember(e.target.value)}
          />
        </label>
        <label>
          Workspace name
          <input
            required
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <RoleMenu value={role} onChange={setRole} disabled={busy} />
        <button className="primary" disabled={busy}>
          Grant / update access
        </button>
      </form>
      {message && <p role="status">{message}</p>}
      {team.members.map((m) => (
        <div className="row wrap" key={m.memberId}>
          <code>{m.memberId}</code>
          <span>{m.role}</span>
          <button
            disabled={busy}
            onClick={() =>
              change(() => api("team/members/" + m.memberId, null, "DELETE"))
            }
          >
            Revoke
          </button>
        </div>
      ))}
    </div>
  );
}

function Desk({
  user,
  onPasswordChanged,
  onProfileUpdated,
  theme,
  setTheme,
  onLogout,
}) {
  const location = useLocation(),
    navigate = useNavigate();
  const queryCache = useQueryClient();
  const [team, setTeam] = state({ members: [], shared: [] });
  const selectedWorkspace = workspaceSelection();
  const sharedWorkspace = !!selectedWorkspace && selectedWorkspace !== user.id;
  const reloadTeam = async () => setTeam(await api("team"));
  effect(() => {
    if (!user.demo && !window.relayPreview) reloadTeam().catch(() => {});
  }, [user.id]);
  const [data, set] = state({
      links: [],
      chat: [],
      actions: [],
      history: [],
      notifications: [],
      usage: {},
    }),
    [selected, pick] = state(""),
    [snap, update] = state({}),
    [error, fail] = state(""),
    [busy, wait] = state(false),
    [menu, toggle] = state(false),
    [collapsed, setCollapsed] = state(false),
    [mobile, setMobile] = state(
      () => window.matchMedia("(max-width: 990px)").matches,
    ),
    [edit, modal] = state(null),
    [filter, filterBy] = state(""),
    [notice, notify] = state(""),
    [loading, load] = state(true);
  const [initial, setInitial] = state(null),
    [live, trace] = state(null);
  const epoch = useRef(0);
  const navTrigger = useRef(null);
  const closeNav = useRef(null);
  effect(() => {
    const media = window.matchMedia("(max-width: 990px)");
    const resized = () => {
      setMobile(media.matches);
      toggle(false);
    };
    media.addEventListener("change", resized);
    return () => media.removeEventListener("change", resized);
  }, []);
  effect(() => {
    if (!menu) return;
    closeNav.current?.focus();
    const key = (e) => {
      if (e.key === "Escape") {
        toggle(false);
        navTrigger.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [menu]);
  const {
    links,
    chat,
    actions,
    history,
    usage,
    notifications = [],
    websites = [],
    websiteBackground = false,
    notificationEnabled,
  } = data;
  const requestedPage = pageFor(location.pathname);
  const page = allowedPage(
    requestedPage,
    sharedWorkspace,
    data.workspaceRole,
    user.demo,
  )
    ? requestedPage
    : "Overview";
  effect(() => {
    if (!loading && requestedPage !== page)
      navigate(dashboardPath(page, selectedWorkspace, offlinePreview), {
        replace: true,
      });
  }, [loading, requestedPage, page, navigate, selectedWorkspace]);
  const [thread, setThread] = state("main");
  const [websiteId, setWebsiteId] = state("");
  const [targetKind, setTargetKind] = state("website");
  const website = websites.find((w) => w.id === websiteId) || websites[0];
  const websitePages = [
    "Monitoring",
    "Incidents",
    "Deployments",
    "AI Assistant",
  ];
  const websiteView =
    Boolean(website) && (!links.length || targetKind === "website");

  const link = links.find((l) => l._id === selected) || links[0];
  async function refresh(full = true) {
    const seq = ++epoch.current;
    let d;
    try {
      d = await api("state");
    } catch (error) {
      if (sharedWorkspace && seq === epoch.current) {
        set({
          links: [],
          chat: [],
          actions: [],
          history: [],
          notifications: [],
          usage: {},
        });
        update({});
        queryCache.removeQueries({ queryKey: ["overview-metrics"] });
      }
      throw error;
    }
    if (seq !== epoch.current) return;
    set(d);
    if (full) {
      const pairs = await Promise.all(
        d.links.map(async (l) => {
          try {
            return [l._id, await api("links/" + l._id)];
          } catch (e) {
            return [l._id, { error: e.message }];
          }
        }),
      );
      if (seq === epoch.current) {
        update(Object.fromEntries(pairs));
        if (page === "Overview")
          void queryCache.invalidateQueries({ queryKey: ["overview-metrics"] });
      }
    }
    load(false);
  }
  async function work(fn, full = true) {
    wait(true);
    fail("");
    notify("");
    try {
      await fn();
    } catch (e) {
      fail(e.message);
    }
    try {
      await refresh(full);
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  effect(() => {
    refresh().catch((e) => {
      fail(e.message);
      load(false);
    });
  }, []);
  effect(() => {
    const timer = setInterval(() => {
      if (!busy && !document.hidden)
        refresh(
          [
            "Overview",
            "Integrations",
            "Infrastructure",
            "Monitoring",
            "Docker",
            "Kubernetes",
          ].includes(page),
        ).catch((e) => fail(e.message));
    }, 60000);
    return () => clearInterval(timer);
  }, [busy, page]);
  function nav(p) {
    if (p === "Monitoring") setInitial(null);
    trace(null);
    navigate(dashboardPath(p, selectedWorkspace, offlinePreview));
    toggle(false);
    fail("");
    notify("");
    filterBy("");
  }
  async function runWithTrace(path, body) {
    const runId = crypto.randomUUID();
    let finished = false;
    const poll = async () => {
      try {
        const v = await api("runs/" + runId);
        if (!finished) trace(v.trace);
      } catch {}
    };
    trace([]);
    const timer = window.relayPreview ? null : setInterval(poll, 450);
    try {
      const value = await api(path, { ...body, runId });
      trace(null);
      return value;
    } catch (e) {
      if (!window.relayPreview) await poll();
      throw e;
    } finally {
      finished = true;
      clearInterval(timer);
    }
  }
  function ask(
    l,
    q,
    assist = false,
    contextId,
    threadId = crypto.randomUUID(),
    includeIncidentMemory = false,
  ) {
    if (sharedWorkspace && (data.workspaceRole !== "analyst" || assist)) {
      notify("This workspace permits only local investigations for analysts.");
      return;
    }
    pick(l._id);
    setTargetKind("infrastructure");
    setThread(threadId);
    nav("AI Assistant");
    work(
      () =>
        runWithTrace("chat", {
          id: l._id,
          message: q,
          assist,
          contextId,
          includeIncidentMemory,
          thread: threadId,
        }),
      assist !== "answer",
    );
  }
  function review(a, decision) {
    if (sharedWorkspace) return;
    work(async () => {
      const result = await runWithTrace("actions/" + a._id, { decision });
      notify(result.text);
    });
  }
  function connect(e = {}) {
    if (sharedWorkspace) {
      notify("Only the workspace owner can manage connections.");
      return;
    }
    if (user.demo) {
      notify(
        window.relayPreview
          ? "This offline preview uses simulated connections. Run the full app to connect infrastructure."
          : "Sign out of the demo and create an account to connect your own resources.",
      );
      return;
    }
    fail("");
    modal(e);
  }
  const add =
    window.relayPreview || sharedWorkspace ? null : (
      <button className="primary" onClick={() => connect()}>
        <Plus />
        Connect
      </button>
    );
  const rows = links.flatMap((l) =>
    (snap[l._id]?.rows || []).map((r) => ({ ...r, l })),
  );
  const problems = rows.filter((r) => r.issue);
  const online = links.filter((l) => snap[l._id]?.rows);
  const approvals = actions.filter((a) => a.until > Date.now());
  function approval(a) {
    return (
      <div className="approval" key={a._id}>
        <small>
          {a.name} · expires {clock(a.until)}
        </small>
        <h3>{a.title}</h3>
        <p>
          {a.replicas
            ? "This changes capacity and may affect cost."
            : "Running requests may be interrupted."}{" "}
          {user.demo ? "Simulated change only." : ""}
        </p>
        <div className="row">
          <button
            className="primary"
            disabled={busy || a.status === "checking"}
            onClick={() => review(a, "approve")}
          >
            Approve and verify
          </button>
          <button disabled={busy} onClick={() => review(a, "reject")}>
            {a.status === "checking" ? "Cancel before dispatch" : "Reject"}
          </button>
        </div>
      </div>
    );
  }
  function activity(items) {
    return items.length ? (
      items.map((a) => (
        <div className="event" key={a._id}>
          <Clock />
          <div>
            <strong>{a.action}</strong>
            <p>
              {a.label} {a.detail ? " · " + a.detail : ""}
            </p>
          </div>
          <time>
            {new Date(a.time).toLocaleDateString()} · {clock(a.time)}
          </time>
        </div>
      ))
    ) : (
      <p>Checks and decisions will appear here.</p>
    );
  }
  const disconnected = (
    <div className="empty">
      <Cable />
      <h2>Connect your first environment</h2>
      <p>
        Connect Docker, Kubernetes, AWS or a hosting provider to see real
        resources.
        {websites.length > 0
          ? " Your public websites are monitored separately."
          : ""}
      </p>
      <div className="row wrap">
        {add}
        {!sharedWorkspace && !user.demo && (
          <button onClick={() => nav("Applications")}>
            {websites.length ? "View public websites" : "Add public website"}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <div className={"shell" + (collapsed ? " nav-collapsed" : "")}>
      {menu && (
        <div
          className="cover"
          onClick={() => {
            toggle(false);
            navTrigger.current?.focus();
          }}
        />
      )}
      <aside id="relay-sidebar" className={menu ? "shown" : ""}>
        <div className="sidebar-top">
          <Mark />
          <button
            ref={closeNav}
            className="sidebar-close"
            aria-label="Close navigation"
            onClick={() => {
              if (window.matchMedia("(max-width: 990px)").matches)
                toggle(false);
              else setCollapsed(true);
              navTrigger.current?.focus();
            }}
          >
            <X />
          </button>
        </div>
        <div className="workspace">
          <div className="avatar">
            {user.demo
              ? "D"
              : Array.from(user.displayName || user.name)[0].toUpperCase()}
          </div>
          <div>
            <b>
              {user.demo
                ? "Demo workspace"
                : sharedWorkspace
                  ? "Shared workspace"
                  : "My workspace"}
            </b>
            <span>
              {user.demo ? "Simulated data" : user.displayName || user.name}
            </span>
          </div>
        </div>
        {!user.demo && !window.relayPreview && (
          <WorkspaceMenu
            shared={team.shared}
            value={sharedWorkspace ? selectedWorkspace : ""}
            onChange={switchWorkspace}
          />
        )}
        <small>WORKSPACE</small>
        {names.map(([p, Icon]) => {
          if (!allowedPage(p, sharedWorkspace, data.workspaceRole, user.demo))
            return null;
          return (
            <button
              key={p}
              className={page === p ? "chosen" : ""}
              aria-current={page === p ? "page" : undefined}
              onClick={() => nav(p)}
            >
              <Icon />
              {p}
              {p === "Approvals" && approvals.length > 0 && (
                <em>{approvals.length}</em>
              )}
            </button>
          );
        })}
        <small>ENVIRONMENTS</small>
        {links.map((l) => (
          <button
            key={l._id}
            onClick={() => {
              nav("Infrastructure");
              filterBy(l._id);
              pick(l._id);
            }}
          >
            <i className={snap[l._id]?.rows ? "green" : "gray"} />
            <span>{l.name}</span>
          </button>
        ))}
        {!links.length && !sharedWorkspace && (
          <button onClick={() => connect()}>
            <Plus />
            Add connection
          </button>
        )}
        <div className="grow" />
        <div className="usage">
          <div className="row">
            <Activity />
            {usage.provider === "off" ? "Local analysis" : usage.provider}
          </div>
          <span>
            {usage.calls || 0} model calls · {usage.hits || 0} cached
          </span>
        </div>
        <button
          onClick={async () => {
            try {
              await api("logout", {});
              if (window.relayPreview) window.location.reload();
              else onLogout();
            } catch (e) {
              fail(e.message);
            }
          }}
        >
          <LogOut />
          {window.relayPreview
            ? "Reset demo"
            : user.demo
              ? "Exit demo"
              : "Sign out"}
        </button>
      </aside>
      <main>
        <header>
          <button
            ref={navTrigger}
            className="nav-toggle"
            aria-label="Toggle navigation"
            aria-controls="relay-sidebar"
            aria-expanded={mobile ? menu : !collapsed}
            onClick={() =>
              window.matchMedia("(max-width: 990px)").matches
                ? toggle(!menu)
                : setCollapsed(!collapsed)
            }
          >
            <Menu />
          </button>
          <span>
            {sharedWorkspace ? "Shared workspace" : "Personal workspace"}
          </span>
          <ChevronRight />
          {page}
          <div className="grow" />
          {user.demo && <span className="pill demo">Demo data</span>}
          {sharedWorkspace && (
            <span className="pill role-pill">
              {data.workspaceRole || "Shared"}
            </span>
          )}
          <ThemeMenu theme={theme} onTheme={setTheme} />
          <button
            className="plain"
            disabled={busy}
            title="Refresh"
            onClick={() => work(async () => {})}
          >
            <RefreshCw className={busy ? "spin" : ""} />
          </button>
        </header>
        <div className="content">
          <div className="row between top">
            <h1>{page}</h1>
            {page === "Overview" &&
              (!sharedWorkspace || data.workspaceRole === "analyst") && (
                <button className="primary" onClick={() => nav("AI Assistant")}>
                  <MessageSquareText />
                  Ask assistant
                </button>
              )}
            {page === "Integrations" && add}
          </div>
          {error && !edit && (
            <p className="err" role="alert">
              {error}
            </p>
          )}
          {notice && <p className="notice">{notice}</p>}
          {loading ? (
            <p>Loading workspace…</p>
          ) : (
            <>
              {page === "Applications" && (
                <Websites
                  links={links}
                  api={api}
                  onConnect={() => connect()}
                  onChanged={() => refresh(false)}
                />
              )}
              {websitePages.includes(page) && website && (
                <div className="website-target row wrap">
                  {links.length > 0 && (
                    <div
                      role="group"
                      aria-label="Monitoring target type"
                      className="row"
                    >
                      <button
                        className={websiteView ? "primary" : ""}
                        aria-pressed={websiteView}
                        onClick={() => setTargetKind("website")}
                      >
                        Public websites
                      </button>
                      <button
                        className={!websiteView ? "primary" : ""}
                        aria-pressed={!websiteView}
                        onClick={() => setTargetKind("infrastructure")}
                      >
                        Infrastructure resources
                      </button>
                    </div>
                  )}
                  {websiteView && (
                    <WebsiteSelector
                      websites={websites}
                      selected={website}
                      onSelect={setWebsiteId}
                    />
                  )}
                </div>
              )}
              {websitePages.includes(page) && websiteView && (
                <>
                  {page === "Monitoring" && (
                    <WebsiteMonitoring
                      key={website.id + ":" + website.generation}
                      website={website}
                      background={websiteBackground}
                      api={api}
                      refresh={() => refresh(false)}
                    />
                  )}
                  {page === "Incidents" && (
                    <WebsiteTimeline website={website} />
                  )}
                  {page === "AI Assistant" && (
                    <WebsiteAssistant
                      website={website}
                      onApplications={() => nav("Applications")}
                    />
                  )}
                  {page === "Deployments" && (
                    <WebsiteDeployments
                      key={website.id + ":" + website.generation}
                      website={website}
                      api={api}
                      refresh={() => refresh(false)}
                    />
                  )}
                </>
              )}
              {page === "Deployments" &&
                !websiteView &&
                links.some((l) => hostedKinds.includes(l.kind)) && (
                  <HostingDeployments
                    links={links.filter((l) => hostedKinds.includes(l.kind))}
                    api={api}
                  />
                )}
              {["Incidents", "Deployments"].includes(page) &&
                !websiteView &&
                (links.length ? (
                  <Incidents key={page} {...{ links, api }} view={page} />
                ) : (
                  disconnected
                ))}
              {page === "Onboarding" && (
                <Onboarding
                  onConnect={() => connect()}
                  onTeam={() => nav("Team")}
                  onSkip={() => nav("Overview")}
                />
              )}
              {page === "Overview" && (
                <Overview
                  {...{
                    links,
                    websites,
                    rows,
                    problems,
                    online,
                    snap,
                    api,
                    user,
                    sharedWorkspace,
                  }}
                  onConnect={() => connect()}
                  onTeam={() => nav("Team")}
                  onApplications={() => nav("Applications")}
                  onInfrastructure={() => nav("Infrastructure")}
                  onMonitor={(r) => {
                    setTargetKind("infrastructure");
                    nav("Monitoring");
                    setInitial({ link: r.l._id, id: r.id });
                  }}
                />
              )}
              {page === "Team" && !user.demo && (
                <TeamSettings user={user} team={team} reload={reloadTeam} />
              )}
              {page === "Monitoring" &&
                !websiteView &&
                (links.length ? (
                  <Monitoring {...{ links, snap, api, ask, initial }} />
                ) : (
                  disconnected
                ))}
              {["Docker", "Kubernetes"].includes(page) && (
                <Resources
                  key={page}
                  kind={page}
                  {...{ links, api, snap, ask, busy, connect }}
                  monitor={(l, r) => {
                    setTargetKind("infrastructure");
                    nav("Monitoring");
                    setInitial({ link: l._id, id: r.id });
                  }}
                />
              )}
              {page === "Infrastructure" &&
                (links.length ? (
                  <>
                    <div className="row subtitle">
                      <Radio /> {online.length} of {links.length} connected{" "}
                      <i /> {rows.length} resources <i /> {problems.length}{" "}
                      {problems.length === 1 ? "needs" : "need"} attention
                    </div>
                    <div className="cards">
                      {links.map((l) => {
                        const env = snap[l._id],
                          items = env?.rows || [],
                          bad = items.filter((r) => r.issue).length;
                        return (
                          <button
                            key={l._id}
                            className={
                              "card " + (filter === l._id ? "active" : "")
                            }
                            onClick={() =>
                              filterBy(filter === l._id ? "" : l._id)
                            }
                          >
                            <div className="row">
                              <Badge kind={l.kind} />
                              <div>
                                <b>{l.name}</b>
                                <div className="muted">{l.kind}</div>
                              </div>
                              <ArrowUpRight className="last" />
                            </div>
                            {env?.rows ? (
                              <>
                                <div className="row metric">
                                  <strong>{items.length}</strong>{" "}
                                  {l.kind === "Docker"
                                    ? "containers"
                                    : l.kind === "AWS"
                                      ? "EC2 instances"
                                      : hostedKinds.includes(l.kind)
                                        ? "hosted services"
                                        : "workloads"}
                                </div>
                                <div className="segments">
                                  {items.slice(0, 40).map((r) => (
                                    <div
                                      key={r.id}
                                      title={r.name}
                                      className={
                                        r.issue
                                          ? "bad"
                                          : /stopped|exited|terminated/i.test(
                                                r.state,
                                              )
                                            ? "idle"
                                            : ""
                                      }
                                    />
                                  ))}
                                </div>
                                <div className="row between caption">
                                  <span className={bad ? "warning" : ""}>
                                    {bad
                                      ? bad +
                                        (bad === 1
                                          ? " needs attention"
                                          : " need attention")
                                      : "No alerts"}
                                  </span>
                                  {clock(env.at)}
                                </div>
                              </>
                            ) : (
                              <p>
                                {env?.error ? "Connection failed" : "Checking…"}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="panel">
                      <div className="row between">
                        <h2>Needs attention</h2>
                        <span className="pill">{problems.length}</span>
                      </div>
                      {problems.length ? (
                        problems.map((r) => (
                          <div key={r.l._id + r.id} className="issue row">
                            <AlertTriangle />
                            <div>
                              <b>{r.name}</b>
                              <p>
                                {r.l.name} · {r.state} · {r.detail}
                              </p>
                            </div>
                            <button
                              className="last"
                              disabled={busy}
                              onClick={() => ask(r.l, "Investigate " + r.name)}
                            >
                              Investigate <ArrowRight />
                            </button>
                          </div>
                        ))
                      ) : (
                        <p>
                          {online.length === links.length
                            ? "No issues in the latest checks."
                            : "Some environments could not be checked."}
                        </p>
                      )}
                    </div>
                    <div className="panel resources">
                      <div className="row between">
                        <h2>Resources</h2>
                        <Dropdown
                          aria-label="Filter environments"
                          value={filter}
                          onChange={(e) => filterBy(e.target.value)}
                        >
                          <option value="">All environments</option>
                          {links.map((l) => (
                            <option value={l._id} key={l._id}>
                              {l.name}
                            </option>
                          ))}
                        </Dropdown>
                      </div>
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              {[
                                "Name",
                                "Type",
                                "Environment",
                                "State",
                                "Details",
                                "",
                              ].map((k) => (
                                <th key={k}>{k}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {rows
                              .filter((r) => !filter || r.l._id === filter)
                              .map((r) => (
                                <tr key={r.l._id + r.id}>
                                  <td>{r.name}</td>
                                  <td>{r.type}</td>
                                  <td>{r.l.name}</td>
                                  <td>
                                    <span
                                      className={
                                        "pill " + (r.issue ? "demo" : "")
                                      }
                                    >
                                      {r.state}
                                    </span>
                                  </td>
                                  <td>{r.detail}</td>
                                  <td>
                                    <button
                                      className="plain"
                                      disabled={busy}
                                      aria-label={"Inspect " + r.name}
                                      onClick={() =>
                                        ask(r.l, "Inspect " + r.name)
                                      }
                                    >
                                      <ArrowUpRight />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                ) : (
                  disconnected
                ))}
              {page === "AI Assistant" &&
                !websiteView &&
                (link ? (
                  <Assistant
                    {...{
                      links,
                      link,
                      thread,
                      setThread,
                      chat,
                      usage,
                      busy,
                      ask,
                      approval,
                      approvals,
                      live,
                    }}
                    select={(id) => {
                      trace(null);
                      pick(id);
                    }}
                    demo={user.demo}
                  />
                ) : (
                  disconnected
                ))}
              {page === "Integrations" &&
                (links.length
                  ? links.map((l) => (
                      <div className="panel" key={l._id}>
                        <div className="row">
                          <Badge kind={l.kind} />
                          <h2>{l.name}</h2>
                          <span className="last pill">{l.kind}</span>
                        </div>
                        <p>
                          {l.connection?.status &&
                            l.connection.status !== "unknown" && (
                              <span>
                                {hostedKinds.includes(l.kind)
                                  ? "Provider API status: "
                                  : "Background status: "}
                                {l.connection.status}
                                {l.connection.lastSeenAt
                                  ? " · Last seen " +
                                    new Date(
                                      l.connection.lastSeenAt,
                                    ).toLocaleString()
                                  : ""}{" "}
                                ·{" "}
                              </span>
                            )}
                          {snap[l._id]?.error ||
                            (snap[l._id]?.rows
                              ? "Connected · " +
                                snap[l._id].rows.length +
                                " resources"
                              : "Checking…")}{" "}
                          ·{" "}
                          {l.writable
                            ? "Changes require approval"
                            : "Read only"}
                        </p>
                        <div className="row wrap">
                          <button
                            disabled={busy}
                            onClick={() =>
                              work(async () => {
                                const r = await api("links/" + l._id);
                                notify(
                                  l.name +
                                    " responded with " +
                                    r.rows.length +
                                    " resources.",
                                );
                              }, false)
                            }
                          >
                            Test connection
                          </button>
                          {!user.demo && !sharedWorkspace && (
                            <>
                              {l.paired && l.kind === "Docker" && (
                                <DockerScope
                                  key={l._id}
                                  link={l}
                                  onSaved={() => refresh(true)}
                                />
                              )}
                              {!l.paired && (
                                <button onClick={() => connect(l)}>
                                  Replace credentials
                                </button>
                              )}
                              <button
                                className="danger"
                                onClick={() => {
                                  if (
                                    confirm(
                                      "Remove this connection? Existing history stays in your workspace.",
                                    )
                                  )
                                    work(() =>
                                      api("links/" + l._id, null, "DELETE"),
                                    );
                                }}
                              >
                                Disconnect
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))
                  : disconnected)}
              {page === "Approvals" && (
                <div className="panel">
                  {approvals.length ? (
                    approvals.map(approval)
                  ) : (
                    <div className="empty">
                      <ShieldCheck />
                      <h2>Nothing awaiting approval</h2>
                      <p>
                        Propose a container restart or a replica change in
                        Copilot. Requests expire after five minutes.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {page === "Activity" && (
                <div className="panel">{activity(history)}</div>
              )}
              {page === "Notifications" && (
                <>
                  {websites.length > 0 && (
                    <WebsiteNotifications
                      websites={websites}
                      enabled={notificationEnabled}
                      emailVerified={user.emailVerified}
                    />
                  )}
                  <div className="panel">
                    <h2>Incident email history</h2>
                    <p>
                      {notificationEnabled
                        ? "Recent incident and recovery emails. Sent means accepted by the mail server."
                        : "Incident email delivery is disabled for this workspace."}
                    </p>
                    {notifications.length ? (
                      notifications.map((n) => (
                        <div className="event" key={n._id}>
                          <Bell />
                          <div>
                            <strong>
                              {{
                                incident: "Incident detected",
                                recovery: "Recovery observed",
                                "connector-offline": "Connection unavailable",
                                "connector-online": "Connection restored",
                              }[n.event] || "Notification"}{" "}
                              · {n.kind}
                            </strong>
                            <p>
                              {websites.find((w) => w.reference === n.reference)
                                ?.name &&
                                websites.find(
                                  (w) => w.reference === n.reference,
                                ).name + " · "}
                              Reference: {n.reference} · {n.attempts} attempt
                              {n.attempts !== 1 ? "s" : ""}
                            </p>
                            <p>
                              {{
                                pending: "Pending",
                                sending: "Sending",
                                retrying: "Retry scheduled",
                                sent: "Sent",
                                failed: "Failed",
                                cancelled: "Cancelled",
                              }[n.status] || n.status}
                              {n.status === "retrying" && n.dueAt
                                ? " · Next try: " +
                                  new Date(n.dueAt).toLocaleString()
                                : ""}
                              {n.status === "failed"
                                ? " · Attempts exhausted"
                                : ""}
                              {n.status === "cancelled"
                                ? n.reason === "database-restored"
                                  ? " · Cancelled during database recovery"
                                  : " · Recipient or connection changed"
                                : ""}
                            </p>
                          </div>
                          <time>{new Date(n.createdAt).toLocaleString()}</time>
                        </div>
                      ))
                    ) : (
                      <div className="empty">
                        <Bell />
                        <h2>No incident emails yet</h2>
                        <p>
                          Delivery history appears when Relay detects an
                          incident or its recovery.
                        </p>
                      </div>
                    )}
                  </div>
                </>
              )}
              {page === "Settings" && (
                <>
                  {!user.demo && (
                    <AccountProfile user={user} onUpdated={onProfileUpdated} />
                  )}
                  {!user.demo && (
                    <ChangePassword onChanged={onPasswordChanged} />
                  )}

                  <div className="panel">
                    <h2>Model usage</h2>
                    <p>Model provider · {usage.provider}</p>
                    <p>
                      {usage.calls} of {usage.limit} calls this server session ·{" "}
                      {usage.hits} cache hits
                    </p>
                    <p>
                      {usage.inputTokens} input tokens · {usage.outputTokens}{" "}
                      output tokens · {usage.unreported} unreported
                    </p>
                    <p>
                      Local checks use no model tokens. Server settings control
                      provider access. Cloud explanations require a separate
                      confirmation.
                    </p>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </main>
      {edit && (
        <Connect
          user={user}
          busy={busy}
          err={error}
          edit={edit}
          close={() => {
            modal(null);
            fail("");
          }}
          save={(payload) =>
            work(async () => {
              await api("links", payload);
              modal(null);
              notify("Connection verified and saved.");
            })
          }
        />
      )}
    </div>
  );
}
const initialAccountLink = parseAccountLink(window.location.hash);
const oldRoute = !offlinePreview && legacyRoute(window.location.hash);
if (initialAccountLink || oldRoute) {
  // Old bookmarked hash routes keep their workspace query. Email secrets are
  // read once and removed before mounting the router, never sent in a path.
  const url = routeUrl(
    new URL(window.location.href),
    initialAccountLink ? "/" + initialAccountLink.action : oldRoute,
    offlinePreview,
  );
  if (initialAccountLink) url.searchParams.delete("workspace");
  window.history.replaceState(null, "", url);
}
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
function App() {
  const [theme, setTheme] = useRelayTheme();
  const [loginNotice, setLoginNotice] = state("");
  const [accountLink, setAccountLink] = state(initialAccountLink);
  const postLoginRoute = useRef("/app/overview");
  const location = useLocation(),
    navigate = useNavigate(),
    cache = useQueryClient();
  const sessionQuery = useQuery({
    queryKey: ["session"],
    queryFn: () => api("session"),
    staleTime: Infinity,
  });
  const session = sessionQuery.data;
  const path = location.pathname;
  effect(() => {
    if (path.startsWith("/app")) postLoginRoute.current = "/app/overview";
  }, [path]);
  const authModes = [
    "login",
    "register",
    "forgot",
    "resend",
    "reset",
    "verify",
  ];
  const mode = path.slice(1);
  function updateUser(user) {
    cache.setQueryData(["session"], (prev) => ({ ...prev, user }));
  }
  function clearWorkspace() {
    const url = new URL(window.location.href);
    if (url.searchParams.has("workspace")) {
      url.searchParams.delete("workspace");
      window.history.replaceState(window.history.state, "", url);
    }
    cache.removeQueries({ predicate: (q) => q.queryKey[0] !== "session" });
  }
  if (sessionQuery.isPending)
    return (
      <div className="app-loading" role="status">
        Loading Relay…
      </div>
    );
  if (sessionQuery.isError)
    return (
      <div className="app-loading" role="alert">
        Unable to connect to Relay.{" "}
        <button onClick={() => sessionQuery.refetch()}>Retry</button>
      </div>
    );
  if (
    accountLink &&
    path !== "/" + accountLink.action &&
    !authModes.includes(mode)
  )
    return <Navigate to={"/" + accountLink.action} replace />;
  if (
    session.user &&
    !accountLink &&
    (path === "/" || authModes.includes(mode))
  )
    return (
      <Navigate
        to={dashboardPath(
          pageFor(postLoginRoute.current),
          workspaceSelection(),
          offlinePreview,
        )}
        replace
      />
    );
  if (path.startsWith("/app") && !accountLink) {
    if (!session.user) return <Navigate to="/login" replace />;
    return (
      <Desk
        key={session.user.id || "preview"}
        user={session.user}
        theme={theme}
        setTheme={setTheme}
        onProfileUpdated={updateUser}
        onPasswordChanged={(message) => {
          clearWorkspace();
          setLoginNotice(message);
          updateUser(null);
          navigate("/login", { replace: true });
        }}
        onLogout={() => {
          // Replace the authenticated URL before reloading. A document
          // boundary discards all tenant-scoped state and in-flight UI work,
          // and avoids the router's authenticated/anonymous redirect race.
          const url = new URL(window.location.href);
          url.searchParams.delete("workspace");
          window.history.replaceState(
            null,
            "",
            routeUrl(url, "/", offlinePreview),
          );
          window.location.reload();
        }}
      />
    );
  }
  const auth = authModes.includes(mode);
  return (
    <div className="public-site">
      <Header theme={theme} onTheme={setTheme} />
      {auth ? (
        <Auth
          key={mode}
          mode={mode}
          session={session}
          accountLink={accountLink}
          notice={loginNotice}
          onNotice={setLoginNotice}
          onAccountLinkDone={() => {
            setAccountLink(null);
            clearWorkspace();
            updateUser(null);
          }}
          onLogin={(user, registered) => {
            clearWorkspace();
            setLoginNotice("");
            setAccountLink(null);
            // Let the authenticated-route redirect own navigation. Updating the
            // session cache and navigating independently can race on registration.
            postLoginRoute.current = registered
              ? "/app/onboarding"
              : "/app/overview";
            updateUser(user);
          }}
        />
      ) : path === "/demo" ? (
        <ProductDemo />
      ) : (
        <Landing />
      )}
      <Footer />
    </div>
  );
}
const Router = offlinePreview ? HashRouter : BrowserRouter;
createRoot(document.getElementById("root")).render(
  <QueryClientProvider client={queryClient}>
    <Router>
      <App />
    </Router>
  </QueryClientProvider>,
);
