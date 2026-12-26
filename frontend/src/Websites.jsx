import React, { useEffect, useState } from "react";
import { Globe, Plus, Pencil, Trash2, RefreshCw } from "lucide-react";
import Incidents from "./Incidents";

export default function Websites({ links, api, onConnect, onChanged }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [proof, setProof] = useState(null);
  const [now, setNow] = useState(Date.now());
  const reload = async () => setData(await api("websites"));
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const result = await api("websites");
        if (active) setData(result);
      } catch (e) {
        if (active) setError(e.message);
      }
    }
    refresh();
    const timer = setInterval(refresh, 30000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      active = false;
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [api]);
  const work = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await reload();
      await onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setNow(Date.now());
    }
  };
  const route = (row) => "websites/" + encodeURIComponent(row.id);
  return (
    <div className="websites">
      <div className="row between website-heading">
        <div>
          <h2>Public websites</h2>
          <p>
            Monitor a public HTTPS endpoint without infrastructure credentials.
          </p>
        </div>
        <button
          className="primary"
          disabled={busy || !data || data.websites.length >= 10}
          onClick={() => {
            setError("");
            setProof(null);
            setForm({ name: "", url: "" });
          }}
        >
          <Plus /> Add application
        </button>
      </div>
      {error && (
        <p className="err" role="alert">
          {error}
        </p>
      )}
      {form && (
        <form
          className="website-form"
          onSubmit={(e) => {
            e.preventDefault();
            work(async () => {
              await api(
                form.id ? route(form) : "websites",
                { name: form.name, url: form.url, generation: form.generation },
                form.id ? "PATCH" : "POST",
              );
              setForm(null);
            });
          }}
        >
          <h3>{form.id ? "Edit application" : "Add application"}</h3>
          <label>
            Application name
            <input
              required
              maxLength={80}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label>
            Health URL
            <input
              required
              type="url"
              maxLength={512}
              placeholder="https://example.com/health"
              value={form.url}
              onChange={(e) => {
                setForm({ ...form, url: e.target.value });
                setProof(null);
              }}
            />
          </label>
          <p>
            {data?.selfService
              ? "For a new hostname, prove ownership before saving. Previously approved hosts work directly."
              : "Use an operator-approved HTTPS hostname."}{" "}
            Changing the URL resets its health history.
          </p>
          {data?.selfService && (
            <div>
              <button
                type="button"
                disabled={busy || !form.url}
                onClick={() =>
                  work(async () =>
                    setProof(
                      await api("websites/verification", { url: form.url }),
                    ),
                  )
                }
              >
                Get ownership instructions
              </button>
              {proof && (
                <div className="panel">
                  <p>Choose one method. Publish this exact text at:</p>
                  <code style={{ overflowWrap: "anywhere" }}>
                    {proof.fileUrl}
                  </code>
                  <p>
                    Or add a DNS TXT record at{" "}
                    <code style={{ overflowWrap: "anywhere" }}>
                      {proof.txtName}
                    </code>
                    .
                  </p>
                  <pre
                    style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                  >
                    {proof.token}
                  </pre>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard.writeText(proof.token)}
                  >
                    Copy verification text
                  </button>
                  <p>
                    Keep the record or file in place. Save to verify for 30
                    days; renew by editing and saving after expiry.
                  </p>
                </div>
              )}
            </div>
          )}
          <div className="row">
            <button className="primary" disabled={busy}>
              Save application
            </button>
            <button type="button" disabled={busy} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {!data ? (
        <p>
          {error ? "Could not load applications." : "Loading applications…"}
        </p>
      ) : (
        <>
          <p className="website-note">
            {data.background
              ? "Background monitoring enabled while Relay is running."
              : "Manual checks only."}{" "}
            · Up to 10 applications · Two consecutive checks confirm a health
            transition.
          </p>
          {!data.websites.length && (
            <div className="empty">
              <Globe />
              <h3>No public websites yet</h3>
              <p>Add a deployed website to run health checks.</p>
            </div>
          )}
          {data.websites.map((row) => (
            <article className="website-card" key={row.id}>
              <div className="row between">
                <div>
                  <h3>{row.name}</h3>
                  <p className="website-url">{row.url}</p>
                </div>
                <span
                  className={
                    "website-status " + (row.blocked ? "unknown" : row.health)
                  }
                >
                  {row.blocked ? "Blocked by policy" : row.health}
                </span>
              </div>
              <div className="website-metrics">
                <div>
                  <small>Observed success</small>
                  <strong>
                    {row.uptime == null ? "—" : row.uptime.toFixed(1) + "%"}
                  </strong>
                </div>
                <div>
                  <small>Last response</small>
                  <strong>
                    {row.status == null ? "—" : "HTTP " + row.status}
                  </strong>
                </div>
                <div>
                  <small>Latency</small>
                  <strong>
                    {row.latency == null ? "—" : row.latency + " ms"}
                  </strong>
                </div>
              </div>
              <p>
                {row.checkedAt
                  ? "Last check: " + new Date(row.checkedAt).toLocaleString()
                  : "Not checked yet"}{" "}
                · {row.samples.length} retained checks · Ref: {row.reference}
                {row.verifiedUntil &&
                  " · Ownership expires " +
                    new Date(row.verifiedUntil).toLocaleDateString()}
              </p>
              {row.samples.length > 0 && (
                <div
                  className="website-history"
                  aria-label="Recent observed checks"
                >
                  {row.samples.slice(-60).map((s, i) => (
                    <span
                      key={i}
                      className={
                        s.ok === null ? "unknown" : s.ok ? "healthy" : "failed"
                      }
                      title={
                        new Date(s.at).toLocaleString() +
                        " · " +
                        (s.ok === null
                          ? "Blocked"
                          : s.ok
                            ? "Succeeded"
                            : "Failed")
                      }
                    />
                  ))}
                </div>
              )}
              <p>
                Success rate is based on recorded, non-blocked checks, not
                continuous uptime.
              </p>
              {!!row.events.length && (
                <details>
                  <summary>Incident and recovery history</summary>
                  <ul>
                    {row.events
                      .slice(-10)
                      .reverse()
                      .map((e, i) => (
                        <li key={i}>
                          {new Date(e.at).toLocaleString()} ·{" "}
                          {e.kind === "incident"
                            ? "Failure confirmed"
                            : "Recovery confirmed"}
                        </li>
                      ))}
                  </ul>
                </details>
              )}
              <div className="row website-actions">
                <button
                  disabled={busy || row.nextAt > now}
                  onClick={() =>
                    work(() =>
                      api(route(row) + "/check", {
                        generation: row.generation,
                      }),
                    )
                  }
                >
                  <RefreshCw />{" "}
                  {row.nextAt > now ? "Check cooldown" : "Check now"}
                </button>
                <button disabled={busy} onClick={() => setForm(row)}>
                  <Pencil /> Edit
                </button>
                <button disabled={busy} onClick={() => setConfirm(row)}>
                  <Trash2 /> Remove
                </button>
              </div>
              {confirm?.id === row.id && (
                <div className="website-confirm">
                  <p>Remove {row.name} and its monitoring history?</p>
                  <div className="row">
                    <button
                      disabled={busy}
                      onClick={() =>
                        work(async () => {
                          await api(
                            route(row),
                            { generation: row.generation },
                            "DELETE",
                          );
                          setConfirm(null);
                        })
                      }
                    >
                      Confirm removal
                    </button>
                    <button disabled={busy} onClick={() => setConfirm(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </>
      )}
      <div className="row between website-heading">
        <div>
          <h2>Infrastructure applications</h2>
          <p>
            Monitor applications attached to Docker, Kubernetes or AWS
            connections.
          </p>
        </div>
        <button onClick={onConnect}>Connect environment</button>
      </div>
      {links.length > 0 && (
        <Incidents links={links} api={api} view="Applications" />
      )}
    </div>
  );
}
