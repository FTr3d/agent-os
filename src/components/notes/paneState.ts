/**
 * Pure pane reducer for the Notes center area (tabs + split panes).
 *
 * The model is deliberately small: an ordered list of panes, each holding at
 * most one open path, plus the id of the focused pane. The `openNote` flow
 * opens into the focused pane (`openInActive`); a split inserts a new pane in
 * place — right after the pane it split from — copying that pane's path and
 * focusing the new pane (`splitPane`); closing removes a pane and focuses a
 * neighbor, and the only pane is never closed (`closePane`).
 *
 * `dir` on a pane records the split direction that created it, relative to
 * the pane before it in the list ("right" = beside it, "down" = below it).
 * `paneLayout` turns the flat list into nested split rows/columns for
 * rendering; with mixed directions the nesting is right-associative (the
 * geometry is deterministic and each split stays adjacent to its source).
 *
 * Pure and DOM-free so the whole pane model is unit-testable without a
 * component.
 *
 * shortcut: pane layout is not persisted across reloads — add saved layouts
 * when asked.
 */

export type PaneSplitDir = "right" | "down";

export type Pane = {
  id: string;
  path: string | null;
  /** How this pane sits relative to the pane before it (unset on the first). */
  dir?: PaneSplitDir;
};

export type PaneState = {
  panes: Pane[];
  activeId: string;
};

export type PaneAction =
  | { type: "open"; path: string }
  | { type: "clearActive" }
  | { type: "split"; paneId: string; dir: PaneSplitDir }
  | { type: "close"; paneId: string }
  | { type: "focus"; paneId: string }
  | { type: "reset" };

/** One empty pane, focused. The layout starts fresh on every reload. */
export function initialPaneState(): PaneState {
  return { panes: [{ id: "pane-1", path: null }], activeId: "pane-1" };
}

/** Smallest unused pane id — deterministic across runs (pane-1, pane-2, …). */
function nextPaneId(state: PaneState): string {
  const used = new Set(state.panes.map((pane) => pane.id));
  for (let index = 1; ; index += 1) {
    const id = `pane-${index}`;
    if (!used.has(id)) return id;
  }
}

/** Open a path in the focused pane. Re-opening the same path is a no-op. */
export function openInActive(state: PaneState, path: string): PaneState {
  const panes = state.panes.map((pane) =>
    pane.id === state.activeId && pane.path !== path ? { ...pane, path } : pane,
  );
  return panes.some((pane, index) => pane !== state.panes[index])
    ? { ...state, panes }
    : state;
}

/** Close the focused pane's tab: the pane shows no note. */
export function clearActive(state: PaneState): PaneState {
  const panes = state.panes.map((pane) =>
    pane.id === state.activeId && pane.path !== null ? { ...pane, path: null } : pane,
  );
  return panes.some((pane, index) => pane !== state.panes[index])
    ? { ...state, panes }
    : state;
}

/**
 * Split a pane in place: the new pane is inserted right after `paneId`,
 * copies that pane's path (the split source), and becomes the focused pane.
 * An unknown pane id is refused.
 */
export function splitPane(
  state: PaneState,
  paneId: string,
  dir: PaneSplitDir,
): PaneState {
  const index = state.panes.findIndex((pane) => pane.id === paneId);
  if (index === -1) return state;
  const pane: Pane = {
    id: nextPaneId(state),
    path: state.panes[index].path,
    dir,
  };
  return {
    panes: [
      ...state.panes.slice(0, index + 1),
      pane,
      ...state.panes.slice(index + 1),
    ],
    activeId: pane.id,
  };
}

/**
 * Remove a pane and focus a neighbor when the closed pane was focused (the
 * pane that shifted into its slot, else the new last pane). Closing the only
 * pane is refused — the workspace always keeps one pane. An unknown pane id
 * is refused the same way.
 */
export function closePane(state: PaneState, paneId: string): PaneState {
  const index = state.panes.findIndex((pane) => pane.id === paneId);
  if (index === -1 || state.panes.length === 1) return state;
  const panes = state.panes.filter((pane) => pane.id !== paneId);
  if (state.activeId !== paneId) return { ...state, panes };
  return {
    panes,
    activeId: panes[Math.min(index, panes.length - 1)].id,
  };
}

/** Focus an existing pane. Unknown ids and the current focus are no-ops. */
export function setActive(state: PaneState, paneId: string): PaneState {
  if (state.activeId === paneId) return state;
  return state.panes.some((pane) => pane.id === paneId)
    ? { ...state, activeId: paneId }
    : state;
}

export function paneReducer(state: PaneState, action: PaneAction): PaneState {
  switch (action.type) {
    case "open":
      return openInActive(state, action.path);
    case "clearActive":
      return clearActive(state);
    case "split":
      return splitPane(state, action.paneId, action.dir);
    case "close":
      return closePane(state, action.paneId);
    case "focus":
      return setActive(state, action.paneId);
    case "reset":
      return initialPaneState();
  }
}

/** Nested rows/columns for rendering the flat pane list. */
export type PaneLayoutNode =
  | { kind: "leaf"; pane: Pane }
  | {
      kind: "split";
      dir: PaneSplitDir;
      children: [PaneLayoutNode, PaneLayoutNode];
    };

/**
 * Interpret the pane list as nested splits: each pane sits relative to the
 * pane before it, and alternating directions nest (right-associatively).
 */
export function paneLayout(panes: readonly Pane[]): PaneLayoutNode | null {
  if (panes.length === 0) return null;
  let node: PaneLayoutNode = {
    kind: "leaf",
    pane: panes[panes.length - 1],
  };
  for (let index = panes.length - 2; index >= 0; index -= 1) {
    node = {
      kind: "split",
      dir: panes[index + 1].dir ?? "right",
      children: [{ kind: "leaf", pane: panes[index] }, node],
    };
  }
  return node;
}
