// Only explicit provider evidence qualifies as a health transition.
// A running container without a health check is not verified healthy.
function dockerHealth(state, status) {
  if (
    ["dead", "restarting"].includes(state) ||
    /\(unhealthy\)|Exited \([1-9]\d*\)/i.test(status || "")
  )
    return "failed";
  if (state === "running" && /\(healthy\)/i.test(status || ""))
    return "healthy";
  return "unknown";
}
module.exports = { dockerHealth };
