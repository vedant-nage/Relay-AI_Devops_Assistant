const { AsyncLocalStorage } = require("node:async_hooks");
const scope = new AsyncLocalStorage();
function traceRun(trace, fn) {
  return scope.run(trace, fn);
}
async function step(operation, fn) {
  const trace = scope.getStore();
  if (!trace) return fn();
  const item = { operation, started: Date.now(), status: "Running" };
  trace.push(item);
  try {
    const value = await fn();
    item.status = "Completed";
    item.summary = Array.isArray(value)
      ? value.length + " records"
      : typeof value === "string"
        ? value.split("\n").length + " lines"
        : value?.items?.length != null
          ? value.items.length + " items"
          : value?.signal || "Response received";
    return value;
  } catch (e) {
    item.status = "Failed";
    item.summary = /^Provider status \d+$/.test(e.message)
      ? e.message
      : e.name === "AbortError"
        ? "Timed out"
        : "Operation unavailable";
    throw e;
  } finally {
    item.duration = Date.now() - item.started;
  }
}
module.exports = { traceRun, step };
