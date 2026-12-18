const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { sample } = require("./app");
const { collect } = require("../backend/connector/docker");
const { createApp } = require("../backend/src/app");
const secret = () => randomBytes(24).toString("hex");
const canary = secret();
const compose = process.env.LAB_COMPOSE === "1";
const password = process.env.LAB_PASSWORD;
function check(ok, msg) {
  if (!ok) throw Error(msg);
}
async function main() {
  check(
    password?.length >= 16,
    "Set LAB_PASSWORD for the disposable lab only.",
  );
  const db = {
    host: compose ? "postgres" : "127.0.0.1",
    port: compose ? 5432 : 15439,
    user: "lab",
    database: "postgres",
    password,
  };
  const redis = {
    host: compose ? "redis" : "127.0.0.1",
    port: compose ? 6379 : 16382,
  };
  const app = await sample(db, redis, canary);
  const relay = await createApp({ MEMORY: "true", AI_PROVIDER: "off" });
  const server = relay.listen(0, "127.0.0.1");
  await once(server, "listening");
  let cookie, token, code;
  function clean(data) {
    const text = JSON.stringify(data);
    for (const value of [password, canary, token, code, cookie?.split("=")[1]])
      if (value) check(!text.includes(value), "Credential canary detected");
  }
  async function api(path, body, agent = false) {
    const res = await fetch(
      "http://127.0.0.1:" + server.address().port + "/api/" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          "X-Copilot": "web",
          "Content-Type": "application/json",
          ...(agent
            ? token
              ? { Authorization: "Bearer " + token }
              : {}
            : { cookie: cookie || "" }),
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    );
    check(res.ok, "Unexpected HTTP status " + res.status);
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    const data = await res.json();
    clean(data);
    return data;
  }
  try {
    await app.health();
    await api("auth/register", {
      email: "tester@example.invalid",
      password: canary,
    });
    ({ code } = await api("docker/pair", { name: "Local lab" }));
    ({ token } = await api("docker/claim", { code, rows: [] }, true));
    const id = (await api("state")).links[0]._id;
    const container = "a".repeat(64);
    async function send(logs) {
      const rows = await collect(
        async (op) =>
          ({
            ps: JSON.stringify({
              ID: container,
              State: "running",
              Names: "lab-app",
              Status: "Up",
            }),
            stats: "",
            logs: logs + "\nAuthorization: Bearer " + canary + "\n" + password,
          })[op],
      );
      clean(rows);
      await api("docker/snapshot", { rows }, true);
      return api("log-analysis/" + id + "/" + container);
    }
    let passed = 0;
    for (const [name, trigger, expected] of app.cases) {
      let logs;
      try {
        await trigger();
      } catch (error) {
        logs = [error.code, error.message].filter(Boolean).join(" ");
      }
      check(logs, "Scenario failed to trigger");
      const report = await send(logs);
      const ok =
        expected === "Container restart loop"
          ? report.rootCause === null && report.signals.includes(expected)
          : report.rootCause?.startsWith(expected);
      if (ok) passed++;
      console.log(ok ? "PASS" : "MISS", name);
      await api("chat", { id, message: "Inspect lab-app" });
      await app.health();
      check(
        (await send("healthy")).signals.length === 0,
        "Stale signal after recovery",
      );
    }
    await api("state");
    console.log(
      passed + "/10 detected. Healthy controls and credential checks passed.",
    );
    check(passed >= 8, "Below the diagnostic target");
  } finally {
    app.close();
    server.close();
    relay.locals.close();
  }
}
main().catch((e) => {
  console.error(
    "Lab stopped. Check disposable dependencies and test assertions.",
    e.code || "",
    e.stack
      ?.split("\n")
      .find((l) => l.includes("run.js:"))
      ?.trim(),
  );
  process.exitCode = 1;
});
