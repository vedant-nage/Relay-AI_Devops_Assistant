function handleError(e, req, res, _next) {
  return res
    .status(
      e.publicMessage ? e.status : e.type === "entity.parse.failed" ? 400 : 502,
    )
    .json({
      error:
        e.publicMessage ||
        "Request failed. Check connectivity, permissions and provider settings.",
    });
}
module.exports = { handleError };
