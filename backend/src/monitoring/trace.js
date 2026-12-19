const { AsyncLocalStorage } = require("node:async_hooks");
const scope = new AsyncLocalStorage();
function traceRun(trace, fn, scrub = (value) => value) {
  return scope.run({ trace, scrub }, fn);
}
async function step(operation, fn) {
  const context = scope.getStore();
  if (!context) return fn();
  const { trace, scrub } = context;
  const item = {
    operation: scrub(operation),
    started: Date.now(),
    status: "Running",
  };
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
    item.summary = scrub(item.summary);
    return value;
  } catch (e) {
    item.status = "Failed";
    item.summary = /^Provider status \d+$/.test(e.message)
      ? e.message
      : [
            "AbortError",
            "TimeoutError",
            "MongoOperationTimeoutError",
            "MongoServerSelectionError",
          ].includes(e.name)
        ? "Timed out"
        : "Operation unavailable";
    throw e;
  } finally {
    item.duration = Date.now() - item.started;
  }
}
module.exports = { traceRun, step };
