const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { StaticRouter } = require("react-router-dom");
const { QueryClient, QueryClientProvider } = require("@tanstack/react-query");
const { buildSync } = require("esbuild");
const source = buildSync({
  stdin: {
    contents: `
      export * from "./src/navigation";
      export * from "./src/api";
      export {authSchema, default as Auth} from "./src/public/Auth";
      export {Landing, Header, Footer, ProductDemo} from "./src/public/Landing";
      export {Overview} from "./src/Overview";
      export * from "./src/WebsiteViews";
      export {Onboarding} from "./src/Onboarding";
      export {workspaceOptions, default as WorkspaceMenu} from "./src/WorkspaceMenu";
      export {default as RoleMenu} from "./src/RoleMenu";
      export {createKubernetesManifest} from "./src/ConnectorSetup";
    `,
    resolveDir: path.resolve(__dirname, ".."),
    loader: "ts",
  },
  bundle: true,
  write: false,
  platform: "node",
  format: "cjs",
  packages: "external",
}).outputFiles[0].text;
const modulePath = path.join(__dirname, "__relay-test-bundle.cjs");
const compiled = new Module(modulePath, module);
compiled.filename = modulePath;
compiled.paths = module.paths;
compiled._compile(source, modulePath);
const {
  pages,
  pathFor,
  pageFor,
  allowedPage,
  parseAccountLink,
  legacyRoute,
  routeUrl,
  dashboardPath,
  validateApiPath,
  authSchema,
  Landing,
  Header,
  Footer,
  Auth,
  ProductDemo,
  Overview,
  WebsiteMonitoring,
  WebsiteTimeline,
  WebsiteAssistant,
  WebsiteDeployments,
  WebsiteNotifications,
  websiteDiagnosis,
  Onboarding,
  workspaceOptions,
  WorkspaceMenu,
  RoleMenu,
  createKubernetesManifest,
} = compiled.exports;
const h = React.createElement;
const noop = () => {};
function render(component, url = "/") {
  return renderToStaticMarkup(h(StaticRouter, { location: url }, component));
}

