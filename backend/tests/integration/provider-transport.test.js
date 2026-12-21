const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { connect } = require("../../src/providers");
test("Docker mTLS and Kubernetes bearer transport with local HTTPS fixtures", async (t) => {
  const dir = fs.mkdtempSync(
    require("node:path").join(require("node:os").tmpdir(), "relay-fixture-"),
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        "key",
        "-out",
        "cert",
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
      ],
      { cwd: dir, stdio: "ignore" },
    );
  } catch (e) {
    if (e.code === "ENOENT") return t.skip("OpenSSL unavailable");
    throw e;
  }
  const cert = fs.readFileSync(dir + "/cert", "utf8"),
    key = fs.readFileSync(dir + "/key", "utf8");
  const hits = [];
  const server = require("node:https").createServer(
    { cert, key, ca: cert, requestCert: true, rejectUnauthorized: false },
    (req, res) => {
      const send = (data) => res.end(JSON.stringify(data));
      hits.push(req.method + " " + req.url);
      if (req.url === "/slow") return;
      if (req.url === "/truncated") {
        res.writeHead(200, { "content-length": 1000 });
        res.write("partial");
        return setTimeout(() => res.destroy(), 10);
      }
      if (req.url.startsWith("/containers")) {
        if (!req.socket.authorized) {
          res.writeHead(403);
          return res.end();
        }
        if (req.url.includes("json?"))
          return send([
            { Id: "abc", Names: ["/worker"], State: "running", Status: "Up" },
          ]);
        if (req.url.includes("restart")) {
          res.writeHead(204);
          return res.end();
        }
        if (req.url.includes("logs"))
          return res.end("OOMKilled\nunknown-secret-abcdef");
        return send({
          State: { ExitCode: 137, OOMKilled: true },
          RestartCount: 3,
        });
      }
      if (req.headers.authorization !== "Bearer fixture") {
        res.writeHead(403);
        return res.end();
      }
      const deployment = {
        metadata: { name: "api", uid: "xy", resourceVersion: "8" },
        spec: { replicas: 2 },
        status: { readyReplicas: 2 },
      };
      if (req.url.includes("/events"))
        return send({
          items: [
            {
              metadata: { name: "test" },
              reason: "Failed",
              message: "ECONNREFUSED unknown-event-value-abc",
              type: "Warning",
            },
          ],
        });
      if (req.url.endsWith("/pods")) return send({ items: [] });
      if (req.url.endsWith("/deployments"))
        return send({ items: [deployment] });
      if (req.method === "PATCH") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        return req.on("end", () => send(JSON.parse(body)));
      }
      send(deployment);
    },
  );
  server.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  const endpoint = "https://127.0.0.1:" + server.address().port;
  const { transport } = require("../../src/providers/http-transport");
  const local = { RELAY_ALLOW_LOCAL_PROVIDER: "true" };
  const network =
    require("../../src/security/provider-network").providerNetwork(local);
  await assert.rejects(
    transport(
      { endpoint, ca: cert, network },
      "/slow",
      "GET",
      null,
      false,
      100,
    ),
    /aborted/i,
  );
  await assert.rejects(
    transport(
      { endpoint, ca: cert, network },
      "/truncated",
      "GET",
      null,
      true,
      1000,
    ),
    /Incomplete|aborted|socket hang up/i,
  );
  const docker = connect(
    "Docker",
    { endpoint, ca: cert, cert, key },
    { ...local, DOCKER_ORIGINS: endpoint },
  );
  const [row] = await docker.inventory();
  assert.equal(row.name, "worker");
  assert.equal(
    (await docker.inspect(row)).findings[0].title,
    "Memory pressure",
  );
  const analysis = await docker.logAnalysis(row);
  assert.equal(analysis.rootCause, "Memory pressure");
  assert.doesNotMatch(JSON.stringify(analysis), /unknown-secret-abcdef/);
  await docker.change(row);
  assert.ok(hits.includes("POST /containers/abc/restart?t=10"));
  const kube = connect(
    "Kubernetes",
    { endpoint, ca: cert, token: "fixture", namespace: "team" },
    { ...local, KUBE_ORIGINS: endpoint },
  );
  assert.doesNotMatch(
    JSON.stringify(await kube.group("Events")),
    /unknown-event-value-abc/,
  );
  const untrusted = connect(
    "Kubernetes",
    { endpoint, token: "fixture", namespace: "team" },
    { ...local, KUBE_ORIGINS: endpoint },
  );
  await assert.rejects(untrusted.inventory(), /self.signed|certificate/i);
  const [deployment] = await kube.inventory();
  assert.equal(deployment.ready, 2);
  assert.deepEqual(await kube.change(deployment, 3), {
    metadata: { resourceVersion: "8" },
    spec: { replicas: 3 },
  });
  await assert.rejects(
    kube.change({ ...deployment, desired: 1 }, 3),
    /changed/,
  );
});
