// Track asynchronous Express work independently of the HTTP socket lifetime.
// A disconnected client does not cancel an already-started inventory or write.
function trackRequests(app) {
  const pending = new Set();
  const wrap = (handler) => {
    if (Array.isArray(handler)) return handler.map(wrap);
    if (typeof handler !== "function" || handler.length === 4) return handler;
    if (handler.constructor.name !== "AsyncFunction") return handler;
    return function (req, res, next) {
      const work = Promise.resolve().then(() => handler(req, res, next));
      pending.add(work);
      work.then(
        () => pending.delete(work),
        () => pending.delete(work),
      );
      return work;
    };
  };
  for (const name of [
    "use",
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "head",
    "all",
  ]) {
    const register = app[name];
    app[name] = function (...args) {
      return register.apply(this, args.map(wrap));
    };
  }
  return async () => {
    while (pending.size) await Promise.allSettled([...pending]);
  };
}

function shutdownTimeout(env) {
  const ms = Number(env.SHUTDOWN_TIMEOUT_MS || 30000);
  if (!Number.isInteger(ms) || ms < 1000 || ms > 120000)
    throw Error("SHUTDOWN_TIMEOUT_MS must be between 1000 and 120000.");
  return ms;
}

function gracefulShutdown(server, app, timeoutMs, onTimeout) {
  let closing;
  return () => {
    if (closing) return closing;
    app.locals.beginShutdown();
    const drained = new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
      server.closeIdleConnections?.();
    });
    let timer;
    const expired = new Promise((_, reject) => {
      timer = setTimeout(() => {
        server.closeAllConnections?.();
        reject(Error("Shutdown deadline exceeded"));
        onTimeout?.();
      }, timeoutMs);
    });
    closing = Promise.race([
      drained.then(() => app.locals.close()),
      expired,
    ]).finally(() => clearTimeout(timer));
    return closing;
  };
}
module.exports = { trackRequests, shutdownTimeout, gracefulShutdown };
