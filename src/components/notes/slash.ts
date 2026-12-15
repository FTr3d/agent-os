import {
  EditorSelection,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  type ChangeSpec,
  type Extension,
  type SelectionRange,
} from "@codemirror/state";
import { keymap, type EditorView, type KeyBinding } from "@codemirror/view";

/**
 * Slash menu model for the note editor: the `/…` block menu that opens at the
 * caret. This module is deliberately pure — items, fuzzy matching and the
 * transaction that applies a snippet — plus one CodeMirror extension holding
 * the open/close/highlight state that the React overlay (SlashMenu.tsx)
 * mirrors. Recents are caller state and never encoded here.
 */

export type SLASH_ITEM = {
  name: string;
  /** Lowercase entry points for the local fuzzy matcher (`h2`, `call`, …). */
  keywords: string[];
  /** Markdown text inserted in place of the `/query` trigger. */
  snippet: string;
  /** Menu grouping — Basic stays first, Advanced second. */
  group: "Basic" | "Advanced";
  /** Caret offset inside the snippet; defaults to the end of the insert. */
  cursorOffset?: number;
};

export const SLASH_ITEMS: SLASH_ITEM[] = [
  {
    name: "Heading 1",
    group: "Basic",
    keywords: ["h1", "heading", "title", "#"],
    snippet: "# ",
  },
  {
    name: "Heading 2",
    group: "Basic",
    keywords: ["h2", "heading", "##"],
    snippet: "## ",
  },
  {
    name: "Heading 3",
    group: "Basic",
    keywords: ["h3", "heading", "###"],
    snippet: "### ",
  },
  {
    name: "To-do list",
    group: "Basic",
    keywords: ["todo", "task", "checkbox", "check"],
    snippet: "- [ ] ",
  },
  {
    name: "Bulleted list",
    group: "Basic",
    keywords: ["bullet", "list", "ul", "unordered"],
    snippet: "- ",
  },
  {
    name: "Quote",
    group: "Basic",
    keywords: ["quote", "blockquote", "citation"],
    snippet: "> ",
  },
  {
    name: "Divider",
    group: "Basic",
    keywords: ["divider", "hr", "separator", "rule"],
    snippet: "---",
  },
  {
    name: "Link",
    group: "Basic",
    keywords: ["link", "url", "anchor", "href"],
    snippet: "[text](url)",
    cursorOffset: 1,
  },
  {
    name: "Callout",
    group: "Advanced",
    keywords: ["callout", "note", "admonition", "info"],
    snippet: "> [!note] ",
  },
  {
    name: "Code block",
    group: "Advanced",
    keywords: ["code", "codeblock", "fence", "pre"],
    snippet: "```\n\n```",
    cursorOffset: 4,
  },
  {
    name: "Table",
    group: "Advanced",
    keywords: ["table", "grid", "rows"],
    snippet:
      "| Column 1 | Column 2 |\n| -------- | -------- |\n|          |          |",
    cursorOffset: 2,
  },
];

export interface SlashGroup {
  group: "Basic" | "Advanced";
  items: SLASH_ITEM[];
}

/**
 * Small local fuzzy matcher (the command palette owns its own in
 * `src/lib/fuzzy.ts` — kept separate on purpose). Scores, best first:
 * exact (1000) > prefix (800) > word-prefix (600) > subsequence (300),
 * each biased toward shorter texts and earlier matches. `null` = no match.
 */
