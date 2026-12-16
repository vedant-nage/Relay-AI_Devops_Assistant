function ensure(condition, message, status = 400) {
  if (!condition)
    throw Object.assign(new Error(message), { status, publicMessage: message });
}
module.exports = { ensure };
