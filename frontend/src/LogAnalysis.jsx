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
            {data.status === "unknown"
              ? "Logs unavailable · recovery unverified"
              : data.rootCause
                ? (data.findings?.find((f) => f.title === data.rootCause)
                    ?.category === "request"
                    ? "Request event · "
                    : "Leading hypothesis · ") + data.rootCause
                : data.status === "recovered"
                  ? "Successful retry observed"
                  : data.assessment?.status === "ambiguous"
                    ? "Multiple possible causes · no single cause verified"
                    : data.status === "active"
                      ? "Service issue · no specific cause identified"
                      : "No recognized active signal · health not verified"}
          </p>
          {data.signals
            .filter((s) => s !== data.rootCause)
            .map((s) => (
              <p key={s}>{s}</p>
            ))}
          {data.findings?.length > 0 && (
            <small>
              {data.findings
                .map((f) =>
                  f.category === "request"
                    ? "Request event (not an outage)"
                    : f.category === "infrastructure"
                      ? "Infrastructure"
                      : "Application",
                )
                .filter((v, i, a) => a.indexOf(v) === i)
                .join(" · ")}
            </small>
          )}
          {data.findings
            ?.filter((f) => f.observations?.length)
            .map((f) => (
              <small key={f.title} style={{ display: "block" }}>
                {f.title}:{" "}
                {f.observations
                  .map(
                    (o) =>
                      (({
                        "provider-state": "Provider state",
                        "configuration-check": "Configuration check",
                        "error-code": "Structured error code",
                        "http-status": "HTTP status",
                        "log-pattern": "Log pattern",
                        "connector-marker": "Connector signal",
                      })[o.source] || "Observation") +
                      (o.source === "connector-marker"
                        ? ""
                        : " (" + o.count + ")"),
                  )
                  .join(" · ")}
              </small>
            ))}
          {data.assessment?.candidates?.map((candidate) => (
            <small key={candidate.title} style={{ display: "block" }}>
              {candidate.title} · {candidate.strength.replaceAll("-", " ")}.{" "}
              {candidate.caveat}
            </small>
          ))}
          {data.assessment && <small>{data.assessment.limitation}</small>}
          {data.recoveries?.map((s) => (
            <p key={s}>Recovered signal · {s} (later successful read)</p>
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
