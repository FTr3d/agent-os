/**
 * Pure pane reducer for the Notes center area (tabs + split panes).
 *
 * The model is deliberately small: an ordered list of panes, each holding at
 * most one open path, plus the id of the focused pane. The `openNote` flow
 * opens into the focused pane (`openInActive`); a split inserts a new pane in
 * place — right after the pane it split from — copying that pane's path (the
 * split source, i.e. the context-menu target; that is the documented contract
 * even when the source is not the active pane) and focusing the new pane
 * (`splitPane`); closing removes a pane and focuses a neighbor, and the only
 * pane is never closed (`closePane`). A rename rewrites the old path in EVERY
 * pane displaying it (`renameInPanes`) — sibling panes included — so a pane
 * never keeps identifying as a path that no longer exists.
 *
 * The flat pane list cannot express a real split tree (splitting A right and
 * then A down must keep B beside A with C below A), so the state carries
 * internal layout metadata: `tree` records exactly the in-place split
 * structure the user built. The public `panes` list (order, ids, paths, and
 * the `dir` that created each pane) is unchanged; rendering derives from the
 * tree (`paneLayout`) and falls back to the `dir` spine for states built
 * without one.
 *
 * Pure and DOM-free so the whole pane model is unit-testable without a
 * component.
 *
 * DORMANT (task 2 of the 2026-12-11 tab-navigation plan): the universal page
 * strip replaced per-pane strips and one page is visible at a time, so the
 * split tree and the pane layout are no longer rendered. The reducer stays
 * in the file, unit-tested, pending a split-pane decision — do not wire it
 * into the workspace until that decision un-dormants it. See the "shortcut"
 * note above for the other standing limitation.
 *
 * shortcut: pane layout is not persisted across reloads — add saved layouts
 * when asked.
 */

export type PaneSplitDir = "right" | "down";

export type Pane = {
  id: string;
  path: string | null;
  /** The split direction that created this pane (unset on the first). */
  dir?: PaneSplitDir;
};

/**
 * Internal layout metadata: the in-place split tree. Leaves reference panes
 * by id; a split's children are [before, after] along its direction ("right"
 * = [left, right], "down" = [above, below]).
 */
export type PaneSplitTree =
  | { kind: "leaf"; paneId: string }
  | {
      kind: "split";
      dir: PaneSplitDir;
      children: [PaneSplitTree, PaneSplitTree];
    };

export type PaneState = {
  panes: Pane[];
  activeId: string;
  /** Layout metadata maintained alongside the pane list; see `paneLayout`. */
  tree?: PaneSplitTree;
};

export type PaneAction =
  | { type: "open"; path: string }
  | { type: "clearActive" }
  | { type: "split"; paneId: string; dir: PaneSplitDir }
  | { type: "close"; paneId: string }
  | { type: "focus"; paneId: string }
  | { type: "rename"; from: string; to: string }
  | { type: "reset" };

/** One empty pane, focused. The layout starts fresh on every reload. */
export function initialPaneState(): PaneState {
  return {
    panes: [{ id: "pane-1", path: null }],
    activeId: "pane-1",
    tree: { kind: "leaf", paneId: "pane-1" },
  };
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
    pane.id === state.activeId && pane.path !== null
      ? { ...pane, path: null }
      : pane,
  );
  return panes.some((pane, index) => pane !== state.panes[index])
    ? { ...state, panes }
    : state;
}

/**
 * Rename reconciliation: the rename moved the note, so EVERY pane displaying
 * the old path follows it — sibling panes included, regardless of which pane
 * is focused. A pane left identifying as the old path would 404 on activation
 * ("Note not found"). A rename that matches no pane (or renames a path to
 * itself) is a no-op and returns the state unchanged.
 */
export function renameInPanes(
  state: PaneState,
  from: string,
  to: string,
): PaneState {
  if (from === to) return state;
  let changed = false;
  const panes = state.panes.map((pane) => {
    if (pane.path !== from) return pane;
    changed = true;
    return { ...pane, path: to };
  });
  return changed ? { ...state, panes } : state;
}

