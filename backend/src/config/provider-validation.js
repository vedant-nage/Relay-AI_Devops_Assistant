const { ensure } = require("../utils/ensure");
function validate(kind, c, env) {
  ensure(
    c && typeof c === "object" && !Array.isArray(c),
    "Provide connection details.",
  );
  const keys = {
    AWS: ["region", "accessKeyId", "secretAccessKey", "sessionToken"],
    Docker: ["endpoint", "ca", "cert", "key"],
    Kubernetes: ["endpoint", "namespace", "ca", "token"],
  };
  ensure(
    Object.hasOwn(keys, kind) &&
      Object.keys(c).every(
        (k) => keys[kind].includes(k) && typeof c[k] === "string",
      ),
    "Invalid credential fields.",
  );
  const required = (k) =>
    ensure(
      typeof c[k] === "string" && c[k].trim() && c[k].length < 32000,
      "Check the " + k + " field.",
    );
  if (kind === "AWS") {
    for (const k of ["region", "accessKeyId", "secretAccessKey"]) required(k);
    ensure(/^[a-z]{2}-[a-z]+-\d$/.test(c.region), "Check the AWS region.");
    return;
  }
  ensure(["Docker", "Kubernetes"].includes(kind), "Unknown provider.");
  required("endpoint");
  let url;
  try {
    url = new URL(c.endpoint);
  } catch {
    ensure(false, "Enter an HTTPS origin.");
  }
  ensure(
    url.protocol === "https:" && url.origin === c.endpoint,
    "Use an HTTPS origin without a path or trailing slash.",
  );
  const key = kind === "Docker" ? "DOCKER_ORIGINS" : "KUBE_ORIGINS";
  ensure(
    (env[key] || "")
      .split(",")
      .map((s) => s.trim())
      .includes(url.origin),
    "This server has not enabled that endpoint. Check " + key + ".",
    403,
  );
  if (kind === "Docker") for (const k of ["ca", "cert", "key"]) required(k);
  else {
    required("token");
    required("namespace");
    ensure(/^[a-z0-9][a-z0-9-]{0,62}$/.test(c.namespace), "Invalid namespace.");
  }
}
module.exports = { validate };
