import axios from "axios";
declare global {
  interface Window {
    relayPreview?: (
      path: string,
      data?: unknown,
      method?: string,
    ) => Promise<any>;
  }
}
export const workspaceSelection = () =>
  new URLSearchParams(location.search).get("workspace") || "";

export function validateApiPath(path: string) {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes("#") ||
    /^[a-z][a-z\d+.-]*:/i.test(path)
  )
    throw new Error("Invalid API route.");
  const target = new URL(path, "https://relay.invalid/api/");
  if (
    target.origin !== "https://relay.invalid" ||
    !target.pathname.startsWith("/api/")
  )
    throw new Error("Invalid API route.");
}

const client = axios.create({
  baseURL: "/api/",
  timeout: 90000,
  withCredentials: true,
  headers: { "X-Copilot": "web", "Content-Type": "application/json" },
});
let logoutInProgress = false;

export async function api(
  path: string,
  data?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<any> {
  if (window.relayPreview) return window.relayPreview(path, data, method);
  // Only relative API paths can be requested; cookies and workspace selection
  // stay within the existing same-origin authorization boundary.
  validateApiPath(path);
  const workspace = workspaceSelection();
  if (path === "logout") logoutInProgress = true;
  try {
    const response = await client.request({
      url: path,
      method: method || (data ? "POST" : "GET"),
      data: data === null ? undefined : data,
      headers: workspace ? { "X-Relay-Workspace": workspace } : {},
      signal,
    });
    return response.data;
  } catch (error) {
    if (path === "logout") logoutInProgress = false;
    if (axios.isAxiosError(error)) {
      if (
        !logoutInProgress &&
        error.response?.status === 401 &&
        (!path.startsWith("auth/") ||
          path === "auth/profile" ||
          path === "auth/change-password") &&
        path !== "session"
      ) {
        // The current session is no longer authorized. Reload without
        // retaining the old workspace in client-side component state.
        location.reload();
      }
      if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT")
        throw new Error(
          "Request timed out. Refresh state before retrying a change.",
        );
      throw new Error(
        error.response?.data?.error ||
          "Could not reach Relay. Try again in a moment.",
      );
    }
    throw error;
  }
}
