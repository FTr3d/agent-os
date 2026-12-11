import { useSyncExternalStore, type ReactNode } from "react";

export const SURFACES = [
  "Notes",
  "Review",
  "Projects",
  "Kanban",
  "Work",
  "Chat",
  "Agents",
] as const;

export type Surface = (typeof SURFACES)[number];

export type WorkspaceLocation = {
  surface: Surface;
  workspaceId?: string;
  path?: string;
  /** Work task id, Projects project id, Kanban task id or Review proposal id. */
  entityId?: string;
  /** Chat session id. */
  sessionId?: string;
  /** Agents agent id. */
  agentId?: string;
  /** Projects status filter or Review proposal-status filter. */
  filter?: string;
  /** Review source filter token. */
  source?: string;
  /** Projects path/content search query. */
  query?: string;
  /** Projects "show archived" toggle. */
  archived?: boolean;
  /** Surface that opened Work, for contextual return. */
  origin?: Surface;
  /** Selected entity in the origin surface when Work was opened. */
  originId?: string;
  /** Projects filter/query/archive state to restore with contextual return. */
  originFilter?: string;
  originQuery?: string;
  originArchived?: boolean;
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
    (surface === "Work" ||
      surface === "Projects" ||
      surface === "Kanban" ||
      surface === "Review") &&
    isSafeId(location.entityId)
  ) {
    next.entityId = location.entityId;
  }
  if (surface === "Projects") {
    if (isSafeFilter(location.filter)) next.filter = location.filter;
    if (isSafeQuery(location.query)) next.query = location.query;
    if (location.archived === true) next.archived = true;
  }
  if (surface === "Review") {
    if (isSafeFilter(location.filter)) next.filter = location.filter;
    if (isSafeFilter(location.source)) next.source = location.source;
  }
  if (surface === "Work") {
    if (isSurface(location.origin) && location.origin !== "Work") {
      next.origin = location.origin;
    }
    if (isSafeId(location.originId)) next.originId = location.originId;
    if (isSafeFilter(location.originFilter)) {
      next.originFilter = location.originFilter;
    }
    if (isSafeQuery(location.originQuery))
      next.originQuery = location.originQuery;
    if (location.originArchived === true) next.originArchived = true;
  }
  if (surface === "Chat" && isSafeId(location.sessionId)) {
    next.sessionId = location.sessionId;
  }
  if (surface === "Agents" && isSafeId(location.agentId)) {
    next.agentId = location.agentId;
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
    (location.surface === "Work" ||
      location.surface === "Projects" ||
      location.surface === "Kanban" ||
      location.surface === "Review") &&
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
  if (location.surface === "Review") {
    const filter = url.searchParams.get("filter");
    if (isSafeFilter(filter)) location.filter = filter;
    const source = url.searchParams.get("source");
    if (isSafeFilter(source)) location.source = source;
  }
  if (location.surface === "Work") {
    const origin = url.searchParams.get("origin");
    if (isSurface(origin) && origin !== "Work") location.origin = origin;
    const originId = url.searchParams.get("originId");
    if (isSafeId(originId)) location.originId = originId;
    const originFilter = url.searchParams.get("originFilter");
    if (isSafeFilter(originFilter)) location.originFilter = originFilter;
    const originQuery = url.searchParams.get("originQuery");
    if (isSafeQuery(originQuery)) location.originQuery = originQuery;
    if (url.searchParams.get("originArchived") === "1") {
      location.originArchived = true;
    }
  }
  if (location.surface === "Chat") {
    const sessionId = url.searchParams.get("sessionId");
    if (isSafeId(sessionId)) location.sessionId = sessionId;
  }
  if (location.surface === "Agents") {
    const agentId = url.searchParams.get("agentId");
    if (isSafeId(agentId)) location.agentId = agentId;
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
    "agentId",
    "filter",
    "source",
    "query",
    "archived",
    "origin",
    "originId",
    "originFilter",
    "originQuery",
    "originArchived",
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
  if (location.agentId) url.searchParams.set("agentId", location.agentId);
  if (location.filter) url.searchParams.set("filter", location.filter);
  if (location.source) url.searchParams.set("source", location.source);
  if (location.query) url.searchParams.set("query", location.query);
  if (location.archived) url.searchParams.set("archived", "1");
  if (location.origin) url.searchParams.set("origin", location.origin);
  if (location.originId) url.searchParams.set("originId", location.originId);
  if (location.originFilter) {
    url.searchParams.set("originFilter", location.originFilter);
  }
  if (location.originQuery) {
    url.searchParams.set("originQuery", location.originQuery);
  }
  if (location.originArchived) url.searchParams.set("originArchived", "1");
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
