import { Monitoring, Resources } from "./Operations";
import Assistant from "./Assistant";
import Incidents from "./Incidents";
import React, { useState as state, useEffect as effect, useRef } from "react";
import { createRoot } from "react-dom/client";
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
const workspaceSelection = () =>
  new URLSearchParams(location.search).get("workspace") || "";
function switchWorkspace(id) {
  const url = new URL(location.href);
  if (id) url.searchParams.set("workspace", id);
  else url.searchParams.delete("workspace");
  location.assign(url);
}
async function api(path, data, method) {
  if (window.relayPreview) return window.relayPreview(path, data, method);
  try {
    const res = await fetch("/api/" + path, {
      signal: AbortSignal.timeout(90000),
      method: method || (data ? "POST" : "GET"),
      headers: {
        "X-Copilot": "web",
        "Content-Type": "application/json",
        ...(workspaceSelection()
          ? { "X-Relay-Workspace": workspaceSelection() }
          : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
    const result = await res.json();
    if (!res.ok) {
      if (res.status === 401 && path.indexOf("/login") < 0) location.reload();
      throw Error(result.error || "Try again in a moment.");
    }
    return result;
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError")
      throw Error("Request timed out. Refresh state before retrying a change.");
    throw error;
  }
}
const names = [
  "Overview",
  "AI Assistant",
  "Monitoring",
  "Incidents",
  "Docker",
  "Kubernetes",
  "Connections",
  "Approvals",
  "Activity",
  "Notifications",
  "Settings",
];
const icons = [
  LayoutGrid,
  MessageSquareText,
  Activity,
  Clock,
  Container,
  Boxes,
  Cable,
  ListChecks,
  History,
  Bell,
  Settings2,
];
const clock = (n) =>
  new Date(n).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
const kinds = ["Docker", "Kubernetes", "AWS"];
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
function Network() {
  return (
    <svg viewBox="0 0 440 280" className="network" aria-hidden="true">
      <defs>
        <pattern id="grid" width="44" height="24" patternUnits="userSpaceOnUse">
          <path
            d="M0 12L22 0 44 12 22 24Z"
            stroke="#b6e8ce"
            strokeOpacity=".12"
            fill="none"
          />
        </pattern>
      </defs>
      <rect width="440" height="280" fill="url(#grid)" />
      <g stroke="#9df4c9" fill="none" strokeWidth="1.5">
        <path d="M0 156l88-48 132 72 132-72 88 48M220 180v96m-132-168V48m264 60V48" />
        <circle cx="220" cy="252" r="5" fill="#a0ffce" />
      </g>
      {[
        [88, 96, 0],
        [352, 96, 0],
        [220, 176, 1],
      ].map(([x, y, b]) => (
        <g
          key={x}
          transform={
            "translate(" + x + " " + y + ") scale(" + (b ? 1.5 : 1) + ")"
          }
        >
          {[0, -16, -32].map((d, i) => (
            <g
              key={i}
              transform={"translate(0 " + d + ")"}
              stroke="#97e5bd"
              strokeLinejoin="round"
            >
              <path d="M-46 0L0 25 46 0v13L0 38l-46-25Z" fill="#153d37" />
              <path d="M0 25v13l46-25V0Z" fill="#245549" />
              <path
                d="M-46 0L0-25 46 0 0 25Z"
                fill={i === 2 && b ? "#a3f5cb" : "#2a6251"}
              />
              <path d="M-38 9l8 4" strokeWidth="3" />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
function Login({
  session,
  onLogin,
  accountLink,
  onAccountLinkDone,
  initialNotice,
}) {
  const [mode, set] = state(accountLink?.action || "login"),
    [err, error] = state(""),
    [notice, setNotice] = state(initialNotice || ""),
    [busy, wait] = state(false);
  const linkMode = mode === "reset" || mode === "verify";
  const requestMode = mode === "forgot" || mode === "resend";
  function switchMode(next) {
    set(next);
    error("");
    setNotice("");
  }
  async function submit(action, data) {
    wait(true);
    error("");
    try {
      const route =
        {
          forgot: "forgot-password",
          resend: "resend-verification",
          reset: "reset-password",
          verify: "verify-email",
        }[action] || action;
      if (linkMode) data.token = accountLink?.token;
      const result = await api("auth/" + route, data);
      if (result.pending || result.message) {
        if (linkMode) onAccountLinkDone();
        if (linkMode || result.pending) set("login");
        setNotice(result.message);
      } else onLogin(result);
    } catch (e) {
      error(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="login">
      <div className="pitch">
        <Mark />
        <div>
          <small>INFRASTRUCTURE OPERATIONS</small>
          <h1>
            One place to ask
            <br />
            what went wrong.
          </h1>
          <p>
            Follow the evidence across your containers, clusters and cloud.
            Review every change before it runs.
          </p>
        </div>
        <Network />
        <div className="row">
          Docker <i /> Kubernetes <i /> AWS
        </div>
      </div>
      <main>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit(mode, Object.fromEntries(new FormData(e.target)));
          }}
        >
          <div className="onlymobile">
            <Mark />
          </div>
          <h1>
            {
              {
                login: "Welcome back",
                register: "Create your workspace",
                forgot: "Reset your password",
                resend: "Verify your email",
                reset: "Choose a new password",
                verify: "Complete your account verification",
              }[mode]
            }
          </h1>
          <p>
            {
              {
                login: "Sign in to your infrastructure workspace.",
                register: "Start by connecting one environment.",
                forgot:
                  "We’ll send a reset link to your verified account email.",
                resend: "Request a new verification link.",
                reset: "Choose a password for your Relay account.",
                verify:
                  "Choose your password to confirm ownership of this email.",
              }[mode]
            }
          </p>
          {!linkMode && (
            <label>
              Email
              <input
                key={mode + "email"}
                type="email"
                required
                name="email"
                autoComplete="email"
                placeholder="you@company.com"
              />
            </label>
          )}
          {!requestMode && (
            <label>
              {linkMode ? "New password" : "Password"}
              <input
                key={mode + "password"}
                name="password"
                type="password"
                minLength="10"
                maxLength="256"
                required
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                placeholder="At least 10 characters"
              />
            </label>
          )}
          {linkMode && (
            <label>
              Confirm new password
              <input
                name="confirmPassword"
                type="password"
                minLength="10"
                maxLength="256"
                required
                autoComplete="new-password"
              />
            </label>
          )}
          {mode === "verify" && (
            <label>
              Existing password (only if you previously used this workspace)
              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                maxLength="256"
              />
            </label>
          )}
          {session.invite && mode === "register" && (
            <label>
              Invitation code
              <input name="invite" required />
            </label>
          )}
          {requestMode && !session.emailEnabled && (
            <p className="err">
              Email delivery is not configured on this server.
            </p>
          )}
          <button
            disabled={busy || (requestMode && !session.emailEnabled)}
            className="primary"
          >
            {
              {
                login: "Sign in",
                register: "Create account",
                forgot: "Send reset link",
                resend: "Send verification link",
                reset: "Update password",
                verify: "Verify and set password",
              }[mode]
            }{" "}
            <ArrowRight />
          </button>
          {session.demo && mode === "login" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => submit("demo", {})}
            >
              Explore demo workspace
            </button>
          )}
          {notice && <p role="status">{notice}</p>}
          {err && (
            <div role="alert" className="err">
              {err}
            </div>
          )}
          {mode === "login" ? (
            <>
              <button
                type="button"
                className="plain"
                onClick={() => switchMode("forgot")}
              >
                Forgot password?
              </button>
              {session.emailEnabled && (
                <button
                  type="button"
                  className="plain"
                  onClick={() => switchMode("resend")}
                >
                  Resend verification email
                </button>
              )}
              <button
                className="plain"
                type="button"
                onClick={() => switchMode("register")}
              >
                New here? Create an account
              </button>
            </>
          ) : (
            <button
              className="plain"
              type="button"
              onClick={() => switchMode("login")}
            >
              Back to sign in
            </button>
          )}
        </form>
      </main>
    </div>
  );
}
const fields = {
  Docker: ["endpoint", "ca", "cert", "key"],
  Kubernetes: ["endpoint", "namespace", "token", "ca"],
  AWS: ["region", "roleArn"],
};
const labels = {
  endpoint: "HTTPS endpoint",
  ca: "CA certificate (PEM)",
  cert: "Client certificate (PEM)",
  key: "Client private key (PEM)",
  token: "Scoped bearer token",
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
  const paired = !direct && kind === "Docker" && !edit._id;
  const specialized = kind === "AWS" || (!direct && kind !== "Docker");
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
              const result = await api("docker/pair", { name });
              setCode(result.code);
              return;
            }
            if (specialized)
              credentials.mode = kind === "AWS" ? "role" : "serviceAccount";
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
            setKeyError(
              paired ? error.message : "Could not read the private key file.",
            );
          } finally {
            setReading(false);
          }
        }}
      >
        <div className="row between">
          <h2>{edit._id ? "Replace credentials" : "Connect infrastructure"}</h2>
          <button type="button" className="plain" onClick={close}>
            <X />
          </button>
        </div>
        {!edit._id && (
          <div className="row types">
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
        {kind !== "AWS" && (!edit._id || kind !== "Docker") && (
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
        {paired ? (
          <p>
            Run <code>node backend/connector/docker.js</code> on your local
            Docker host. Enter the one-time code there within five minutes. Only
            pair with your own host.
          </p>
        ) : specialized ? (
          kind === "AWS" ? (
            <p>
              Use a read-only IAM role. Your external ID is{" "}
              <code>{user.id}</code>. The administrator must allow this role for
              your account. Permanent access keys are not accepted.
            </p>
          ) : (
            <p>
              Use a temporary relay-reader token for this namespace. Replace it
              before expiry.
            </p>
          )
        ) : (
          <p>Use approved endpoints and scoped credentials.</p>
        )}
        {paired && code && (
          <div>
            <code style={{ overflowWrap: "anywhere" }}>{code}</code>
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
                  required={f !== "sessionToken"}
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
      <h2>Team access</h2>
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
        <label>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="viewer">Viewer</option>
            <option value="analyst">Analyst</option>
          </select>
        </label>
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

function Desk({ user, onPasswordChanged, onProfileUpdated }) {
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
    [page, go] = state("Overview"),
    [selected, pick] = state(""),
    [snap, update] = state({}),
    [error, fail] = state(""),
    [busy, wait] = state(false),
    [menu, toggle] = state(false),
    [edit, modal] = state(null),
    [filter, filterBy] = state(""),
    [notice, notify] = state(""),
    [loading, load] = state(true);
  const [initial, setInitial] = state(null),
    [live, trace] = state(null);
  const epoch = useRef(0);
  const {
    links,
    chat,
    actions,
    history,
    usage,
    notifications = [],
    notificationEnabled,
  } = data;
  const [thread, setThread] = state("main");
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
      if (seq === epoch.current) update(Object.fromEntries(pairs));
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
            "Connections",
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
    go(p);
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
        Choose Docker, Kubernetes or AWS to see live resources and ask
        questions.
      </p>
      {add}
    </div>
  );
  return (
    <div className="shell">
      {menu && <div className="cover" onClick={() => toggle(false)} />}
      <aside className={menu ? "shown" : ""}>
        <Mark />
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
          <select
            aria-label="Choose workspace"
            value={sharedWorkspace ? selectedWorkspace : ""}
            onChange={(e) => switchWorkspace(e.target.value)}
          >
            <option value="">My workspace</option>
            {sharedWorkspace &&
              !team.shared.some((m) => m.owner === selectedWorkspace) && (
                <option value={selectedWorkspace}>Shared workspace</option>
              )}
            {team.shared.map((m) => (
              <option key={m.owner} value={m.owner}>
                {m.label} · {m.role}
              </option>
            ))}
          </select>
        )}
        <small>WORKSPACE</small>
        {names.map((p, i) => {
          if (
            sharedWorkspace &&
            (p === "Approvals" ||
              p === "Incidents" ||
              (p === "AI Assistant" && data.workspaceRole !== "analyst"))
          )
            return null;
          if (user.demo && p === "Incidents") return null;
          const Icon = icons[i];
          return (
            <button
              key={p}
              className={page === p ? "chosen" : ""}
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
              nav("Overview");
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
            await api("logout", {});
            location.reload();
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
          <button className="onlymobile" onClick={() => toggle(true)}>
            <Menu />
          </button>
          <span>Workspace</span>
          <ChevronRight />
          {page}
          <div className="grow" />
          {user.demo && <span className="pill demo">Demo data</span>}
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
            <h1>{page === "Overview" ? "Infrastructure" : page}</h1>
            {page === "Overview" &&
              (!sharedWorkspace || data.workspaceRole === "analyst") && (
                <button className="primary" onClick={() => nav("AI Assistant")}>
                  <MessageSquareText />
                  Ask assistant
                </button>
              )}
            {page === "Connections" && add}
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
              {page === "Incidents" && <Incidents {...{ links, api }} />}
              {page === "Monitoring" &&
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
                    nav("Monitoring");
                    setInitial({ link: l._id, id: r.id });
                  }}
                />
              )}
              {page === "Overview" &&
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
                        <select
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
                        </select>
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
              {page === "Connections" &&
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
                                Background status: {l.connection.status}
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
                              <button onClick={() => connect(l)}>
                                Replace credentials
                              </button>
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
                        Delivery history appears when Relay detects an incident
                        or its recovery.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {page === "Settings" && (
                <>
                  {!user.demo && (
                    <AccountProfile user={user} onUpdated={onProfileUpdated} />
                  )}
                  {!user.demo && (
                    <ChangePassword onChanged={onPasswordChanged} />
                  )}
                  {!user.demo && !window.relayPreview && (
                    <TeamSettings user={user} team={team} reload={reloadTeam} />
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
function App() {
  const [session, set] = state(null);
  const [loginNotice, setLoginNotice] = state("");
  const [accountLink, setAccountLink] = state(() => {
    const match = location.hash.match(/^#(reset|verify)=([a-f0-9]{64})$/);
    return match ? { action: match[1], token: match[2] } : null;
  });
  effect(() => {
    if (accountLink)
      history.replaceState(null, "", location.pathname + location.search);
    api("session")
      .then(set)
      .catch(() => set({ failed: true }));
  }, []);
  if (!session) return null;
  if (session.failed)
    return (
      <p>Unable to open the workspace. Check the application URL and reload.</p>
    );
  return session.user && !accountLink ? (
    <Desk
      user={session.user}
      onProfileUpdated={(user) =>
        set((prev) => (prev.user?.id === user.id ? { ...prev, user } : prev))
      }
      onPasswordChanged={(message) => {
        setLoginNotice(message);
        set((prev) => ({ ...prev, user: null }));
      }}
    />
  ) : (
    <Login
      session={session}
      initialNotice={loginNotice}
      accountLink={accountLink}
      onAccountLinkDone={() => {
        setAccountLink(null);
        set({ ...session, user: null });
      }}
      onLogin={(user) => {
        setLoginNotice("");
        setAccountLink(null);
        set({ ...session, user });
      }}
    />
  );
}
createRoot(document.getElementById("root")).render(<App />);
