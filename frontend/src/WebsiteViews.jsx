import Dropdown from "./Dropdown";
import React, { useEffect, useState } from "react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  ResponsiveContainer,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

const time = (at) => (at ? new Date(at).toLocaleString() : "Not checked yet");
const status = (w) => (w.blocked ? "Blocked by policy" : w.health);
const observed = (w) => (w.uptime == null ? "—" : w.uptime.toFixed(1) + "%");
const response = (w) => (w.status == null ? "—" : "HTTP " + w.status);
const latency = (w) => (w.latency == null ? "—" : w.latency + " ms");

export function WebsiteSummary({ websites, onApplications }) {
  if (!websites.length) return null;
  return (
    <section className="panel overview-resources website-section">
      <div className="row between wrap">
        <h2>Public websites</h2>
        <button onClick={onApplications}>Manage applications</button>
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Application</th>
              <th>Health</th>
              <th>Observed success</th>
              <th>Last response</th>
              <th>Latency</th>
            </tr>
          </thead>
          <tbody>
            {websites.map((w) => (
              <tr key={w.id}>
                <td>{w.name}</td>
                <td>{status(w)}</td>
                <td>{observed(w)}</td>
                <td>{response(w)}</td>
                <td>{latency(w)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">
        Success rate reflects retained, non-blocked checks, not continuous
        uptime.
      </p>
    </section>
  );
}

export function WebsiteSelector({ websites, selected, onSelect }) {
  return (
    <label>
      Public website{" "}
      <Dropdown
        aria-label="Public website"
        value={selected.id}
        onChange={(e) => onSelect(e.target.value)}
      >
        {websites.map((w) => (
          <option value={w.id} key={w.id}>
            {w.name}
          </option>
        ))}
      </Dropdown>
    </label>
  );
}

export function WebsiteMonitoring({
  website: w,
  background = false,
  api,
  refresh,
}) {
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const check = async () => {
    setBusy(true);
    setError("");
    try {
      await api("websites/" + encodeURIComponent(w.id) + "/check", {
        generation: w.generation,
      });
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setNow(Date.now());
      setBusy(false);
    }
  };
  const samples = w.samples || [];
  const points = samples
    .filter((s) => Number.isFinite(s.at))
    .map((s) => ({
      at: s.at,
      latency: s.ok !== null && Number.isFinite(s.latency) ? s.latency : null,
    }));
  const count = points.filter((p) => p.latency !== null).length;
  return (
    <section className="panel website-section">
      <div className="row between wrap">
        <h2>{w.name} · HTTP monitoring</h2>
        {api && (
          <button disabled={busy || w.nextAt > now} onClick={check}>
            {busy
              ? "Checking…"
              : w.nextAt > now
                ? "Check cooldown"
                : "Check now"}
          </button>
        )}
      </div>
      <p className="muted">
        {background
          ? "Background monitoring enabled while Relay is running."
          : "Manual checks only."}
      </p>
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      <p>
        {w.url} · {status(w)} · Last check: {time(w.checkedAt)}
      </p>
      <div className="website-metrics">
        <div>
          <small>Observed success</small>
          <strong>{observed(w)}</strong>
        </div>
        <div>
          <small>Last response</small>
          <strong>{response(w)}</strong>
        </div>
        <div>
          <small>Latency</small>
          <strong>{latency(w)}</strong>
        </div>
      </div>
      <h3>Response time history</h3>
      {count ? (
        <div className="overview-chart-plot">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={points}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="hsl(var(--border))"
                strokeDasharray="3 3"
              />
              <XAxis
                dataKey="at"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(v) =>
                  new Date(v).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                }
                minTickGap={40}
              />
              <YAxis unit=" ms" domain={[0, "auto"]} width={65} />
              <Tooltip
                labelFormatter={time}
                formatter={(v) => [v + " ms", "Latency"]}
                contentStyle={{
                  background: "hsl(var(--card))",
                  color: "hsl(var(--foreground))",
                  border: "1px solid hsl(var(--border))",
                }}
              />
              <Area
                type="linear"
                dataKey="latency"
                stroke="hsl(var(--foreground))"
                fill="hsl(var(--foreground)/0.08)"
                connectNulls={false}
                isAnimationActive={false}
                dot={count === 1}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p>No response-time measurements yet.</p>
      )}
      <h3>Recent checks</h3>
      {samples.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Result</th>
                <th>HTTP status</th>
                <th>Latency</th>
              </tr>
            </thead>
            <tbody>
              {samples
                .slice(-20)
                .reverse()
                .map((s, i) => (
                  <tr key={s.at + ":" + i}>
                    <td>{time(s.at)}</td>
                    <td>
                      {s.ok === null
                        ? "Blocked"
                        : s.ok
                          ? "Succeeded"
                          : "Failed"}
                    </td>
                    <td>{response(s)}</td>
                    <td>{latency(s)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No checks recorded.</p>
      )}
      <p className="muted">
        Only recorded HTTPS checks are shown. No CPU, memory or internal logs
        are available from a URL.
      </p>
    </section>
  );
}

export function WebsiteTimeline({ website: w }) {
  const events = [
    ...(w.events || []).map((e) => ({
      ...e,
      label:
        e.kind === "incident"
          ? "Website failure confirmed"
          : "Website recovery confirmed",
    })),
    ...(w.github?.events || []),
  ].sort((a, b) => b.at - a.at);
  return (
    <section className="incident-panel website-section">
      <h2>{w.name} · Website timeline</h2>
      {events.length ? (
        <div className="incident-events">
          {events.map((e, i) => (
            <article key={e.id || e.at + ":" + i}>
              <strong>{e.label}</strong>
              <p>{time(e.at)}</p>
              {e.sha && <code>{e.sha.slice(0, 12)}</code>}
              {e.correlation && (
                <p>
                  Deployment {e.correlation.sha.slice(0, 12)} preceded this
                  observation by {e.correlation.minutes} min. Temporal
                  association, not proof of cause.
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p>No confirmed website incidents or imported deployments yet.</p>
      )}
    </section>
  );
}

export function websiteDiagnosis(w) {
  const last = (w.samples || []).at(-1);
  if (w.blocked || last?.ok === null)
    return "The latest check was blocked by Relay's security policy. Check the approved hostname and DNS configuration. This is not evidence of an outage.";
  if (!last)
    return "No health checks have been recorded. Run Check now on the Applications page to collect evidence.";
  if (!last.ok)
    return (
      (w.health === "failed"
        ? "A website failure has been confirmed. "
        : "The latest check failed; a failure transition is not yet confirmed. ") +
      (last.status != null
        ? "The endpoint returned HTTP " + last.status + ". "
        : "No HTTP response was recorded. DNS, TLS, connectivity or a timeout may be involved. ") +
      "Check the deployment provider, application logs and health endpoint. The underlying cause cannot be established from a URL check alone."
    );
  return (
    (w.health === "failed"
      ? "The latest check succeeded, but recovery is not yet confirmed. "
      : w.health === "healthy"
        ? "The website is confirmed healthy. "
        : "The latest check succeeded; health is not yet confirmed. ") +
    "HTTP " +
    last.status +
    (last.latency != null ? " in " + last.latency + " ms." : ".") +
    " This observation does not establish that every application function is healthy."
  );
}
export function WebsiteAssistant({ website: w, onApplications }) {
  return (
    <section className="panel website-section">
      <div className="row between wrap">
        <h2>{w.name} · Local website diagnostics</h2>
        <span className="pill">AI-independent · Read-only</span>
      </div>
      <p>{websiteDiagnosis(w)}</p>
      <p className="muted">
        Evidence: {time(w.checkedAt)} · {response(w)} · {latency(w)} ·{" "}
        {(w.samples || []).length} retained checks.
      </p>
      <button onClick={onApplications}>Manage checks</button>
      <p>
        External AI chat and remediation are not available for URL-only targets.
        No data is sent to a model.
      </p>
    </section>
  );
}

export function WebsiteDeployments({ website: w, api, refresh }) {
  const [repo, setRepo] = useState(w.github?.repo || "");
  const [environment, setEnvironment] = useState(
    w.github?.environment || "production",
  );
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = "websites/" + encodeURIComponent(w.id) + "/github";
  const work = async (body, method) => {
    setBusy(true);
    setError("");
    setToken("");
    try {
      await api(path, { ...body, generation: w.generation }, method);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="incident-panel website-section">
      <h2>{w.name} · GitHub deployments</h2>
      <p>
        Import deployments reported successful by GitHub for this repository and
        environment. A website URL alone cannot report deployments.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void work({ repo, environment, token: token || undefined }, "POST");
        }}
      >
        <label>
          Website repository
          <input
            required
            value={repo}
            placeholder="owner/repository"
            onChange={(e) => setRepo(e.target.value)}
          />
        </label>
        <label>
          Website deployment environment
          <input
            required
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          />
        </label>
        <label>
          Read-only token (private repositories)
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
        <button disabled={busy}>Import website deployments</button>
      </form>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {w.github && (
        <>
          <p>Last import: {time(w.github.syncedAt)}</p>
          <button disabled={busy} onClick={() => work({}, "DELETE")}>
            Remove website import
          </button>
        </>
      )}
      <WebsiteTimeline website={w} />
    </section>
  );
}

export function WebsiteNotifications({ websites, enabled, emailVerified }) {
  const events = websites
    .flatMap((w) =>
      (w.events || []).map((e) => ({ ...e, name: w.name, ref: w.reference })),
    )
    .sort((a, b) => b.at - a.at);
  return (
    <section className="panel website-section">
      <h2>Website incident observations</h2>
      <p>
        {enabled && emailVerified
          ? "Confirmed failures and recoveries are eligible for email alerts. Delivery status is shown separately."
          : "Email alerts require enabled delivery and a verified owner email. Website observations are still recorded."}
      </p>
      {events.length ? (
        <div className="incident-events">
          {events.map((e, i) => (
            <article key={e.ref + ":" + e.at + ":" + i}>
              <strong>
                {e.name} ·{" "}
                {e.kind === "incident"
                  ? "Failure confirmed"
                  : "Recovery confirmed"}
              </strong>
              <p>
                {time(e.at)} · Reference: {e.ref}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <p>No confirmed website incidents or recoveries yet.</p>
      )}
    </section>
  );
}
