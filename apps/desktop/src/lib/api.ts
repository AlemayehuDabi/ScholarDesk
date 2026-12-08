import createClient, { type Client } from "openapi-fetch";
import { getBackendInfo } from "./backend";
import type { paths } from "./api-types";

let client: Promise<Client<paths>> | null = null;

/** Typed client generated from the backend OpenAPI spec (`pnpm api:gen`). */
export function api(): Promise<Client<paths>> {
  client ??= getBackendInfo().then(({ baseUrl, token }) =>
    createClient<paths>({ baseUrl, headers: { Authorization: `Bearer ${token}` } }),
  );
  return client;
}

export function resetApiClientForTests(): void {
  client = null;
}

/** Unwrap an openapi-fetch result or throw a readable error. */
export function unwrap<T>(res: { data?: T; error?: unknown; response: Response }): T {
  if (res.error !== undefined || res.data === undefined) {
    const detail = (res.error as { detail?: unknown } | undefined)?.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${res.response.status})`);
  }
  return res.data;
}