test("dashboard routes round-trip and role gates preserve owner-only operations", () => {
  for (const [, label] of pages) assert.equal(pageFor(pathFor(label)), label);
  for (const page of [
    "Applications",
    "Incidents",
    "Deployments",
    "Approvals",
    "Onboarding",
  ]) {
    assert.equal(allowedPage(page, true, "viewer", false), false);
    assert.equal(allowedPage(page, true, "analyst", false), false);
    assert.equal(allowedPage(page, false, "owner", false), true);
  }
  assert.equal(allowedPage("AI Assistant", true, "viewer", false), false);
  assert.equal(allowedPage("AI Assistant", true, "analyst", false), true);
  assert.equal(allowedPage("Incidents", false, "owner", true), false);
});
test("email tokens use the original route format and reject malformed fragments", () => {
  const fixture = "a".repeat(64);
  assert.deepEqual(parseAccountLink("#verify=" + fixture), {
    action: "verify",
    token: fixture,
  });
  assert.deepEqual(parseAccountLink("#reset=" + fixture), {
    action: "reset",
    token: fixture,
  });
  for (const hash of [
    "#/reset",
    "#/login",
    "#verify=x",
    "#reset=" + fixture + "&x=1",
  ])
    assert.equal(parseAccountLink(hash), null);
});
test("API client rejects non-API routes and permits existing endpoint query strings", () => {
  for (const value of [
    "",
    "/api/state",
    "//example.test",
    "https://example.test",
    "../outside",
    "%2e%2e/outside",
    "state#token",
    "\\\\example.test",
  ])
    assert.throws(() => validateApiPath(value), /Invalid API route/);
  for (const value of [
    "state",
    "auth/login",
    "metrics/abc?resource=container&minutes=60",
    "incidents/abc/github",
    "actions/abc",
  ])
    assert.doesNotThrow(() => validateApiPath(value));
});
test("auth validation preserves required invite and matching password controls", () => {
  const account = {
    email: "fixture@example.test",
    password: "fixture-password-123",
  };
  assert.ok(authSchema("login", false).safeParse(account).success);
  assert.equal(authSchema("register", true).safeParse(account).success, false);
  assert.ok(
    authSchema("register", true).safeParse({
      ...account,
      invite: "fixture-invite",
    }).success,
  );
  assert.equal(
    authSchema("reset", false).safeParse({
      password: account.password,
      confirmPassword: "mismatch",
    }).success,
    false,
  );
  assert.ok(
    authSchema("verify", false).safeParse({
      password: account.password,
      confirmPassword: account.password,
    }).success,
  );
  assert.ok(
    authSchema("forgot", false).safeParse({ email: account.email }).success,
  );
});
test("landing and auth render product preview, actual auth links, and tokenless recovery guidance", () => {
  const html = render(
    h(
      React.Fragment,
      null,
      h(Header, { theme: "light", onTheme: noop }),
      h(Landing),
      h(Footer),
    ),
  );
  assert.match(html, /Know what broke/);
  assert.match(html, /Sample data/);
  assert.match(html, /href="\/register"/);
  assert.match(html, /href="\/login"/);
  assert.match(render(h(ProductDemo)), /No infrastructure is connected/);
  const auth = render(
    h(Auth, {
      mode: "register",
      session: { invite: true, demo: true, emailEnabled: true },
      accountLink: null,
      notice: "",
      onLogin: noop,
      onNotice: noop,
      onAccountLinkDone: noop,
    }),
    "/register",
  );
  assert.match(auth, /Invitation code/);
  assert.match(auth, /Create account/);
  assert.doesNotMatch(auth, /Simulate email verification/);
  const forgot = render(
    h(Auth, {
      mode: "forgot",
      session: { emailEnabled: true },
      accountLink: null,
      notice: "",
      onLogin: noop,
      onNotice: noop,
      onAccountLinkDone: noop,
    }),
    "/forgot",
  );
  assert.match(forgot, /href="\/resend"/);
  assert.match(forgot, /Resend verification email/);
  const reset = render(
    h(Auth, {
      mode: "reset",
      session: {},
      accountLink: null,
      notice: "",
      onLogin: noop,
      onNotice: noop,
      onAccountLinkDone: noop,
    }),
    "/reset",
  );
  assert.match(
    reset,
    /Open the verification or password reset link from your email/,
  );
  assert.match(
    render(h(Onboarding, { onConnect: noop, onTeam: noop, onSkip: noop })),
    /personal workspace/,
  );
});
test("overview renders actual inventory and empty/partial states, not mock production rows", () => {
  global.location = { search: "" };
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const props = {
    links: [],
    rows: [],
    online: [],
    problems: [],
    snap: {},
    api: async () => {
      throw Error("SSR must not fetch");
    },
    user: { id: "fixture" },
    sharedWorkspace: false,
    onConnect: noop,
    onTeam: noop,
    onInfrastructure: noop,
    onMonitor: noop,
  };
  const view = (p) =>
    renderToStaticMarkup(
      h(QueryClientProvider, { client: queryClient }, h(Overview, p)),
    );
  assert.match(view(props), /No infrastructure connected/);
  const link = { _id: "fixture-link", name: "Fixture Docker", kind: "Docker" };
  const resource = {
    id: "r1",
    name: "fixture-api",
    type: "Container",
    state: "running",
    l: link,
  };
  const website = {
    id: "site",
    name: "Fixture website",
    health: "unknown",
    blocked: false,
    samples: [],
    uptime: null,
    status: null,
    latency: null,
  };
  const websiteOnly = view({ ...props, websites: [website] });
  assert.match(websiteOnly, /Fixture website/);
  assert.doesNotMatch(
    websiteOnly,
    /No infrastructure connected|Resource CPU usage/,
  );
  const populated = view({
    ...props,
    links: [link],
    websites: [website],
    online: [link],
    rows: [resource],
  });
  assert.match(populated, /Fixture website/);
  assert.match(populated, /fixture-api/);
  assert.match(populated, /Fixture Docker/);
  assert.doesNotMatch(populated, /Payment service/);
  const unavailable = view({ ...props, links: [link] });
  assert.match(unavailable, /Some connections unavailable/);
  queryClient.clear();
  delete global.location;
});

test("workspace switcher preserves accessible personal/shared choices without native select", () => {
  const shared = [{ owner: "team-a", label: "Team A", role: "viewer" }];
  assert.deepEqual(workspaceOptions(shared, ""), [
    { value: "", label: "My workspace" },
    { value: "team-a", label: "Team A · viewer" },
  ]);
  assert.deepEqual(
    workspaceOptions(shared, "pending-team").map((o) => o.value),
    ["", "pending-team", "team-a"],
  );
  assert.deepEqual(
    workspaceOptions(shared, "team-a").map((o) => o.value),
    ["", "team-a"],
  );
  const html = render(
    h(WorkspaceMenu, { shared, value: "team-a", onChange: noop }),
  );
  assert.match(html, /aria-label="Choose workspace"/);
  assert.match(html, /Team A · viewer/);
  assert.doesNotMatch(html, /<select/);
});

test("team role selector renders a neutral button, not a native select or submit", () => {
  for (const [value, name] of [
    ["viewer", "Viewer"],
    ["analyst", "Analyst"],
  ]) {
    const html = render(h(RoleMenu, { value, onChange: noop }));
    assert.match(html, new RegExp('aria-label="Role: ' + name + '"'));
    assert.match(html, /type="button"/);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, /<select/);
  }
  assert.match(
    render(h(RoleMenu, { value: "viewer", disabled: true, onChange: noop })),
    /disabled=""/,
  );
});

