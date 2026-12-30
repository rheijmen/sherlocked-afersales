// The one path OS reads server to server (Rik, 2026-12-30): exempt from the IP whitelist for GET only.
// Kept apart from os-status.ts so the proxy imports no server code.

export const OS_STATUS_PATH = "/api/readers/status";

/** Exactly GET /api/readers/status: no trailing slash, no sub-path, no other method. */
export const isOsStatusRequest = (method: string, pathname: string): boolean => method === "GET" && pathname === OS_STATUS_PATH;
