function handleError(e, req, res, _next) {
  const timedOut = [
    "AbortError",
    "TimeoutError",
    "MongoOperationTimeoutError",
    "MongoServerSelectionError",
  ].includes(e.name);
  return res
    .status(
      e.publicMessage
        ? e.status
        : e.type === "entity.parse.failed"
          ? 400
          : timedOut
            ? 504
            : 502,
    )
    .json({
      error:
        e.publicMessage ||
        (timedOut
          ? "Request timed out. Refresh state before retrying a change."
          : "Request failed. Check connectivity, permissions and provider settings."),
    });
}
module.exports = { handleError };
