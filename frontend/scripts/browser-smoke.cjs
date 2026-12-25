const assert = require("node:assert/strict");
const { chromium } = require(
  process.env.RELAY_PLAYWRIGHT_MODULE || "playwright",
);
const { createApp } = require("../../backend/src/app");
const { once } = require("node:events");
(async () => {
  const adapter = () => ({
    async inventory() {
      return [
        {
          id: "r1",
          name: "fixture-api",
          type: "Container",
          state: "running",
          health: "healthy",
          detail: "Ready",
          issue: false,
        },
        {
          id: "r2",
          name: "fixture-worker",
          type: "Container",
          state: "restarting",
          health: "failed",
          detail: "Restarting",
          issue: true,
        },
      ];
    },
    async metric() {
      return {
        at: Date.now(),
        cpu: 22,
        memory: 128,
        networkIn: 100,
        networkOut: 100,
      };
    },
    async inspect() {
      return {
        steps: ["check"],
        evidence: "OOMKilled",
        findings: [{ title: "Memory pressure" }],
        signal: "restart",
      };
    },
    async group() {
      return [];
    },
    async extra() {
      return [];
    },
    async logAnalysis() {
      return { findings: [], status: "no-signal" };
    },
  });
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      DEMO: "true",
      BACKGROUND_MONITORING: "false",
      APP_HEALTH_BACKGROUND: "false",
      APP_HEALTH_HOSTS: "fixture.example.org",
      INCIDENT_EMAIL_ALERTS: "false",
      BACKUP_SCHEDULE_ENABLED: "false",
    },
    adapter,
    () => {
      throw Error("no external AI");
    },
    undefined,
    { probe: async () => ({ ok: true, status: 200, latency: 12 }) },
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      ...(process.env.RELAY_CHROMIUM_PATH
        ? { executablePath: process.env.RELAY_CHROMIUM_PATH }
        : {}),
      headless: true,
      args: ["--no-sandbox"],
    });
  } catch (error) {
    await new Promise((r) => server.close(r));
    await app.locals.close();
    throw error;
  }
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "light",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const check = async (path, data, method = "POST") => {
    const res = await context.request.fetch(base + "/api/" + path, {
      method,
      headers: { "X-Copilot": "web", "Content-Type": "application/json" },
      data,
    });
    assert.ok(res.ok(), path + ": " + res.status() + " " + (await res.text()));
    return res.json();
  };
  try {
    await page.goto(base);
    await page
      .getByRole("heading", { name: "Know what broke. Know what to do." })
      .waitFor();
    await page.screenshot({
      path: require("node:os").tmpdir() + "/relay-landing-light.png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Change theme" }).click();
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await page.screenshot({
      path: require("node:os").tmpdir() + "/relay-landing-dark.png",
      fullPage: false,
    });
    assert.ok(
      await page
        .locator("html")
        .evaluate((el) => el.classList.contains("dark")),
    );
    await page
      .getByRole("link", { name: "Get started", exact: true })
      .first()
      .click();
    await page
      .getByLabel("Email", { exact: true })
      .fill("fixture-owner@example.test");
    await page.locator("input[name=password]").fill("fixture-password-123");
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Set up your workspace" })
      .waitFor();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page
      .getByRole("heading", { name: "No infrastructure connected" })
      .waitFor();
    // A real authenticated website monitor works before any infrastructure exists.
    await page
      .locator("aside")
      .getByRole("button", { name: "Applications", exact: true })
      .click();
    await page.getByRole("button", { name: "Add application" }).click();
    await page.getByLabel("Application name").fill("Fixture website");
    await page
      .getByLabel("Health URL")
      .fill("https://fixture.example.org/health");
    await page.getByRole("button", { name: "Save application" }).click();
    await page.getByRole("heading", { name: "Fixture website" }).waitFor();
    await page.getByRole("button", { name: "Check now" }).click();
    await page.getByText("HTTP 200", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Application name").fill("Renamed website");
    await page.getByRole("button", { name: "Save application" }).click();
    await page.getByRole("heading", { name: "Renamed website" }).waitFor();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await page
      .getByRole("heading", { name: "No public websites yet" })
      .waitFor();
    await page
      .locator("aside")
      .getByRole("button", { name: "Overview", exact: true })
      .click();
    await check("links", {
      kind: "Docker",
      name: "Fixture Docker",
      credentials: { token: "test-fixture" },
      writable: false,
    });
    await page.getByTitle("Refresh", { exact: true }).click();
    await page.getByText("fixture-api", { exact: true }).waitFor();
    await page.getByRole("heading", { name: "Resource CPU usage" }).waitFor();
    await page.screenshot({
      path: require("node:os").tmpdir() + "/relay-dashboard-dark.png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Choose workspace" }).click();
    await page
      .getByRole("button", { name: "My workspace", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "My workspace", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.keyboard.press("Escape");
    assert.equal(
      await page
        .getByRole("button", { name: "Choose workspace" })
        .getAttribute("aria-expanded"),
      "false",
    );
    await page
      .locator("aside")
      .getByRole("button", { name: "Team", exact: true })
      .click();
    const role = page.getByRole("button", { name: /^Role:/ });
    await role.click();
    await page.getByRole("button", { name: "Viewer", exact: true }).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Viewer", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    assert.equal(await role.getAttribute("aria-label"), "Role: Analyst");
    await role.click();
    assert.equal(
      await page
        .getByRole("button", { name: "Analyst", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await page.keyboard.press("Escape");
    assert.equal(await role.getAttribute("aria-expanded"), "false");
    await page.getByRole("button", { name: "Color theme" }).click();
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await role.click();
    await page.getByRole("button", { name: "Viewer", exact: true }).click();
    assert.equal(await role.getAttribute("aria-label"), "Role: Viewer");
    await page
      .locator("aside")
      .getByRole("button", { name: "Overview", exact: true })
      .click();
    assert.equal(
      await page
        .locator("html")
        .evaluate((el) => el.classList.contains("dark")),
      false,
    );
    await page.getByRole("button", { name: "Close navigation" }).click();
    assert.equal(await page.locator("#relay-sidebar").isVisible(), false);
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    assert.equal(await page.locator("#relay-sidebar").isVisible(), true);
    await page.screenshot({
      path: require("node:os").tmpdir() + "/relay-dashboard-light.png",
      fullPage: false,
    });
    for (const name of [
      "Infrastructure",
      "Applications",
      "Deployments",
      "Incidents",
      "Integrations",
      "Team",
      "Settings",
      "Monitoring",
      "Docker",
      "Kubernetes",
      "Activity",
      "Approvals",
      "Notifications",
      "AI Assistant",
    ]) {
      await page
        .locator("aside")
        .getByRole("button", { name, exact: true })
        .click();
      await page
        .getByRole("heading", { name, exact: true, level: 1 })
        .waitFor();
    }
    await page.getByText("Local checks · AI off", { exact: false }).waitFor();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page
      .getByRole("heading", { name: "Know what broke. Know what to do." })
      .waitFor();
    assert.equal((await check("session", undefined, "GET")).user, null);
    // real login round trip + mobile theme/persistence.
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .first()
      .click();
    await page
      .getByLabel("Email", { exact: true })
      .fill("fixture-owner@example.test");
    await page.locator("input[name=password]").fill("fixture-password-123");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByText("fixture-api", { exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.getByRole("button", { name: "Close navigation" }).click();
    assert.equal(await page.locator("#relay-sidebar").isVisible(), false);
    await page.getByRole("button", { name: "Toggle navigation" }).click();
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#relay-sidebar").isVisible(), false);
    await page.screenshot({
      path: require("node:os").tmpdir() + "/relay-dashboard-mobile.png",
      fullPage: false,
    });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      "mobile overflow",
    );
    assert.deepEqual(errors, []);
    console.log(
      "Browser smoke passed: public landing, themes, registration/onboarding, real session/authenticated APIs, 14 dashboard routes, sign-out/login, and mobile layout.",
    );
  } catch (error) {
    console.error(
      "Browser smoke failed at:",
      new URL(page.url()).hash,
      await page.locator("h1").allTextContents(),
    );
    throw error;
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    await app.locals.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
