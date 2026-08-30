// Central place for the shared, multi-tenant Convex backend wiring. See
// convex/README.md for how this connects to BuildPilot's shared deployment.
import { ConvexHttpClient } from "convex/browser";

export const convexUrl = import.meta.env.VITE_CONVEX_URL?.trim();
export const siteId = import.meta.env.VITE_SITE_ID?.trim();

let httpClient: ConvexHttpClient | null = null;

/**
 * Lazily created client for one-off writes (the enquiry form) from
 * components that must also work when the deployment isn't configured.
 * Returns null when VITE_CONVEX_URL is unset.
 */
export function getConvexHttpClient(): ConvexHttpClient | null {
  if (!convexUrl) return null;
  if (!httpClient) httpClient = new ConvexHttpClient(convexUrl);
  return httpClient;
}
