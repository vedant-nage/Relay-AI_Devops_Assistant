const http = require("node:http");
const net = require("node:net");
const { Client } = require("pg");
const { once } = require("node:events");
const { spawnSync } = require("node:child_process");
async function database(config) {
  if (!config) throw Error("Missing environment variable DATABASE_URL");
  const client = new Client({
    ...config,
    connectionTimeoutMillis: 2000,
    query_timeout: 2000,
  });
  try {
    await client.connect();
    await client.query("SELECT 1");
  } finally {
    await client.end();
  }
}
async function cache(host, port) {
  const socket = net.connect({ host, port });
  socket.setTimeout(2000, () => socket.destroy(Error("ETIMEDOUT")));
  try {
    socket.write("PING\r\n");
    const [reply] = await once(socket, "data");
    if (!reply.toString().startsWith("+PONG"))
      throw Error("Unexpected Redis response");
  } finally {
    socket.destroy();
  }
}
async function sample(db, redis, key) {
  const app = http.createServer(async (req, res) => {
    if (req.headers.authorization !== "Bearer " + key) {
      res.writeHead(401).end();
      return;
    }
    try {
      await database(db);
      await cache(redis.host, redis.port);
      res.end("healthy");
    } catch {
      res.writeHead(503).end();
    }
  });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const port = app.address().port;
  const request = async (token) => {
    const r = await fetch("http://127.0.0.1:" + port, {
      headers: { Authorization: "Bearer " + token },
      signal: AbortSignal.timeout(6000),
    });
    await r.text();
    if (!r.ok) throw Error("HTTP " + r.status + " " + r.statusText);
  };
  return {
    health: () => request(key),
    close: () => app.close(),
    cases: [
      [
        "Missing configuration",
        () => database(null),
        "Environment variable DATABASE_URL",
      ],
      [
        "Database unavailable",
        () => database({ ...db, host: "127.0.0.1", port: 1 }),
        "Connection refused",
      ],
      [
        "Incorrect database password",
        () => database({ ...db, password: key + "-wrong" }),
        "Database authentication failed",
      ],
      [
        "Redis unavailable",
        async () => {
          try {
            await cache("127.0.0.1", 1);
          } catch (e) {
            throw Error("Redis " + e.code);
          }
        },
        "Redis connection refused",
      ],
      [
        "Port conflict",
        async () => {
          const other = net.createServer();
          try {
            other.listen(port, "127.0.0.1");
            await once(other, "listening");
          } finally {
            other.close();
          }
        },
        "Port conflict",
      ],
      [
        "Rejected API token",
        () => request(key + "-wrong"),
        "API authentication failed",
      ],
      [
        "Incomplete deployment",
        () => require("./absent-lab-module"),
        "Missing application module",
      ],
      [
        "Repeated process exits",
        () => {
          for (let i = 0; i < 3; i++) {
            const child = spawnSync(
              process.execPath,
              ["-e", "process.exit(1)"],
              { timeout: 2000 },
            );
            if (child.status !== 1) throw Error("Unexpected process result");
          }
          throw Error("Repeated process exits");
        },
        "Container restart loop",
      ],
      [
        "Dependency timeout",
        async () => {
          const slow = net.createServer((s) => s.resume());
          slow.listen(0, "127.0.0.1");
          await once(slow, "listening");
          try {
            await cache("127.0.0.1", slow.address().port);
          } finally {
            slow.close();
          }
        },
        "Dependency timeout",
      ],
      [
        "Memory pressure (fixture)",
        () => {
          throw Error("OOMKilled");
        },
        "Memory pressure",
      ],
    ],
  };
}
module.exports = { sample };
