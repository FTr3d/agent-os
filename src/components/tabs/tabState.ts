/**
 * Pure tab model for the surface's universal page strip (task 1 of the
 * 2026-12-11 tab-navigation plan).
 *
 * The model is deliberately small: an ordered list of open tabs, each carrying
 * a page reference and its title, plus the id of the active tab. Everything
 * the strip promises lives here and nowhere else:
 *
 * - `openOrFocus` opens a page or focuses its existing tab — the same
 *   reference never produces two tabs (rail rows, strip icons, wikilinks,
 *   the palette and deep links all go through it).
 * - `closeTab` removes one tab; closing the active tab activates its right
 *   neighbour, else its left, else the workspace is empty again.
 * - `activate`, `reorder` and `retitle` are the plain in-place operations;
 *   a tab's id is generated once and stable for its lifetime, so focus,
 *   close and reorder never depend on the reference.
 * - `dropUnresolvable` is the persistence-time honesty rule: a tab whose page
 *   fails to resolve is dropped, not silently kept.
 * - `followRename` reconciles renames: every note tab showing the moved path
 *   follows it — ref AND title — so a tab never keeps identifying as a path
 *   that no longer exists (a stale identity 404s on activation). The plan's
 *   "retitle on rename" acceptance is implemented as this ref rewrite plus
 *   the derived title; a title-only update would leave the tab pointing at a
 *   dead path.
 *
 * Pure and DOM-free, like `notes/paneState.ts` before it. Titles are stored
 * on the tab (not derived at render time) because a session page's title is
 * only known once its data loads; `retitle` sets it in place.
 *
 * shortcut: the open tab set is session state here; per-workspace persistence
 * (restore on reload, resolve-once-retry-once before `dropUnresolvable`)
 * belongs to the app layer (task 6), never to this module.
 */

/**
 * A surface home page. The three other launches are pure pages; the notes
 * home joins them as the notes list's own page (the strip's Notes icon opens
 * the list itself — the file rail's view of the workspace — as its default
 * page), so every strip icon has a page it can open or focus.
 */
export type SurfacePage = "Notes" | "Projects" | "Kanban" | "Chat";

/** What a tab shows. Kinds beyond `note` open once their surfaces wire in. */
export type PageRef =
  | { kind: "note"; path: string }
  | { kind: "surface"; surface: SurfacePage }
  | { kind: "session"; id: string };

/** One open page. The id is generated once and never changes. */
export type Tab = {
  id: string;
  ref: PageRef;
  title: string;
};

export type TabState = {
  tabs: Tab[];
  /** The focused tab, or null while no page is open. */
  activeId: string | null;
};

export type TabAction =
  | { type: "openOrFocus"; ref: PageRef; title?: string }
  | { type: "closeTab"; id: string }
  | { type: "activate"; id: string }
  | { type: "reorder"; from: number; to: number }
  | { type: "retitle"; id: string; title: string }
  | { type: "dropUnresolvable"; ids: readonly string[] }
  | { type: "rename"; from: string; to: string }
  | { type: "reset" };

/** No pages open. The strip shows only its trailing `+`. */
export function initialTabState(): TabState {
  return { tabs: [], activeId: null };
}

/**
 * Identity of a page reference, for "never duplicate" checks. Two refs are
 * the same page exactly when kind and payload match.
 */
export function pageRefKey(ref: PageRef): string {
  switch (ref.kind) {
    case "note":
      return `note:${ref.path}`;
    case "surface":
      return `surface:${ref.surface}`;
    case "session":
      return `session:${ref.id}`;
  }
}

/** The filename part of a workspace path, extension included. */
function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

/** The title a tab carries when its caller supplies nothing better. */
export function pageRefTitle(ref: PageRef): string {
  switch (ref.kind) {
    case "note":
      return basename(ref.path);
    case "surface":
      return ref.surface;
    case "session":
      // The session's title is only known once its data loads; `retitle`
      // replaces this fallback in place.
      return "Chat session";
  }
}

/** Fail closed on malformed references: an invalid ref opens nothing. */
export function isPageRef(value: unknown): value is PageRef {
  if (typeof value !== "object" || value === null) return false;
  const ref = value as Partial<PageRef>;
  if (ref.kind === "note") {
    return typeof ref.path === "string" && ref.path.length > 0;
  }
  if (ref.kind === "surface") {
    return (
      ref.surface === "Notes" ||
      ref.surface === "Projects" ||
      ref.surface === "Kanban" ||
      ref.surface === "Chat"
    );
  }
  if (ref.kind === "session") {
    return typeof ref.id === "string" && ref.id.length > 0;
  }
  return false;
}

/** Smallest unused tab id — deterministic across runs (tab-1, tab-2, …). */
function nextTabId(state: TabState): string {
  const used = new Set(state.tabs.map((tab) => tab.id));
  for (let index = 1; ; index += 1) {
    const id = `tab-${index}`;
    if (!used.has(id)) return id;
  }
}

