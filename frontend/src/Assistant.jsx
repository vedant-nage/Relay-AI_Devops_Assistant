import Dropdown from "./Dropdown";
import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Plus,
  Check,
  Copy,
  MessageSquareText,
  CircleDashed,
  ShieldCheck,
  X,
  CornerDownRight,
  Activity,
} from "lucide-react";

function CopyText({ value }) {
  const [label, set] = useState("Copy");
  return (
    <button
      className="plain copy"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          set("Copied");
        } catch {
          set("Select text to copy");
        }
        setTimeout(() => set("Copy"), 1800);
      }}
    >
      <Copy />
      {label}
    </button>
  );
}
export default function Assistant({
  links,
  link,
  select,
  thread,
  setThread,
  chat,
  usage,
  busy,
  ask,
  approval,
  approvals,
  live,
  demo,
}) {
  const [input, type] = useState(""),
    [mode, setMode] = useState("local"),
    [review, setReview] = useState(null);
  const box = useRef(null);
  const sessions = new Map();
  const all = chat.filter((c) => c.link === link._id);
  for (const c of all)
    if (!sessions.has(c.thread || "main"))
      sessions.set(c.thread || "main", c.message);
  const messages = all.filter((c) => (c.thread || "main") === thread);
  const evidence = [...messages].reverse().find((c) => c.evidence);
  const report = [...messages].reverse().find((c) => c.steps?.length);
  const log = live || report?.trace;
  const traceSteps = log?.length
    ? log
    : report?.steps?.map((operation) => ({
        operation,
        status: operation.includes("unavailable") ? "Unavailable" : "Completed",
      })) || [];
  const model = Boolean(usage.provider && usage.provider !== "off");
  const suggestions = (
    {
      Docker: [
        "Show running containers",
        "List images",
        "Investigate unhealthy containers",
      ],
      Kubernetes: ["Show unhealthy pods", "List deployments", "Show services"],
      AWS: ["List EC2 instances", "Show S3 buckets"],
    }[link.kind] || ["Show resources", "Investigate failing services"]
  ).concat("Prepare incident report");
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [thread, link._id, messages.length, busy]);
  function switchTo(id) {
    setThread(id);
    type("");
    setReview(null);
    setMode("local");
  }
  function send(
    question,
    assist = false,
    contextId,
    includeIncidentMemory = false,
  ) {
    type("");
    setReview(null);
    setMode("local");
    ask(link, question, assist, contextId, thread, includeIncidentMemory);
  }
  function submit(e) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    if (mode === "local") send(input);
    else
      setReview({
        question: input,
        mode,
        context: mode === "answer" ? evidence : null,
      });
  }
  return (
    <div className="studio">
      <section className="talk">
        <div className="sessionBar">
          <Dropdown
            aria-label="Target connection"
            disabled={busy}
            value={link._id}
            onChange={(e) => {
              select(e.target.value);
              switchTo("main");
            }}
          >
            {links.map((l) => (
              <option key={l._id} value={l._id}>
                {l.name} · {l.kind}
              </option>
            ))}
          </Dropdown>
          <Dropdown
            aria-label="Previous conversations"
            disabled={busy}
            value={thread}
            onChange={(e) => switchTo(e.target.value)}
          >
            {!sessions.has(thread) && (
              <option value={thread}>New conversation</option>
            )}
            {[...sessions].reverse().map(([id, label]) => (
              <option key={id} value={id}>
                {label.slice(0, 48)}
              </option>
            ))}
          </Dropdown>
          <button disabled={busy} onClick={() => switchTo(crypto.randomUUID())}>
            <Plus />
            New chat
          </button>
        </div>
        <div ref={box} className="thread" aria-live="polite">
          {!messages.length && (
            <div className="empty">
              <MessageSquareText />
              <h2>What should we check?</h2>
              <p>Ask about {link.name} or select a check below.</p>
            </div>
          )}
          {messages.map((c) => (
            <div key={c._id}>
              <div className="bubble">{c.message}</div>
              <div className="response">
                <div className="row">
                  <strong>
                    {c.model ? "Relay · " + c.model : "Relay · Local checks"}
                  </strong>
                  {c.steps?.some((step) =>
                    step.includes("AI routing unavailable"),
                  ) && (
                    <span className="pill role-pill">
                      AI unavailable · local fallback
                    </span>
                  )}
                  <time>
                    {new Date(c.time).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                  <CopyText value={c.text} />
                </div>
                <p style={{ whiteSpace: "pre-wrap" }}>{c.text}</p>
                {c.rows?.map((r) => (
                  <button
                    key={r.id}
                    disabled={busy}
                    className="option"
                    onClick={() => send("Inspect " + r.name)}
                  >
                    {r.name} · {r.state}
                  </button>
                ))}
                {c.evidence && (
                  <>
                    <pre>{c.evidence}</pre>
                    {model && (
                      <button
                        className="option"
                        onClick={() =>
                          setReview({
                            mode: "answer",
                            question:
                              "Explain this evidence and suggest the next check.",
                            context: c,
                          })
                        }
                        disabled={busy || c !== evidence}
                      >
                        Explain latest evidence
                      </button>
                    )}
                  </>
                )}
                {approvals.filter((a) => a._id === c.proposal).map(approval)}
              </div>
            </div>
          ))}
          {busy && <p>Working on {link.name}…</p>}
        </div>
        <div className="options">
          {suggestions.map((q) => (
            <button key={q} disabled={busy} onClick={() => send(q)}>
              {q}
            </button>
          ))}
        </div>
        <form className="composer" onSubmit={submit}>
          <input
            aria-label="Question"
            value={input}
            onChange={(e) => type(e.target.value)}
            maxLength={1000}
            placeholder={"Ask about " + link.name + "…"}
          />
          <button
            className="primary"
            disabled={busy || !input.trim()}
            aria-label="Send"
          >
            <ArrowUp />
          </button>
        </form>
        <div className="modelbar">
          {model ? (
            <Dropdown
              aria-label="Assistant mode"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="local">Local checks</option>
              <option value="answer">Ask AI · {usage.provider}</option>
              <option value="route">AI tool selection</option>
            </Dropdown>
          ) : (
            <span>
              {demo ? "Demo · Simulated checks" : "Local checks · AI off"}
            </span>
          )}
          <span>
            {mode === "local" ? "No model tokens" : "Review before sending"}
          </span>
        </div>
      </section>
      <section className="trace">
        <h2>
          <Activity size={17} /> Tool execution
        </h2>
        <p>
          {link.kind} · {link.name}
        </p>
        <div className="traceList" aria-live="polite">
          {live?.length === 0 ? (
            <p>
              {busy
                ? "Contacting the selected environment…"
                : "No tool output was returned."}
            </p>
          ) : !traceSteps.length ? (
            <p>Steps and evidence will appear after your first check.</p>
          ) : (
            traceSteps.map((s, i) => (
              <div className="step" key={i}>
                <span className={s.status}>
                  {s.status === "Completed" ? (
                    <Check size={14} />
                  ) : (
                    <CircleDashed size={14} />
                  )}
                </span>
                <section>
                  <b>{s.operation}</b>
                  <small>
                    {s.status}{" "}
                    {s.duration != null ? " · " + s.duration + " ms" : ""}
                  </small>
                  {s.summary && <p>{s.summary}</p>}
                </section>
              </div>
            ))
          )}
        </div>
        {report?.steps?.length > 1 && !live && report.trace?.length > 0 && (
          <details open>
            <summary>Findings</summary>
            {report.steps.slice(1).map((s, i) => (
              <p key={i}>{s}</p>
            ))}
          </details>
        )}
        {!live && report?.duration != null && (
          <div className="muted">Request time · {report.duration} ms</div>
        )}
        {evidence && (
          <>
            <h3>Latest evidence</h3>
            <pre>{evidence.evidence}</pre>
            <CopyText value={evidence.evidence} />
          </>
        )}
        <div className="permission">
          <ShieldCheck size={16} />
          {link.writable ? "Changes need approval" : "Read-only connection"}
        </div>
        {!model && (
          <p>
            {demo
              ? "This demo uses simulated tool results."
              : usage.configurationError
                ? "AI configuration is incomplete or invalid. Local checks still work."
                : "Configure Ollama or Groq on the server to enable AI answers."}
          </p>
        )}
      </section>
      {review && (
        <div className="shade">
          <div role="dialog" aria-modal="true" className="modal">
            <div className="row between">
              <h2>Review request to {usage.provider}</h2>
              <button
                className="plain"
                aria-label="Close"
                onClick={() => setReview(null)}
              >
                <X />
              </button>
            </div>
            <p>
              {review.mode === "answer"
                ? "The model can explain the evidence. It cannot execute changes."
                : "The model can select a read-only check on " +
                  link.name +
                  "."}{" "}
              Check for sensitive information before sending.
            </p>
            <pre>{review.question}</pre>
            {review.context && (
              <>
                <p>Latest excerpt from this conversation</p>
                <pre>{review.context.evidence}</pre>
                <button
                  className="plain"
                  onClick={() => setReview({ ...review, context: null })}
                >
                  Remove evidence
                </button>
              </>
            )}
            {review.mode === "answer" && !demo && (
              <label>
                <input
                  type="checkbox"
                  checked={!!review.includeIncidentMemory}
                  onChange={(e) =>
                    setReview({
                      ...review,
                      includeIncidentMemory: e.target.checked,
                    })
                  }
                />{" "}
                Include up to five historical incident observations (fixed
                labels and timestamps sent to selected model)
              </label>
            )}
            <div className="row">
              <button
                className="primary"
                disabled={busy || !model}
                onClick={() =>
                  send(
                    review.question,
                    review.mode === "answer" ? "answer" : true,
                    review.context?._id,
                    !!review.includeIncidentMemory,
                  )
                }
              >
                Send to {usage.provider}
              </button>
              <button onClick={() => setReview(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
