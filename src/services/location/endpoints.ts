import { LocationError } from "./errors";
import type { EndpointConfig } from "./types";

const BLOCKED_QUERY_KEYS = ["access_token", "refresh_token", "token", "apikey", "api_key"];

export function assertHttpsEndpoint(url: string, field: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new LocationError("endpoint-invalid", `${field} is not a valid URL.`);
  }
  for (const key of BLOCKED_QUERY_KEYS) {
    if (parsed.searchParams.has(key)) {
      throw new LocationError(
        "endpoint-invalid",
        `${field} must not carry tokens in the query string. Send the player token in the Authorization header.`,
      );
    }
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "https:") {
    return;
  }
  if (parsed.protocol === "http:" && local) {
    return;
  }
  throw new LocationError("endpoint-invalid", `${field} must use HTTPS.`);
}

export function assertNoServiceRole(endpoint: EndpointConfig): void {
  const values = [
    ...Object.values(endpoint.extraHeaders ?? {}),
    ...Object.values(endpoint.refreshHeaders ?? {}),
    ...Object.values(endpoint.renewHeaders ?? {}),
  ];
  for (const value of values) {
    if (value.startsWith("sb_secret_") || value.includes("service_role")) {
      throw new LocationError(
        "endpoint-invalid",
        "Do not put a service-role key in the location client. Use the anon key and the player access token.",
      );
    }
  }
}

export function sanitizeHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!headers) {
    return undefined;
  }
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "authorization") {
      continue;
    }
    next[key] = value;
  }
  return next;
}
