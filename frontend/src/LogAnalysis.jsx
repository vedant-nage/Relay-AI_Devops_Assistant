import React, { useEffect, useState } from "react";
export default function LogAnalysis({ api, link, container }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let closed = false,
      timer;
    async function refresh() {
      try {
        const report = await api(
          "log-analysis/" +
            encodeURIComponent(link) +
            "/" +
            encodeURIComponent(container),
        );
        if (!closed) setData(report);
      } catch {
        if (!closed) setData({ error: true });
      } finally {
        if (!closed) timer = setTimeout(refresh, 5000);
      }
    }
    refresh();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [api, link, container]);
  return (
    <section aria-label="Log analysis">
      <strong>{data?.demo ? "Simulated" : "Live"} log analysis</strong>
      {!data ? (
        <p>Checking recent logs…</p>
      ) : data.error ? (
        <p>Logs unavailable. Retrying…</p>
      ) : (
        <>
          <p>
            {data.rootCause
              ? "Likely cause · " + data.rootCause
              : "No specific cause identified"}
          </p>
          {data.signals
            .filter((s) => s !== data.rootCause)
            .map((s) => (
              <p key={s}>{s}</p>
            ))}
          <small>
            {data.demo ? "Demo data" : "Last 60 lines · refreshes every 5s"} ·{" "}
            {new Date(data.at).toLocaleTimeString()}
          </small>
        </>
      )}
    </section>
  );
}