/** Replace `paneId`'s leaf with an in-place split of it and the new leaf. */
function insertSplit(
  tree: PaneSplitTree,
  paneId: string,
  newId: string,
  dir: PaneSplitDir,
): PaneSplitTree {
  if (tree.kind === "leaf") {
    return tree.paneId === paneId
      ? {
          kind: "split",
          dir,
          children: [
            { kind: "leaf", paneId: tree.paneId },
            { kind: "leaf", paneId: newId },
          ],
        }
      : tree;
  }
  return {
    ...tree,
    children: [
      insertSplit(tree.children[0], paneId, newId, dir),
      insertSplit(tree.children[1], paneId, newId, dir),
    ],
  };
}

/** Remove a leaf, collapsing its parent split around the surviving sibling. */
function removeLeaf(tree: PaneSplitTree, paneId: string): PaneSplitTree | null {
  if (tree.kind === "leaf") {
    return tree.paneId === paneId ? null : tree;
  }
  const before = removeLeaf(tree.children[0], paneId);
  const after = removeLeaf(tree.children[1], paneId);
  if (before && after) return { ...tree, children: [before, after] };
  return before ?? after;
}

/**
 * Derive the layout tree from a flat pane list (the `dir` spine: each pane
 * sits relative to the pane before it, nested right-associatively). Public
 * states can be built without the internal tree; before a split is inserted
 * into one, the tree is derived from the COMPLETE existing list so every
 * pane stays visible.
 */
function treeFromPanes(panes: readonly Pane[]): PaneSplitTree {
  let node: PaneSplitTree = {
    kind: "leaf",
    paneId: panes[panes.length - 1].id,
  };
  for (let index = panes.length - 2; index >= 0; index -= 1) {
    node = {
      kind: "split",
      dir: panes[index + 1].dir ?? "right",
      children: [{ kind: "leaf", paneId: panes[index].id }, node],
    };
  }
  return node;
}

/**
 * Split a pane in place: the new pane is inserted right after `paneId`,
 * copies that pane's path (the split source), and becomes the focused pane.
 * The layout tree splits that pane's leaf in place too, so mixed directions
 * never move unrelated panes. An unknown pane id is refused.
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
    tree: insertSplit(
      state.tree ?? treeFromPanes(state.panes),
      paneId,
      pane.id,
      dir,
    ),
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
  const tree = state.tree ? removeLeaf(state.tree, paneId) : state.tree;
  const next: PaneState = {
    panes,
    activeId: state.activeId,
    ...(tree ? { tree } : {}),
  };
  if (state.activeId !== paneId) return next;
  return {
    ...next,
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
    case "rename":
      return renameInPanes(state, action.from, action.to);
    case "reset":
      return initialPaneState();
  }
}

/** Nested rows/columns for rendering the pane list. */
export type PaneLayoutNode =
  | { kind: "leaf"; pane: Pane }
  | {
      kind: "split";
      dir: PaneSplitDir;
      children: [PaneLayoutNode, PaneLayoutNode];
    };

function layoutFromTree(
  tree: PaneSplitTree,
  byId: Map<string, Pane>,
): PaneLayoutNode {
  if (tree.kind === "leaf") {
    const pane = byId.get(tree.paneId);
    return {
      kind: "leaf",
      pane: pane ?? { id: tree.paneId, path: null },
    };
  }
  return {
    kind: "split",
    dir: tree.dir,
    children: [
      layoutFromTree(tree.children[0], byId),
      layoutFromTree(tree.children[1], byId),
    ],
  };
}

/**
 * Render layout for the pane state. When the split tree is present it is the
 * single source of truth (in-place, mixed directions included); states built
 * without one fall back to the `dir` spine (each pane relative to the pane
 * before it, nested right-associatively).
 */
export function paneLayout(state: PaneState): PaneLayoutNode | null {
  const byId = new Map(state.panes.map((pane) => [pane.id, pane]));
  if (state.panes.length === 0) return null;
  return layoutFromTree(state.tree ?? treeFromPanes(state.panes), byId);
}
