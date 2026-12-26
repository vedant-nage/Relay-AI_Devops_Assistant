const assert = require("node:assert/strict");
const { chromium } = require(
  process.env.RELAY_PLAYWRIGHT_MODULE || "playwright",
);
const { createApp } = require("../../backend/src/app");
const { once } = require("node:events");

async function checkIncidentSearch(page) {
  const search = page.getByLabel("Search past incidents");
  const submit = page.getByRole("button", { name: "Search", exact: true });
  const match = page.getByText("Fixture memory pressure", { exact: true });
  const alert = page.locator(".incident-workspace [role=alert]");
  const endpoint = "**/api/incidents/*/search";
  await page.route(endpoint, (route) => {
    if (route.request().postDataJSON().query === "network")
      return route.fulfill({
        status: 503,
        json: { error: "Search unavailable" },
      });
    return route.fulfill({
      json: {
        source: "local",
        matches: [
          { id: "m1", label: "Fixture memory pressure", at: Date.now() },
        ],
      },
    });
  });
  await search.fill("memory");
  await submit.click();
  await match.waitFor();

  await search.fill("network");
  await submit.click();
  await alert.waitFor();
  assert.equal(await alert.innerText(), "Search unavailable");
  assert.equal(await match.count(), 0, "Failed search kept the previous match");
  assert.equal(await page.getByText("Retrieval: local").count(), 0);

  await search.fill("memory");
  await submit.click();
  await match.waitFor();
  assert.equal(await alert.count(), 0);
  await page.unroute(endpoint);
}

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
  const emails = [];
  const app = await createApp(
    {
      MEMORY: "true",
      AI_PROVIDER: "off",
      DEMO: "true",
      REQUIRE_EMAIL_VERIFICATION: "false",
      MAIL_FROM: "relay@example.invalid",
      MAIL_LINK_ORIGIN: "http://127.0.0.1:5000",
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
    {
      sendMail: async (message) => {
        emails.push(message);
      },
    },
    {
      probe: async () => ({ ok: true, status: 200, latency: 12 }),
      hosting: async (url, options) => {
        assert.equal(
          url,
          "https://api.render.com/v1/services/srv-fixture123456/deploys?limit=20",
        );
        assert.equal(options.redirect, "error");
        return Response.json([
          {
            deploy: {
              id: "dep-browser-fixture",
              status: "live",
              createdAt: new Date().toISOString(),
            },
          },
        ]);
      },
      github: async (url) =>
        Response.json(
          url.includes("/statuses")
            ? [
                {
                  id: 22,
                  environment: "production",
                  state: "success",
                  created_at: new Date(Date.now() - 1000).toISOString(),
                },
              ]
            : [{ id: 11, environment: "production", sha: "a".repeat(40) }],
        ),
    },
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
    // Direct frontend requests return the shell; missing API and asset
    // requests remain errors rather than successful HTML.
    for (const path of [
      "/login",
      "/register",
      "/verify",
      "/reset",
      "/app/settings",
    ]) {
      const response = await context.request.get(base + path);
      assert.equal(response.status(), 200);
      assert.match(response.headers()["content-type"], /text\/html/);
    }
    for (const path of [
      "/assets/not-a-real-asset.js",
      "/api/not-a-real-route",
      "/unknown-path",
    ]) {
      const response = await context.request.get(base + path, {
        headers: { "X-Copilot": "web" },
      });
      assert.equal(response.status(), path.startsWith("/api/") ? 401 : 404);
      if (path.startsWith("/api/"))
        assert.match(response.headers()["content-type"], /application\/json/);
    }
    await page.goto(base + "/#/login");
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/login");
    assert.equal(new URL(page.url()).hash, "");
    await page.reload();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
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
    assert.equal(new URL(page.url()).pathname, "/app/onboarding");
    assert.equal(new URL(page.url()).hash, "");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await page
      .getByRole("heading", { name: "No infrastructure connected" })
      .waitFor();
    const missingApi = await context.request.get(
      base + "/api/not-a-real-route",
      { headers: { "X-Copilot": "web" } },
    );
    assert.equal(missingApi.status(), 404);
    assert.match(missingApi.headers()["content-type"], /application\/json/);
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
    const open = async (name) =>
      page.locator("aside").getByRole("button", { name, exact: true }).click();
    await open("Overview");
    await page
      .getByRole("cell", { name: "Renamed website", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: "No infrastructure connected" })
        .count(),
      0,
    );
    await open("Monitoring");
    await page
      .getByRole("heading", { name: "Renamed website · HTTP monitoring" })
      .waitFor();
    await page.getByText("HTTP 200", { exact: true }).first().waitFor();
    await open("Incidents");
    await page
      .getByRole("heading", { name: "Renamed website · Website timeline" })
      .waitFor();
    await open("AI Assistant");
    await page
      .getByRole("heading", {
        name: "Renamed website · Local website diagnostics",
      })
      .waitFor();
    await page.getByText(/latest check succeeded/).waitFor();
    await open("Deployments");
    await page.getByLabel("Website repository").fill("owner/repo");
    await page
      .getByRole("button", { name: "Import website deployments" })
      .click();
    await page
      .getByText("GitHub deployment succeeded", { exact: true })
      .waitFor();
    await open("Notifications");
    await page
      .getByRole("heading", { name: "Website incident observations" })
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
    await page
      .getByRole("cell", { name: "Renamed website", exact: true })
      .waitFor();
    await open("Monitoring");
    await page
      .getByRole("heading", { name: "Renamed website · HTTP monitoring" })
      .waitFor();
    await page
      .getByRole("button", { name: "Infrastructure resources" })
      .click();
    await open("AI Assistant");
    await page.getByText("Local checks · AI off", { exact: false }).waitFor();
    await page
      .getByRole("button", { name: "Public websites", exact: true })
      .click();
    await page
      .getByRole("heading", {
        name: "Renamed website · Local website diagnostics",
      })
      .waitFor();
    await open("Applications");
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await page
      .getByRole("heading", { name: "No public websites yet" })
      .waitFor();
    await open("Overview");
    await page.getByText("fixture-api", { exact: true }).waitFor();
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
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      "Viewer",
    );
    await page.keyboard.press("ArrowDown");
    assert.equal(
      await page.evaluate(() => document.activeElement?.textContent?.trim()),
      "Analyst",
    );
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
      if (name === "Incidents") await checkIncidentSearch(page);
    }
    await page.getByText("Local checks · AI off", { exact: false }).waitFor();
    await open("Integrations");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    const connectModal = page.locator(".modal");
    await connectModal
      .getByRole("button", { name: "Docker", exact: true })
      .click();
    await connectModal
      .getByText("Copy build command", { exact: true })
      .waitFor();
    await connectModal
      .getByRole("button", { name: "Kubernetes", exact: true })
      .click();
    await connectModal
      .getByText("Deploy a namespace-scoped outbound collector.", {
        exact: false,
      })
      .waitFor();
    await connectModal
      .getByRole("button", { name: "AWS", exact: true })
      .click();
    await connectModal
      .getByRole("link", { name: "Download AWS setup template" })
      .waitFor();
    const template = await context.request.get(
      base + "/connectors/relay-reader.template.json",
    );
    assert.equal(template.status(), 200);
    assert.equal(
      (await template.json()).Resources.RelayReaderRole.Type,
      "AWS::IAM::Role",
    );
    const bundle = await context.request.get(
      base + "/connectors/kubernetes.cjs",
    );
    assert.equal(bundle.status(), 200);
    assert.match(await bundle.text(), /kubernetes.default.svc/);
    await connectModal
      .getByRole("button", { name: "Render", exact: true })
      .click();
    await connectModal.getByLabel("Connection name").fill("Fixture Render");
    await connectModal
      .getByLabel("Service / project ID")
      .fill("srv-fixture123456");
    await connectModal
      .getByLabel("Scoped API token")
      .fill("fixture-browser-token");
    await connectModal.getByRole("button", { name: "Test and save" }).click();
    await page
      .getByRole("heading", { name: "Fixture Render", exact: true })
      .waitFor();
    await open("Deployments");
    await page.getByRole("heading", { name: "Hosting deployments" }).waitFor();
    await page.getByText("dep-browser-fixture", { exact: true }).waitFor();
    const owner = (await check("session", undefined, "GET")).user;
    const teammate = await browser.newContext();
    try {
      const header = { "X-Copilot": "web", "Content-Type": "application/json" };
      const registration = await teammate.request.post(
        base + "/api/auth/register",
        {
          headers: header,
          data: {
            email: "fixture-teammate@example.test",
            password: "fixture-other-password",
          },
        },
      );
      assert.equal(registration.status(), 200);
      const other = await registration.json();
      const grant = await teammate.request.post(base + "/api/team/members", {
        headers: header,
        data: { memberId: owner.id, label: "Fixture shared", role: "viewer" },
      });
      assert.equal(grant.status(), 200);
      // A legacy shared bookmark must preserve the workspace query even
      // through browser navigation, route changes and a full refresh.
      await page.goto(base + "/?workspace=" + other.id + "#/app/overview");
      await page
        .locator("main > header")
        .getByText("Shared workspace", { exact: true })
        .waitFor();
      await page
        .locator("aside")
        .getByRole("button", { name: "Monitoring", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "Monitoring", exact: true, level: 1 })
        .waitFor();
      assert.equal(new URL(page.url()).pathname, "/app/monitoring");
      assert.equal(new URL(page.url()).searchParams.get("workspace"), other.id);
      assert.equal(new URL(page.url()).hash, "");
      await page.reload();
      await page
        .getByRole("heading", { name: "Monitoring", exact: true, level: 1 })
        .waitFor();
      assert.equal(new URL(page.url()).searchParams.get("workspace"), other.id);
      assert.equal(
        await page
          .locator("aside")
          .getByRole("button", { name: "Approvals", exact: true })
          .count(),
        0,
      );
      await page.getByRole("button", { name: "Choose workspace" }).click();
      await page
        .getByRole("button", { name: "My workspace", exact: true })
        .click();
      await page.getByText("Personal workspace", { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has("workspace"), false);
      assert.equal(new URL(page.url()).hash, "");
    } finally {
      await teammate.close();
    }
    // Verify real paired Docker selection and the shared dropdown in a browser.
    const catalog = [
      { id: "aaaaaaaaaaaa", name: "scope-api" },
      { id: "bbbbbbbbbbbb", name: "scope-worker" },
    ];
    const { code: scopeCode } = await check("docker/pair", {
      name: "Browser scoped Docker",
      mode: "selected",
    });
    const { token: scopeToken } = await check("docker/claim", {
      code: scopeCode,
      protocol: 2,
      catalog,
      rows: [],
    });
    const scoped = (await check("state", undefined, "GET")).links.find(
      (l) => l.name === "Browser scoped Docker",
    );
    await page.getByTitle("Refresh", { exact: true }).click();
    await open("Integrations");
    await page
      .getByRole("button", { name: "Manage monitored containers" })
      .click();
    await page.getByRole("button", { name: "Docker monitoring scope" }).click();
    await page
      .getByRole("button", { name: "Selected containers only", exact: true })
      .click();
    await page.getByLabel(/scope-api/).check();
    await page.getByRole("button", { name: "Save monitoring scope" }).click();
    const scopeApi = async (path, data) => {
      const r = await context.request.post(base + "/api/docker/" + path, {
        headers: {
          "X-Copilot": "web",
          "Content-Type": "application/json",
          Authorization: "Bearer " + scopeToken,
        },
        data,
      });
      assert.ok(r.ok(), path + " " + r.status());
      return r.json();
    };
    await page
      .getByRole("button", { name: "Manage monitored containers" })
      .waitFor();
    const config = await scopeApi("config", { catalog });
    assert.deepEqual(config.ids, [catalog[0].id]);
    await scopeApi("snapshot", {
      protocol: 2,
      scopeGeneration: config.generation,
      rows: catalog.map((c) => ({
        ...c,
        state: "running",
        health: "healthy",
        logsAvailable: false,
      })),
    });
    await page.getByTitle("Refresh", { exact: true }).click();
    await open("Overview");
    await page.getByText("scope-api", { exact: true }).waitFor();
    assert.equal(
      await page.getByText("scope-worker", { exact: true }).count(),
      0,
    );
    assert.equal(
      (await check("links/" + scoped._id, undefined, "GET")).rows.length,
      1,
    );
    await check("links/" + scoped._id, undefined, "DELETE");
    await page.getByTitle("Refresh", { exact: true }).click();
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
    // Account links continue carrying their one-time token in a fragment,
    // then erase it before rendering the clean verification/reset path.
    const tokenFor = async (action) => {
      for (let i = 0; i < 80; i++) {
        const message = emails.find(
          (m) =>
            m.to.address === "fixture-owner@example.test" &&
            m.text.includes("/#" + action + "="),
        );
        const hash = message?.text.match(
          new RegExp("#" + action + "=[a-f0-9]{64}"),
        )?.[0];
        if (hash) return hash;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw Error(
        "Missing simulated " +
          action +
          " email; captured subjects: " +
          emails.map((m) => m.subject).join(", "),
      );
    };
    await page.goto(base + "/" + (await tokenFor("verify")));
    await page
      .getByRole("heading", { name: "Complete account verification" })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, "/verify");
    assert.equal(new URL(page.url()).hash, "");
    await page
      .locator("input[name=password]")
      .fill("fixture-verified-password");
    await page
      .locator("input[name=confirmPassword]")
      .fill("fixture-verified-password");
    await page
      .locator("input[name=currentPassword]")
      .fill("fixture-password-123");
    const [verified] = await Promise.all([
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/auth/verify-email" &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Verify and set password" }).click(),
    ]);
    assert.equal(verified.status(), 200, "Verification POST");
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    assert.equal((await check("session", undefined, "GET")).user, null);
    await page.getByRole("link", { name: "Forgot password?" }).click();
    // Login and forgot both have an Email input. Wait for the destination
    // form to mount rather than filling the previous route during transition.
    await page.getByRole("heading", { name: "Reset your password" }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/forgot");
    await page
      .getByLabel("Email", { exact: true })
      .fill("fixture-owner@example.test");
    const [resetRequest] = await Promise.all([
      page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === "/api/auth/forgot-password" &&
          r.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Send reset link" }).click(),
    ]);
    assert.equal(resetRequest.status(), 202, "Forgot-password POST");
    await page
      .getByRole("status")
      .filter({ hasText: "If the address is eligible" })
      .waitFor();
    await page.goto(base + "/" + (await tokenFor("reset")));
    await page
      .getByRole("heading", { name: "Choose a new password" })
      .waitFor();
    assert.equal(new URL(page.url()).pathname, "/reset");
    assert.equal(new URL(page.url()).hash, "");
    await page.locator("input[name=password]").fill("fixture-reset-password");
    await page
      .locator("input[name=confirmPassword]")
      .fill("fixture-reset-password");
    await page.getByRole("button", { name: "Update password" }).click();
    await page.getByRole("heading", { name: "Welcome back" }).waitFor();
    await page
      .getByLabel("Email", { exact: true })
      .fill("fixture-owner@example.test");
    await page.locator("input[name=password]").fill("fixture-reset-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page
      .getByRole("heading", { name: "Overview", exact: true, level: 1 })
      .waitFor();
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(
      (await check("session", undefined, "GET")).user.emailVerified,
      true,
    );
    assert.deepEqual(errors, []);
    console.log(
      "Browser smoke passed: public landing, themes, registration/onboarding, real session/authenticated APIs, 14 dashboard routes, shared workspace navigation and reload, verification/reset, sign-out/login, and mobile layout.",
    );
  } catch (error) {
    console.error(
      "Browser smoke failed at:",
      new URL(page.url()).pathname,
      await page.locator("h1").allTextContents(),
      await page.locator(".form-error").allTextContents(),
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
