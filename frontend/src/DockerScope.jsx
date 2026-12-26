import React, { useState } from "react";
import { api } from "./api";
import Dropdown from "./Dropdown";
export default function DockerScope({ link, onSaved }) {
  const [data, setData] = useState(null),
    [mode, setMode] = useState("all"),
    [ids, setIds] = useState([]),
    [search, setSearch] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {
      const next = await api("docker/scope/" + link._id);
      setData(next);
      setMode(next.mode);
      setIds(next.ids);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      await api("docker/scope/" + link._id, { mode, ids }, "PUT");
      setData(null);
      await onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const catalog = data
    ? [
        ...data.catalog,
        ...ids
          .filter((id) => !data.catalog.some((c) => c.id === id))
          .map((id) => ({ id, name: "Previously selected (not discovered)" })),
      ]
    : [];
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() => (data ? setData(null) : load())}
      >
        {" "}
        {data ? "Close scope" : "Manage monitored containers"}{" "}
      </button>
      {error && (
        <p role="alert" className="err">
          {error}
        </p>
      )}
      {data && (
        <div className="docker-scope-editor">
          <strong>Monitoring scope</strong>
          <Dropdown
            aria-label="Docker monitoring scope"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="all">All host containers</option>
            <option value="selected">Selected containers only</option>
          </Dropdown>
          {mode === "selected" && (
            <>
              <p>
                Only selected container IDs are monitored. Containers recreated
                with new IDs must be selected again.
              </p>
              {data.protocol < 2 && (
                <p role="status">
                  Upgrade your connector using the latest setup package and
                  existing session volume. Until upgraded, selected mode accepts
                  no telemetry from the older collector.
                </p>
              )}
              <input
                aria-label="Search containers"
                placeholder="Search container name or ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="docker-scope-list">
                {catalog
                  .filter((c) =>
                    (c.name + " " + c.id)
                      .toLowerCase()
                      .includes(search.toLowerCase()),
                  )
                  .map((c) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={ids.includes(c.id)}
                        onChange={(e) =>
                          setIds((old) =>
                            e.target.checked
                              ? [...old, c.id]
                              : old.filter((i) => i !== c.id),
                          )
                        }
                      />
                      <span>
                        {c.name} · {c.id.slice(0, 12)}
                      </span>
                    </label>
                  ))}
              </div>
              {!catalog.length && (
                <p>
                  No containers discovered yet. Start the connector and refresh.
                </p>
              )}
              <p>
                {ids.length} selected. An empty selection pauses container
                monitoring.
              </p>
            </>
          )}
          <div className="row wrap">
            <button type="button" disabled={busy} onClick={save}>
              Save monitoring scope
            </button>
            <button type="button" disabled={busy} onClick={load}>
              Refresh discovery
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
