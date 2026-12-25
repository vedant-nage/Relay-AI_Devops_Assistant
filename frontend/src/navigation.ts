export const pages = [
  ["overview", "Overview"],
  ["applications", "Applications"],
  ["infrastructure", "Infrastructure"],
  ["monitoring", "Monitoring"],
  ["incidents", "Incidents"],
  ["deployments", "Deployments"],
  ["assistant", "AI Assistant"],
  ["docker", "Docker"],
  ["kubernetes", "Kubernetes"],
  ["integrations", "Integrations"],
  ["approvals", "Approvals"],
  ["activity", "Activity"],
  ["notifications", "Notifications"],
  ["team", "Team"],
  ["settings", "Settings"],
  ["onboarding", "Onboarding"],
] as const;
export type Page = (typeof pages)[number][1];
export function pathFor(page: Page) {
  return "/app/" + (pages.find((x) => x[1] === page)?.[0] || "overview");
}
export function pageFor(path: string): Page {
  return pages.find((x) => "/app/" + x[0] === path)?.[1] || "Overview";
}
export function allowedPage(
  page: Page,
  shared: boolean,
  role: string | undefined,
  demo: boolean,
) {
  if (
    demo &&
    ["Applications", "Incidents", "Deployments", "Team", "Onboarding"].includes(
      page,
    )
  )
    return false;
  if (
    shared &&
    [
      "Applications",
      "Incidents",
      "Deployments",
      "Approvals",
      "Onboarding",
    ].includes(page)
  )
    return false;
  if (shared && page === "AI Assistant" && role !== "analyst") return false;
  return true;
}
export function parseAccountLink(hash: string) {
  const match = hash.match(/^#(reset|verify)=([a-f0-9]{64})$/);
  return match
    ? { action: match[1] as "reset" | "verify", token: match[2] }
    : null;
}

// Offline file previews retain hash routing. Hosted pages use clean paths.
const publicPaths = new Set([
  "/",
  "/login",
  "/register",
  "/forgot",
  "/resend",
  "/reset",
  "/verify",
  "/demo",
]);
export function legacyRoute(hash: string): string | null {
  if (!hash.startsWith("#/")) return null;
  const path = hash.slice(1);
  return publicPaths.has(path) ||
    pages.some(([slug]) => path === "/app/" + slug)
    ? path
    : null;
}

export function routeUrl(current: URL, path: string, offline = false): URL {
  const url = new URL(current);
  if (offline) url.hash = "#" + path;
  else {
    url.pathname = path;
    url.hash = "";
  }
  return url;
}

// In hash routing the workspace query lives outside the router. In browser
// routing it must follow every dashboard navigation; otherwise a shared
// workspace silently becomes the owner's personal workspace.
export function dashboardPath(page: Page, workspace: string, offline = false) {
  const path = pathFor(page);
  return !offline && workspace
    ? path + "?" + new URLSearchParams({ workspace }).toString()
    : path;
}