function scoreText(query: string, text: string): number | null {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - t.length;
  for (const word of t.split(/[^a-z0-9#]+/)) {
    if (word.startsWith(q)) return 600 - t.length;
  }
  let scan = 0;
  let gaps = 0;
  let first = -1;
  let prev = -1;
  for (const char of q) {
    const at = t.indexOf(char, scan);
    if (at < 0) return null;
    if (first < 0) first = at;
    else gaps += at - prev - 1;
    prev = at;
    scan = at + 1;
  }
  return 300 - gaps * 2 - Math.min(first, 20) * 2 - t.length;
}

/** Best score for an item across its name and its keywords. */
function scoreItem(query: string, entry: SLASH_ITEM): number | null {
  let best = scoreText(query, entry.name);
  for (const keyword of entry.keywords) {
    const score = scoreText(query, keyword);
    if (score !== null && (best === null || score > best)) best = score;
  }
  return best;
}

function rank(
  query: string,
): { entry: SLASH_ITEM; index: number; score: number }[] {
  const scored: { entry: SLASH_ITEM; index: number; score: number }[] = [];
  SLASH_ITEMS.forEach((entry, index) => {
    const score = scoreItem(query, entry);
    if (score !== null) scored.push({ entry, index, score });
  });
  // Score first; canonical SLASH_ITEMS order breaks ties.
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored;
}

/**
 * The single item `query` best denotes, or `null` when it denotes nothing.
 * An empty query picks nothing — the menu lists the full set instead, and
 * recents/ordering are the caller's state.
 */
export function pickSlash(query: string): SLASH_ITEM | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  return rank(trimmed)[0]?.entry ?? null;
}

/** Matching items in display order, grouped Basic then Advanced. */
export function matchSlash(query: string): SlashGroup[] {
  const trimmed = query.trim();
  const groups: SlashGroup[] = [];
  for (const group of ["Basic", "Advanced"] as const) {
    const inGroup = rank(trimmed)
      .filter((hit) => hit.entry.group === group)
      .map((hit) => hit.entry);
    if (inGroup.length) groups.push({ group, items: inGroup });
  }
  return groups;
}

/** Group order flattened — the arrow keys and `index` walk this list. */
export function flatSlash(query: string): SLASH_ITEM[] {
  return matchSlash(query).flatMap((group) => group.items);
}

export interface SlashTrigger {
  /** Position of the `/` that opened the trigger. */
  from: number;
  /** Caret position where the query ends. */
  to: number;
  /** Text typed between the `/` and the caret. */
  query: string;
}

/**
 * The `/query` trigger before the caret: the `/` must start a line or follow
 * whitespace, and the query may not contain whitespace. Anything else — a
 * slash inside a word or a URL — is ordinary text.
 */
export function slashTriggerAt(state: EditorState): SlashTrigger | null {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const before = line.text.slice(0, head - line.from);
  const match = /(^|\s)(\/[^\s]*)$/.exec(before);
  if (!match) return null;
  return {
    from: line.from + before.length - match[2].length,
    to: head,
    query: match[2].slice(1),
  };
}

/**
 * Replace the `/query` trigger (or insert at the caret when there is none)
 * with `item`'s snippet. The returned spec is a plain transaction spec:
 * `view.dispatch(applySlash(item, view.state))`.
 */
export function applySlash(
  item: SLASH_ITEM,
  state: EditorState,
): { changes: ChangeSpec; selection: SelectionRange } {
  const main = state.selection.main;
  const trigger = slashTriggerAt(state);
  const from = trigger ? trigger.from : main.from;
  const to = trigger ? trigger.to : main.to;
  const cursor = from + (item.cursorOffset ?? item.snippet.length);
  return {
    changes: { from, to, insert: item.snippet },
    selection: EditorSelection.cursor(cursor),
  };
}

export interface SlashMenuState {
  query: string;
  /** Highlighted position in `flatSlash(query)`. */
  index: number;
  /** Position of the `/` — the overlay anchors at `view.coordsAtPos(from)`. */
  from: number;
}

export const setSlashIndex = StateEffect.define<number>();
export const closeSlash = StateEffect.define<null>();

function menuAt(
  state: EditorState,
  keepIndex: number | null,
): SlashMenuState | null {
  if (state.readOnly) return null;
  const trigger = slashTriggerAt(state);
  if (!trigger) return null;
  const count = flatSlash(trigger.query).length;
  if (!count) return null;
  const index = keepIndex === null ? 0 : Math.min(keepIndex, count - 1);
  return { query: trigger.query, index, from: trigger.from };
}

export function sameSlash(
  a: SlashMenuState | null,
  b: SlashMenuState | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.query === b.query && a.index === b.index && a.from === b.from;
}

export const slashMenuState = StateField.define<SlashMenuState | null>({
  // A menu only ever exists as the result of an update (the user typing a
  // trigger): a freshly created state — initial mount, controlled-value
  // replacement, note switch — never inherits one.
  create: () => null,
  update(value, tr) {
    // Read-only shows no menu and claims no keys: a reconfiguration into
    // read-only drops an open menu even without a document/selection change.
    if (tr.state.readOnly) return null;
    for (const effect of tr.effects) {
      if (effect.is(closeSlash)) return null;
      if (effect.is(setSlashIndex)) {
        if (!value) return value;
        const count = flatSlash(value.query).length;
        return count
          ? { ...value, index: Math.min(Math.max(effect.value, 0), count - 1) }
          : value;
      }
    }
    if (!tr.docChanged && !tr.selection) return value;
    const next = menuAt(tr.state, null);
    if (!next || !value || next.query !== value.query) return next;
    return menuAt(tr.state, value.index);
  },
});

/**
 * Mouse pick path, shared with the keymap's Enter. Applies only against a
 * live menu in the CURRENT editor state — so a stale overlay (after an
 * authoritative document replacement or a read-only transition) can never
 * inject a snippet into a document it was not opened against.
 */
export function applySlashPick(view: EditorView, item: SLASH_ITEM): boolean {
  const menu = view.state.field(slashMenuState, false);
  if (!menu || view.state.readOnly) return false;
  view.dispatch({
    ...applySlash(item, view.state),
    effects: closeSlash.of(null),
  });
  return true;
}

function moveHighlight(view: EditorView, delta: number): boolean {
  const menu = view.state.field(slashMenuState, false);
  if (!menu || view.state.readOnly) return false;
  const count = flatSlash(menu.query).length;
  if (!count) return false;
  view.dispatch({
    effects: setSlashIndex.of((menu.index + delta + count) % count),
  });
  return true;
}

function acceptSlash(view: EditorView): boolean {
  const menu = view.state.field(slashMenuState, false);
  if (!menu) return false;
  const picked = flatSlash(menu.query)[menu.index];
  if (!picked) return false;
  return applySlashPick(view, picked);
}

function dismissSlash(view: EditorView): boolean {
  // Defers in read-only mode along with the rest: slash claims no keys there.
  if (!view.state.field(slashMenuState, false) || view.state.readOnly) {
    return false;
  }
  view.dispatch({ effects: closeSlash.of(null) });
  return true;
}

/**
 * While the menu is open these keys drive it (keyboard-only: arrows walk the
 * highlight, Enter applies, Esc closes); every handler defers when the menu
 * is closed so ordinary editing is untouched.
 */
export const slashKeymap: KeyBinding[] = [
  { key: "ArrowDown", run: (view) => moveHighlight(view, 1) },
  { key: "ArrowUp", run: (view) => moveHighlight(view, -1) },
  { key: "Enter", run: acceptSlash },
  { key: "Escape", run: dismissSlash },
];

/** The extension NoteEditor mounts: menu state plus the driving keymap. */
export const slashMenu: Extension = [
  slashMenuState,
  Prec.highest(keymap.of(slashKeymap)),
];
