export const providers = [
  "Docker",
  "AWS",
  "Kubernetes",
  "GitHub",
  "Website URL",
] as const;
export const stages = [
  {
    label: "Connect",
    title: "Connect your infrastructure",
    body: "Bring application and provider observations into one workspace.",
    event: "Docker inventory connected",
    status: "Connected",
  },
  {
    label: "Detect",
    title: "Spot the change",
    body: "An illustrative payment service begins returning connection errors after a deployment.",
    event: "Payment service latency rises",
    status: "Detected",
  },
  {
    label: "Diagnose",
    title: "Investigate with context",
    body: "Relay compares the deployment, logs and historical incident observations. Correlation is not proof of a root cause.",
    event: "Related incident found in memory",
    status: "Investigated",
  },
  {
    label: "Approve",
    title: "Review the suggested next step",
    body: "An owner reviews a suggested remediation before any supported action. This preview executes nothing.",
    event: "Review database pool configuration",
    status: "Awaiting approval",
  },
  {
    label: "Verify",
    title: "Check whether service recovered",
    body: "Two simulated health observations are healthy. In Relay, verification should be backed by actual observations.",
    event: "Two healthy observations recorded",
    status: "Recovered",
  },
] as const;
export type Space = "personal" | "team";
export const demoApps = {
  personal: [
    ["OrderFlow API", "Production", "Healthy", "124 ms"],
    ["Payment service", "Production", "Degraded", "486 ms"],
    ["Notification worker", "Production", "Healthy", "82 ms"],
  ],
  team: [
    ["Checkout API", "Production", "Healthy", "118 ms"],
    ["Inventory service", "Production", "Degraded", "412 ms"],
    ["Catalog API", "Staging", "Healthy", "102 ms"],
  ],
} as const;
