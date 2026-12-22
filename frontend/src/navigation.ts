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
