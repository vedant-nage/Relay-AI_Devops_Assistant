import Dropdown from "./Dropdown";
import React, { useEffect, useState } from "react";

export default function HostingDeployments({ links, api }) {
  const [selected, select] = useState("");
  const link = links.find((l) => l._id === selected) || links[0];
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [tick, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    api("hosting/" + encodeURIComponent(link._id) + "/deployments")
      .then((d) => {
        if (active) setData(d.deployments);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [link._id, tick]);
  return (
    <section className="panel">
      <div className="row between wrap">
        <h2>Hosting deployments</h2>
        <button type="button" onClick={() => refresh(tick + 1)}>
          Refresh deployments
        </button>
      </div>
      <label>
        Hosting connection
        <Dropdown value={link._id} onChange={(e) => select(e.target.value)}>
          {links.map((l) => (
            <option key={l._id} value={l._id}>
              {l.name} · {l.kind}
            </option>
          ))}
        </Dropdown>
      </label>
      <p className="muted">
        Most recent provider-reported deployments. Deployment success is not a
        website health check.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : data === null ? (
        <p>Loading deployments…</p>
      ) : data.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Deployment</th>
                <th>Status</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id}>
                  <td>
                    <code>{d.id}</code>
                  </td>
                  <td>{d.status}</td>
                  <td>{new Date(d.at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No deployments returned.</p>
      )}
    </section>
  );
}
