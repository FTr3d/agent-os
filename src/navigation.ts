import { useSyncExternalStore, type ReactNode } from "react";

export const SURFACES = [
  "Notes",
  "Projects",
  "Kanban",
  "Chat",
] as const;

export type Surface = (typeof SURFACES)[number];

export type WorkspaceLocation = {
  surface: Surface;
  workspaceId?: string;
  path?: string;
  /** Projects project id or Kanban task id. */
  entityId?: string;
  /** Chat session id. */
  sessionId?: string;
  /** Projects status filter. */
  filter?: string;
  /** Projects path/content search query. */
  query?: string;
  /** Projects "show archived" toggle. */
  archived?: boolean;
};

export function isSurface(value: unknown): value is Surface {
  return (
    typeof value === "string" && (SURFACES as readonly string[]).includes(value)
  );
}

const SAFE_ID = /^[A-Za-z0-9](?:[A-Za-z0-9._:-]{0,127})$/;
const SAFE_FILTER = /^[a-z][a-z0-9-]{0,23}$/;

export function isSafeId(value: unknown): value is string {
  return typeof value === "string" && SAFE_ID.test(value);
}

/** Projects status filters currently use short lowercase tokens. */
export function isSafeFilter(value: unknown): value is string {
  return typeof value === "string" && SAFE_FILTER.test(value);
}

/**
 * Free-text surface query state, bounded and free of control bytes. Word
 * separators (including a trailing space while typing a multiword filter)
 * are preserved so the visible input and the URL can round-trip together.
 */
export function isSafeQuery(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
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
  const surface = isSurface(location.surface) ? location.surface : "Notes";
  const next: WorkspaceLocation = { surface };
  if (isSafeId(location.workspaceId)) next.workspaceId = location.workspaceId;
  if (surface === "Notes" && isSafeNotePath(location.path)) {
    next.path = location.path;
  }
  if (
    (surface === "Projects" || surface === "Kanban") &&
    isSafeId(location.entityId)
  ) {
    next.entityId = location.entityId;
  }
  if (surface === "Projects") {
    if (isSafeFilter(location.filter)) next.filter = location.filter;
    if (isSafeQuery(location.query)) next.query = location.query;
    if (location.archived === true) next.archived = true;
  }
  if (surface === "Chat" && isSafeId(location.sessionId)) {
    next.sessionId = location.sessionId;
  }
  return next;
}

export function readLocation(url: URL): WorkspaceLocation {
  const requested = url.searchParams.get("surface");
  const known = isSurface(requested);
  const location: WorkspaceLocation = {
    surface: known ? (requested as Surface) : "Notes",
  };
  const workspaceId = url.searchParams.get("workspaceId");
  if (isSafeId(workspaceId)) location.workspaceId = workspaceId;
  // An unknown surface falls back to Notes but keeps no payload: a crafted
  // deep link must not inherit parameters the user never addressed.
  const path = url.searchParams.get("path");
  if (known && location.surface === "Notes" && isSafeNotePath(path)) {
    location.path = path;
  }
  const entityId = url.searchParams.get("entityId");
  if (
    (location.surface === "Projects" ||
      location.surface === "Kanban") &&
    isSafeId(entityId)
  ) {
    location.entityId = entityId;
  }
  if (location.surface === "Projects") {
    const filter = url.searchParams.get("filter");
    if (isSafeFilter(filter)) location.filter = filter;
    const query = url.searchParams.get("query");
    if (isSafeQuery(query)) location.query = query;
    if (url.searchParams.get("archived") === "1") location.archived = true;
  }
  if (location.surface === "Chat") {
    const sessionId = url.searchParams.get("sessionId");
    if (isSafeId(sessionId)) location.sessionId = sessionId;
  }
  return location;
}

function hrefFor(location: WorkspaceLocation): string {
  const url = new URL(window.location.href);
  for (const key of [
    "surface",
    "workspaceId",
    "path",
    "entityId",
    "sessionId",
    "filter",
    "query",
    "archived",
  ]) {
    url.searchParams.delete(key);
  }
  url.searchParams.set("surface", location.surface);
  if (location.workspaceId) {
    url.searchParams.set("workspaceId", location.workspaceId);
  }
  if (location.path) url.searchParams.set("path", location.path);
  if (location.entityId) url.searchParams.set("entityId", location.entityId);
  if (location.sessionId) url.searchParams.set("sessionId", location.sessionId);
  if (location.filter) url.searchParams.set("filter", location.filter);
  if (location.query) url.searchParams.set("query", location.query);
  if (location.archived) url.searchParams.set("archived", "1");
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

/* ------------------------------------------------------------------------- *
 * Panel state (Task 4). One `open`/`closed` preference per surface, stored
 * under `agent-os-panel:<surface>`. Storage is best-effort: private-mode
 * browsers throw on access, and the panel must keep working with the
 * width-based default instead of the stored choice.
 * ----------------------------------------------------------------------- */

const PANEL_KEY_PREFIX = "agent-os-panel:";

/** Viewport width at or above which the panel defaults to open. */
export const PANEL_WIDE_MIN_PX = 1100;

/** Stored preference for a surface, or null when nothing (valid) is stored. */
export function readPanelPreference(surface: Surface): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PANEL_KEY_PREFIX + surface);
    if (raw === "open") return true;
    if (raw === "closed") return false;
    return null;
  } catch {
    return null;
  }
}

