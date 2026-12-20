// Intentionally pass an isolated configuration, never process.env or live
// provider credentials. The image contains this script via backend/scripts.
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createApp } = require("../src/app");

async function main() {
  const unavailable = () => {
    throw Error("External provider access is forbidden in smoke test");
  };
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      BACKGROUND_MONITORING: "false",
      INCIDENT_EMAIL_ALERTS: "false",
      BACKUP_SCHEDULE_ENABLED: "false",
    },
    unavailable,
    unavailable,
  );
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port;
    const page = await fetch(base, { signal: AbortSignal.timeout(5000) });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /<title>Relay/);
    const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    assert.ok(asset, "Compiled dashboard JavaScript asset missing");
    const js = await fetch(base + asset, { signal: AbortSignal.timeout(5000) });
    assert.equal(js.status, 200);
    await js.arrayBuffer();
    const api = await fetch(base + "/api/state", {
      headers: { "X-Copilot": "web" },
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(api.status, 401);
    console.log(
      "Dashboard, compiled asset and unauthenticated API smoke checks passed.",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await app.locals.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
