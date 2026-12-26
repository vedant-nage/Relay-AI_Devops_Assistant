import Dropdown from "./Dropdown";
import React, { useEffect, useState } from "react";

export default function Incidents({ links, api, view = "Incidents" }) {
  const [id, setId] = useState(links[0]?._id || "");
  const [data, setData] = useState(null);
  const [repo, setRepo] = useState(""),
    [environment, setEnvironment] = useState("production");
  const [token, setToken] = useState(""),
    [url, setUrl] = useState("");
  const [query, setQuery] = useState(""),
    [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selectedId = links.some((l) => l._id === id) ? id : links[0]?._id || "";
  const path = "incidents/" + encodeURIComponent(selectedId);
  const showGitHub = view === "Deployments";
  const showHealth = view === "Applications";
  const showTimeline = view === "Incidents" || view === "Deployments";
  useEffect(() => {
    let active = true;
    setData(null);
    setResults(null);
    setToken("");
    setError("");
    if (selectedId)
      api(path)
        .then((d) => {
          if (!active) return;
          setData(d);
          setRepo(d.github?.repo || "");
          setEnvironment(d.github?.environment || "production");
          setUrl(d.monitor?.url || "");
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    return () => {
      active = false;
    };
  }, [selectedId]);
  async function work(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const refresh = async () => setData(await api(path));
  const action = (suffix, body, method) =>
    work(async () => {
      await api(path + suffix, body, method);
      await refresh();
    });
  function renderEvents(events) {
    return events.length ? (
      <div className="incident-events">
        {events.map((e) => (
          <article key={e.id}>
            <strong>{e.label}</strong>
            <div>
              {new Date(e.at).toLocaleString()}
              {e.resource ? " · Resource " + e.resource : ""}
            </div>
            {e.sha && <code>{e.sha.slice(0, 12)}</code>}
            {e.signals?.length > 0 && <div>{e.signals.join(" · ")}</div>}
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
      <p>No matching observations yet.</p>
    );
  }
  if (!links.length) return <p>Connect infrastructure to track incidents.</p>;
  return (
    <section className="incident-workspace">
      <label>
        Connection{" "}
        <Dropdown
          value={selectedId}
          disabled={busy}
          onChange={(e) => {
            setData(null);
            setResults(null);
            setToken("");
            setId(e.target.value);
          }}
        >
          {links.map((l) => (
            <option key={l._id} value={l._id}>
              {l.name}
            </option>
          ))}
        </Dropdown>
      </label>
      {error && <p role="alert">{error}</p>}
      {!data ? (
        <p>
          {error
            ? "Incident data unavailable. Select a connection or refresh the workspace."
            : "Loading incident history…"}
        </p>
      ) : (
        <>
          {(showGitHub || showHealth) && (
            <div className="incident-grid">
              {showGitHub && (
                <section className="incident-panel">
                  <h2>GitHub deployments</h2>
                  <p>
                    Import successful deployments reported by GitHub for this
                    connection and environment.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = {
                        repo,
                        environment,
                        token: token || undefined,
                      };
                      setToken("");
                      action("/github", body);
                    }}
                  >
                    <label>
                      Repository
                      <input
                        required
                        value={repo}
                        placeholder="owner/repository"
                        onChange={(e) => setRepo(e.target.value)}
                      />
                    </label>
                    <label>
                      Environment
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
                    <button disabled={busy}>Import deployments</button>
                  </form>
                  {data.github && (
                    <>
                      <p>
                        Last sync:{" "}
                        {new Date(data.github.syncedAt).toLocaleString()}
                      </p>
                      <button
                        disabled={busy}
                        onClick={() => action("/github", undefined, "DELETE")}
                      >
                        Remove import
                      </button>
                    </>
                  )}
                </section>
              )}
              {showHealth && (
                <section className="incident-panel">
                  <h2>Application health</h2>
                  <p>
                    Public HTTPS HEAD checks require an operator-approved
                    hostname. Two consistent results are required for a state
                    change.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      action("/health", { url });
                    }}
                  >
                    <label>
                      Health URL
                      <input
                        required
                        type="url"
                        value={url}
                        placeholder="https://app.example.com/health"
                        onChange={(e) => setUrl(e.target.value)}
                      />
                    </label>
                    <button disabled={busy}>Save check</button>
                  </form>
                  {data.monitor && (
                    <>
                      <p>
                        Health:{" "}
                        <strong>
                          {data.monitor.blocked
                            ? "Blocked by security policy"
                            : data.monitor.health}
                        </strong>
                        {data.monitor.status
                          ? " · HTTP " + data.monitor.status
                          : ""}
                        {data.monitor.latency != null
                          ? " · " + data.monitor.latency + " ms"
                          : ""}
                      </p>
                      <p>
                        {data.monitor.checkedAt
                          ? new Date(data.monitor.checkedAt).toLocaleString()
                          : "Not checked yet"}{" "}
                        ·{" "}
                        {data.background
                          ? "Background enabled"
                          : "Manual checks only"}
                      </p>
                      <button
                        disabled={busy}
                        onClick={() => action("/check", {})}
                      >
                        Check now
                      </button>{" "}
                      <button
                        disabled={busy}
                        onClick={() => action("/health", undefined, "DELETE")}
                      >
                        Remove check
                      </button>
                    </>
                  )}
                </section>
              )}
            </div>
          )}
          {view === "Incidents" && (
            <section className="incident-panel">
              <h2>Incident memory</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setResults(null);
                  work(async () =>
                    setResults(await api(path + "/search", { query })),
                  );
                }}
              >
                <label>
                  Search past incidents
                  <input
                    value={query}
                    maxLength={300}
                    required
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="e.g. memory pressure"
                  />
                </label>
                <button disabled={busy}>Search</button>
              </form>
              {results && (
                <>
                  <p>Retrieval: {results.source}</p>
                  {renderEvents(results.matches)}
                </>
              )}
            </section>
          )}
          {showTimeline && (
            <section className="incident-panel">
              <div className="row">
                <h2>
                  {showGitHub ? "Deployment history" : "Incident timeline"}
                </h2>
                <button disabled={busy} onClick={() => work(refresh)}>
                  Refresh
                </button>
              </div>
              {renderEvents(
                showGitHub
                  ? data.events.filter((e) => e.kind === "deployment")
                  : data.events,
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