export function writePanelPreference(surface: Surface, open: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PANEL_KEY_PREFIX + surface,
      open ? "open" : "closed",
    );
  } catch {
    /* Private mode: the choice still applies for this session. */
  }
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

/* -------------------------------------------------------------------------
 * Shell command slot (Task 5, ported from the Notes branch). App registers
 * the palette's actions here; surfaces can register theirs later without
 * editing the palette or the shell. The palette carries navigation, note and
 * task search, and non-destructive creates only: a command that writes
 * destructively belongs to its surface, where the confirmation lives.
 * ---------------------------------------------------------------------- */

export type ShellCommand = {
  id: string;
  title: string;
  hint?: string;
  run: () => void | Promise<void>;
};

const commandRegistry = new Map<string, ShellCommand>();
const commandListeners = new Set<() => void>();
let commandSnapshot: readonly ShellCommand[] = [];

function refreshCommands() {
  commandSnapshot = [...commandRegistry.values()];
  for (const listener of commandListeners) listener();
}

function subscribeCommands(listener: () => void) {
  commandListeners.add(listener);
  return () => commandListeners.delete(listener);
}

export function registerShellCommand(command: ShellCommand): () => void {
  commandRegistry.set(command.id, command);
  refreshCommands();
  return () => {
    if (commandRegistry.get(command.id) === command) {
      commandRegistry.delete(command.id);
      refreshCommands();
    }
  };
}

export function resetShellCommands(): void {
  commandRegistry.clear();
  refreshCommands();
}

export function useShellCommands(): readonly ShellCommand[] {
  return useSyncExternalStore(
    subscribeCommands,
    () => commandSnapshot,
    () => commandSnapshot,
  );
}

/* -------------------------------------------------------------------------
 * Sidebar rail host. Notes renders its file tree inside the shell sidebar;
 * the sidebar publishes the host element so the surface can portal into it.
 * A surface rendered without the shell (tests) gets null and renders inline.
 * ---------------------------------------------------------------------- */

let notesRailHost: HTMLElement | null = null;
const notesRailListeners = new Set<() => void>();

export function registerNotesRailHost(host: HTMLElement | null): void {
  if (notesRailHost === host) return;
  notesRailHost = host;
  for (const listener of notesRailListeners) listener();
}

export function useNotesRailHost(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      notesRailListeners.add(listener);
      return () => notesRailListeners.delete(listener);
    },
    () => notesRailHost,
    () => null,
  );
}

/* ------------------------------------------------------------------------- *
 * Panel-header tabs host. Same contract as the rail host above: the shell
 * publishes a slot in the panel header and the Notes surface portals its view
 * tabs (Notes | Archive | Sessions) into it. A surface rendered without the
 * shell, or in the phone layout, gets null / keeps the row inline.
 * ---------------------------------------------------------------------- */

let notesTabsHost: HTMLElement | null = null;
const notesTabsListeners = new Set<() => void>();

export function registerNotesTabsHost(host: HTMLElement | null): void {
  if (notesTabsHost === host) return;
  notesTabsHost = host;
  for (const listener of notesTabsListeners) listener();
}

export function useNotesTabsHost(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      notesTabsListeners.add(listener);
      return () => notesTabsListeners.delete(listener);
    },
    () => notesTabsHost,
    () => null,
  );
}

/* -------------------------------------------------------------------------
 * Page-strip host. The universal page tab strip lives in the workspace
 * component (it needs the editor machinery to follow, close and create), but
 * it must be visible over EVERY page — the workspace stays mounted behind
 * other surfaces, so a fixed host in the shell's content area receives the
 * strip by portal. Same contract as the rail/tabs hosts above: the shell
 * publishes a slot, the workspace portals the strip into it, and shell-less
 * (or phone) renders fall back to keeping the strip inline.
 * ---------------------------------------------------------------------- */

let pageStripHost: HTMLElement | null = null;
const pageStripListeners = new Set<() => void>();

export function registerPageStripHost(host: HTMLElement | null): void {
  if (pageStripHost === host) return;
  pageStripHost = host;
  for (const listener of pageStripListeners) listener();
}

export function usePageStripHost(): HTMLElement | null {
  return useSyncExternalStore(
    (listener) => {
      pageStripListeners.add(listener);
      return () => pageStripListeners.delete(listener);
    },
    () => pageStripHost,
    () => null,
  );
}
