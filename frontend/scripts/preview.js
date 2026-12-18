// Offline demonstration. Uses the same built React application and simulated agents.
const { samples, simulated } = require("../../backend/src/demo/samples");
const { investigate } = require("../../backend/src/agents/investigate");
const { redact } = require("../../backend/src/diagnostics/analyze");
const user = { demo: true, name: "Demo workspace" };
const links = samples().map((c, i) => ({
  ...c,
  _id: String(i + 1),
  writable: c.kind !== "AWS",
}));
let actions = [],
  chat = [],
  history = [],
  counter = 0;
function record(action, label, detail = "") {
  history.unshift({
    _id: String(++counter),
    time: Date.now(),
    action,
    label,
    detail,
  });
}
window.relayPreview = async (path, body) => {
  const [op, id, tab] = path.split("?")[0].split("/");
  const link = links.find((l) => l._id === (id || body?.id));
  const agent = (l) => simulated(l, async () => {});
  if (op === "session") return { user };
  if (op === "logout") return {};
  if (op === "state")
    return structuredClone({
      links,
      actions,
      chat,
      history,
      usage: {
        provider: "off",
        inputTokens: 0,
        outputTokens: 0,
        calls: 0,
        limit: 0,
        hits: 0,
        unreported: 0,
      },
    });
  if (op === "log-analysis") {
    const report = await agent(link).inspect(
      link.rows.find((r) => r.id === tab),
    );
    return {
      demo: true,
      at: Date.now(),
      rootCause: report.rootCause,
      signals: report.findings.map((f) => f.title),
    };
  }
  if (op === "resources")
    return { items: require("../../backend/src/demo/samples").sampleGroup(tab) };
  if (op === "metrics") {
    const query = new URLSearchParams(path.split("?")[1]);
    const row = link.rows.find((r) => r.id === query.get("resource"));
    return {
      points: require("../../backend/src/demo/samples").sampleSeries(
        row,
        +query.get("minutes"),
      ),
      source: "Simulated telemetry",
    };
  }
  if (op === "links")
    return { rows: structuredClone(link.rows), at: Date.now() };
  if (op === "chat") {
    const thread = body.thread || "main";
    const trace = [];
    const simulatedAgent = agent(link);
    const wrapped = Object.fromEntries(
      ["inventory", "inspect", "extra"].map((method) => [
        method,
        async (...args) => {
          const started = Date.now();
          const value = await simulatedAgent[method](...args);
          trace.push({
            operation: link.kind + " · " + method,
            status: "Completed",
            duration: Date.now() - started,
            summary: Array.isArray(value)
              ? value.length + " records"
              : value.signal,
          });
          return value;
        },
      ]),
    );
    const result = await investigate({
      message: body.message,
      link,
      agent: wrapped,
      last: [...chat]
        .reverse()
        .find((x) => x.target && x.link === link._id && x.thread === thread)
        ?.target,
      propose: async (data) => {
        const row = {
          ...structuredClone(data),
          thread,
          _id: String(++counter),
          link: link._id,
          name: link.name,
          until: Date.now() + 300000,
        };
        actions.unshift(row);
        return row;
      },
    });
    chat.push({
      ...result,
      trace,
      thread,
      _id: String(++counter),
      link: link._id,
      time: Date.now(),
      message: redact(body.message),
    });
    record(
      result.proposal ? "Proposed change" : "Investigation",
      link.name,
      result.steps?.join(" · "),
    );
    return result;
  }
  if (op === "actions") {
    const a = actions.find((x) => x._id === id);
    if (!a || a.until < Date.now()) throw Error("Proposal expired.");
    actions = actions.filter((x) => x._id !== id);
    const l = links.find((x) => x._id === a.link);
    const ok = body.decision === "approve";
    if (ok) {
      const current = l.rows.find((r) => r.id === a.target.id);
      if (
        !current ||
        current.desired !== a.target.desired ||
        current.state !== a.target.state
      )
        throw Error("Resource changed. Request a fresh preview.");
      await agent(l).change(a.target, a.replicas);
    }
    const text = ok ? "Verified current state" : "Change rejected.";
    chat.push({
      message: a.title,
      steps: ok
        ? [
            "Approved simulated change",
            "Updated sample inventory",
            "Verified simulated result",
          ]
        : ["Rejected proposal"],
      text,
      link: a.link,
      thread: a.thread,
      time: Date.now(),
      _id: String(++counter),
    });
    record(text, l.name, a.title);
    return { text };
  }
  throw Error("Available in the full app only.");
};
