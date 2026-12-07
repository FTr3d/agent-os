import { useSyncExternalStore, type ReactNode } from "react";

export const SURFACES = [
  "Today",
  "Notes",
  "Review",
  "Projects",
  "Kanban",
  "Work",
] as const;

export type Surface = (typeof SURFACES)[number];

export type WorkspaceLocation = {
  surface: Surface;
  workspaceId?: string;
  path?: string;
  entityId?: string;
};

export function isSurface(value: unknown): value is Surface {
  return (
    typeof value === "string" && (SURFACES as readonly string[]).includes(value)
  );
}

const SAFE_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/;

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID.test(value);
}

/**
 * Notes paths are workspace-relative. Reject traversal, absolute paths,
 * backslashes, control bytes and empty segments before a URL or component
 * can request a file.
 */
export function isSafeNotePath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!value || value.length > 1024 || value.trim() !== value) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  if (value.includes("\\") || value.startsWith("/")) return false;
  if (/^[A-Za-z]:/.test(value)) return false;
  const parts = value.split("/");
  return parts.every(
    (part) =>
      part.length > 0 && part !== "." && part !== ".." && !part.startsWith("~"),
  );
}

export function normalizeLocation(
  location: WorkspaceLocation,
): WorkspaceLocation {
  const surface = isSurface(location.surface) ? location.surface : "Today";
  const next: WorkspaceLocation = { surface };
  if (isSafeId(location.workspaceId)) next.workspaceId = location.workspaceId;
  if (surface === "Notes" && isSafeNotePath(location.path)) {
    next.path = location.path;
  }
  if (surface === "Work" && isSafeId(location.entityId)) {
    next.entityId = location.entityId;
  }
  return next;
}

export function readLocation(url: URL): WorkspaceLocation {
  const location: WorkspaceLocation = {
    surface: isSurface(url.searchParams.get("surface"))
      ? (url.searchParams.get("surface") as Surface)
      : "Today",
  };
  const workspaceId = url.searchParams.get("workspaceId");
  if (isSafeId(workspaceId)) location.workspaceId = workspaceId;
  const path = url.searchParams.get("path");
  if (location.surface === "Notes" && isSafeNotePath(path)) {
    location.path = path;
  }
  const entityId = url.searchParams.get("entityId");
  if (location.surface === "Work" && isSafeId(entityId)) {
    location.entityId = entityId;
  }
  return location;
}

function hrefFor(location: WorkspaceLocation): string {
  const url = new URL(window.location.href);
  for (const key of ["surface", "workspaceId", "path", "entityId"]) {
    url.searchParams.delete(key);
  }
  url.searchParams.set("surface", location.surface);
  if (location.workspaceId) {
    url.searchParams.set("workspaceId", location.workspaceId);
  }
  if (location.path) url.searchParams.set("path", location.path);
  if (location.entityId) url.searchParams.set("entityId", location.entityId);
  return url.pathname + url.search + url.hash;
}

export function writeLocation(
  location: WorkspaceLocation,
  replace = false,
): void {
  if (typeof window === "undefined") return;
  const href = hrefFor(normalizeLocation(location));
  if (
    href ===
    window.location.pathname + window.location.search + window.location.hash
  ) {
    return;
  }
  window.history[replace ? "replaceState" : "pushState"]({}, "", href);
}

/* -------------------------------------------------------------------------
 * Minimal utility slot. Later surface work can register Permissions,
 * History or Repository overlays here without editing App or Sidebar.
 * ---------------------------------------------------------------------- */

export type ShellUtility = {
  id: string;
  label: string;
  description?: string;
  status?: "available" | "planned";
  run?: () => void;
  /** Hosted in the shared utility dialog; receives a close callback. */
  render?: (close: () => void) => ReactNode;
};

const utilityRegistry = new Map<string, ShellUtility>();
const utilityListeners = new Set<() => void>();
let utilitySnapshot: readonly ShellUtility[] = [];

function refreshUtilities() {
  utilitySnapshot = [...utilityRegistry.values()];
  for (const listener of utilityListeners) listener();
}

function subscribeUtilities(listener: () => void) {
  utilityListeners.add(listener);
  return () => utilityListeners.delete(listener);
}

export function registerShellUtility(utility: ShellUtility): () => void {
  utilityRegistry.set(utility.id, utility);
  refreshUtilities();
  return () => {
    if (utilityRegistry.get(utility.id) === utility) {
      utilityRegistry.delete(utility.id);
      refreshUtilities();
    }
  };
}

export function resetShellUtilities(): void {
  utilityRegistry.clear();
  refreshUtilities();
}

export function useShellUtilities(): readonly ShellUtility[] {
  return useSyncExternalStore(
    subscribeUtilities,
    () => utilitySnapshot,
    () => utilitySnapshot,
  );
}