test("hosted routes are clean, legacy bookmarks migrate safely, and shared workspace stays selected", () => {
  for (const name of [
    "/",
    "/login",
    "/register",
    "/forgot",
    "/resend",
    "/reset",
    "/verify",
    "/demo",
    ...pages.map(([slug]) => "/app/" + slug),
  ]) {
    assert.equal(legacyRoute("#" + name), name);
    const old = new URL(
      "https://relay.example.invalid/?workspace=fixture#" + name,
    );
    const migrated = routeUrl(old, name);
    assert.equal(migrated.pathname, name);
    assert.equal(migrated.hash, "");
    assert.equal(migrated.searchParams.get("workspace"), "fixture");
  }
  for (const bad of [
    "#//evil.example.invalid",
    "#/api/session",
    "#/app/unknown",
    "#/login?next=evil",
    "#verify=" + "a".repeat(64),
  ])
    assert.equal(legacyRoute(bad), null);
  assert.equal(
    dashboardPath("Monitoring", "team-id"),
    "/app/monitoring?workspace=team-id",
  );
  assert.equal(dashboardPath("Overview", ""), "/app/overview");
  assert.equal(dashboardPath("Monitoring", "team-id", true), "/app/monitoring");
  const offline = routeUrl(
    new URL("file:///tmp/Relay-preview.html"),
    "/app/overview",
    true,
  );
  assert.equal(offline.pathname, "/tmp/Relay-preview.html");
  assert.equal(offline.hash, "#/app/overview");
  const email = routeUrl(
    new URL("https://relay.example.invalid/#verify=" + "a".repeat(64)),
    "/verify",
  );
  assert.equal(email.href, "https://relay.example.invalid/verify");
});

test("website-only views report measured evidence, blocked checks and deployment associations without infrastructure", () => {
  const w = {
    id: "site",
    generation: "g1",
    name: "Fixture website",
    url: "https://fixture.example.org/",
    health: "failed",
    blocked: false,
    checkedAt: 2000,
    status: 503,
    latency: 14,
    uptime: 50,
    reference: "fixture-ref",
    samples: [
      { at: 1000, ok: true, status: 200, latency: 12 },
      { at: 2000, ok: false, status: 503, latency: 14 },
    ],
    events: [
      {
        at: 2000,
        kind: "incident",
        correlation: { sha: "a".repeat(40), minutes: 1 },
      },
    ],
    github: {
      repo: "owner/repo",
      environment: "production",
      syncedAt: 1000,
      events: [
        {
          id: "d",
          kind: "deployment",
          label: "GitHub deployment succeeded",
          sha: "a".repeat(40),
          at: 1000,
        },
      ],
    },
  };
  assert.match(render(h(WebsiteMonitoring, { website: w })), /HTTP 503/);
  assert.match(render(h(WebsiteMonitoring, { website: w })), /50.0%/);
  assert.match(
    render(h(WebsiteTimeline, { website: w })),
    /Temporal association, not proof of cause/,
  );
  assert.match(
    render(h(WebsiteAssistant, { website: w, onApplications: noop })),
    /website failure has been confirmed/,
  );
  assert.match(
    websiteDiagnosis({ ...w, blocked: true }),
    /not evidence of an outage/,
  );
  assert.match(websiteDiagnosis({ ...w, samples: [] }), /No health checks/);
  assert.match(
    render(h(WebsiteDeployments, { website: w, api: noop, refresh: noop })),
    /owner\/repo/,
  );
  assert.match(
    render(
      h(WebsiteNotifications, {
        websites: [w],
        enabled: false,
        emailVerified: false,
      }),
    ),
    /Failure confirmed/,
  );
  assert.doesNotMatch(
    render(
      h(WebsiteNotifications, {
        websites: [w],
        enabled: false,
        emailVerified: false,
      }),
    ),
    /Sent/,
  );
});

test("Kubernetes manifest is namespace-scoped, uses only pod read RBAC, and mounts the pairing code as a secret", () => {
  const input = {
    namespace: "staging",
    origin: "https://relay.example.org",
    code: "a".repeat(48),
    script: "// kubernetes.default.svc",
  };
  const result = createKubernetesManifest(input);
  assert.equal(result.kind, "List");
  assert.ok(result.items.every((x) => x.metadata.namespace === "staging"));
  const role = result.items.find((x) => x.kind === "Role");
  assert.deepEqual(role.rules, [
    { apiGroups: [""], resources: ["pods"], verbs: ["get", "list"] },
  ]);
  assert.equal(
    result.items.some((x) => x.kind.startsWith("Cluster")),
    false,
  );
  const deployment = result.items.find((x) => x.kind === "Deployment");
  const pod = deployment.spec.template.spec;
  assert.equal(pod.securityContext.runAsNonRoot, true);
  assert.equal(pod.containers[0].securityContext.readOnlyRootFilesystem, true);
  assert.equal(
    pod.containers[0].securityContext.allowPrivilegeEscalation,
    false,
  );
  assert.doesNotMatch(JSON.stringify(deployment), new RegExp(input.code));
  assert.equal(
    result.items.find((x) => x.kind === "Secret").stringData.code,
    input.code,
  );
  assert.throws(() =>
    createKubernetesManifest({ ...input, namespace: "bad/namespace" }),
  );
  assert.throws(() =>
    createKubernetesManifest({ ...input, origin: "http://relay.example.org" }),
  );
});