/**
 * Focus an existing tab for this page or open a new one at the end. An
 * invalid ref is a no-op, the same reference never opens twice, and a caller
 * that knows a better title than the derived default may pass one (only
 * used when the tab is actually created).
 */
export function openOrFocus(
  state: TabState,
  ref: PageRef,
  title?: string,
): TabState {
  if (!isPageRef(ref)) return state;
  const existing = state.tabs.find(
    (tab) => pageRefKey(tab.ref) === pageRefKey(ref),
  );
  if (existing) {
    if (state.activeId === existing.id) return state;
    return { ...state, activeId: existing.id };
  }
  const tab: Tab = {
    id: nextTabId(state),
    ref: { ...ref },
    title: title ?? pageRefTitle(ref),
  };
  return { tabs: [...state.tabs, tab], activeId: tab.id };
}

/**
 * Activate the tab that shifted into a removed tab's slot, else the one
 * before it, else nothing. `removedIndex` is the smallest removed position.
 */
function neighbourAfterRemoval(
  rest: Tab[],
  removedIndex: number,
): string | null {
  if (rest.length === 0) return null;
  return rest[Math.min(removedIndex, rest.length - 1)].id;
}

/** Close one tab; the neighbour rule decides the next active page. */
export function closeTab(state: TabState, id: string): TabState {
  const index = state.tabs.findIndex((tab) => tab.id === id);
  if (index === -1) return state;
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (state.activeId !== id) return { ...state, tabs };
  return {
    tabs,
    activeId: neighbourAfterRemoval(tabs, index),
  };
}

/** Focus a tab. Unknown ids and the current focus are no-ops. */
export function activate(state: TabState, id: string): TabState {
  if (state.activeId === id) return state;
  return state.tabs.some((tab) => tab.id === id)
    ? { ...state, activeId: id }
    : state;
}

/** Move the tab at `from` to index `to`. Out-of-range moves are no-ops. */
export function reorder(state: TabState, from: number, to: number): TabState {
  const size = state.tabs.length;
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= size ||
    to >= size
  ) {
    return state;
  }
  const tabs = [...state.tabs];
  const [moved] = tabs.splice(from, 1);
  tabs.splice(to, 0, moved);
  return { ...state, tabs };
}

/** Update a tab's display title in place. Unknown ids are no-ops. */
export function retitle(state: TabState, id: string, title: string): TabState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (tab.id !== id || tab.title === title) return tab;
    changed = true;
    return { ...tab, title };
  });
  return changed ? { ...state, tabs } : state;
}

/**
 * Drop every tab whose id failed to resolve (a page that vanished on disk).
 * Dropping the active tab follows the neighbour rule; drops that match
 * nothing are no-ops.
 */
export function dropUnresolvable(
  state: TabState,
  ids: readonly string[],
): TabState {
  if (ids.length === 0) return state;
  const drop = new Set(ids);
  let removedIndex = -1;
  const tabs: Tab[] = [];
  for (let index = 0; index < state.tabs.length; index += 1) {
    const tab = state.tabs[index];
    if (drop.has(tab.id)) {
      if (removedIndex === -1) removedIndex = index;
      continue;
    }
    tabs.push(tab);
  }
  if (removedIndex === -1) return state;
  if (state.activeId === null || !drop.has(state.activeId)) {
    return { ...state, tabs };
  }
  return {
    tabs,
    activeId: neighbourAfterRemoval(tabs, removedIndex),
  };
}

/**
 * Rename reconciliation: the rename moved a note, so EVERY tab whose page is
 * that path follows it — ref and derived title — regardless of which tab is
 * active. A tab left identifying as the old path would 404 on activation. A
 * rename matching no tab (or moving a path to itself) is a no-op.
 */
export function followRename(
  state: TabState,
  from: string,
  to: string,
): TabState {
  if (from === to) return state;
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (tab.ref.kind !== "note" || tab.ref.path !== from) return tab;
    changed = true;
    return { ...tab, ref: { kind: "note" as const, path: to }, title: basename(to) };
  });
  return changed ? { ...state, tabs } : state;
}

export function tabReducer(state: TabState, action: TabAction): TabState {
  switch (action.type) {
    case "openOrFocus":
      return openOrFocus(state, action.ref, action.title);
    case "closeTab":
      return closeTab(state, action.id);
    case "activate":
      return activate(state, action.id);
    case "reorder":
      return reorder(state, action.from, action.to);
    case "retitle":
      return retitle(state, action.id, action.title);
    case "dropUnresolvable":
      return dropUnresolvable(state, action.ids);
    case "rename":
      return followRename(state, action.from, action.to);
    case "reset":
      return initialTabState();
  }
}
