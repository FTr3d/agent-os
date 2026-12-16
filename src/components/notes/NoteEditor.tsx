import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { bracketMatching } from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionKeymap,
} from "@codemirror/autocomplete";
import { searchKeymap } from "@codemirror/search";
import { Autolink, Strikethrough, Table, TaskList } from "@lezer/markdown";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import type { NoteAliasMap } from "../../../shared/notes/links";
import {
  noteDecorationContext,
  noteDecorations,
  type NoteDecorationConfig,
} from "./decorations";
import { hideNoteHoverPreviewFrom } from "./HoverPreview";
import { noteGutter } from "./gutter";
import { wikilinkSource } from "./wikilinkComplete";
import SlashMenu from "./SlashMenu";
import {
  applySlashPick,
  closeSlash,
  matchSlash,
  sameSlash,
  slashMenu,
  slashMenuState,
  type SLASH_ITEM,
  type SlashMenuState,
} from "./slash";

/**
 * Theme drawn only from the token variables in `src/styles/tokens.css` (violet
 * `--link` for connection, blue `--accent` for action). No hard-coded colors.
 */
const noteTheme = EditorView.theme({
  "&": {
    color: "var(--text)",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily: '"Segoe UI", "Helvetica Neue", Arial, sans-serif',
    // Body prose sits at 15–16px on a 1.6–1.7 line height (AGENTS.md). 1.7 is
    // the same reading the phone block gives `.cm-content` in
    // `x-workspace.css`; 1.75 put the desktop editor outside the band.
    fontSize: "15px",
    lineHeight: "1.7",
  },
  ".cm-content": {
    caretColor: "var(--accent)",
  },
  "&.cm-focused": {
    outline: "none",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--accent)",
    borderLeftWidth: "2px",
  },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
    backgroundColor: "var(--accent-soft)",
  },
  ".cm-activeLine": {
    backgroundColor: "transparent",
  },
  // CodeMirror's light base theme paints the gutter near-white; the note
  // gutter must read as part of the dark canvas. It also only carries hover
  // handles, so it is kept out of the text column: the page title and the
  // note body then share one left edge. 46px is the handle row's own width.
  ".cm-gutters": {
    backgroundColor: "transparent",
    borderRight: "none",
    color: "var(--muted)",
    width: "0",
    minWidth: "0",
    overflow: "visible",
  },
  ".cm-gutter": {
    width: "0",
    minWidth: "0",
    overflow: "visible",
  },
  ".cm-gutterElement": {
    width: "46px",
    marginLeft: "-46px",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--amber-soft)",
    outline: "1px solid var(--amber)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "var(--accent-soft)",
    outline: "1px solid var(--accent)",
  },
  ".cm-panels": {
    backgroundColor: "var(--raised)",
    color: "var(--text)",
  },
  ".cm-panel": {
    backgroundColor: "var(--raised)",
    color: "var(--text)",
  },
  ".cm-tooltip": {
    border: "1px solid var(--border)",
    backgroundColor: "var(--raised)",
    color: "var(--text)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--selected)",
    color: "var(--text)",
  },
});

/**
 * Absolute page coordinates just under the caret at `pos`. Falls back to the
 * origin when the position has no laid-out rect (nothing to anchor to).
 */
function caretAnchor(
  view: EditorView,
  pos: number,
): { left: number; top: number } {
  let rect: { left: number; bottom: number } | null = null;
  try {
    rect = view.coordsAtPos(pos);
  } catch {
    rect = null;
  }
  if (!rect) return { left: 0, top: 0 };
  return {
    left: rect.left + window.scrollX,
    top: rect.bottom + window.scrollY + 4,
  };
}

/**
 * Base extension composition for the note editor. Later tasks layer their
 * extensions on top of this set.
 */
export function noteExtensions(): Extension[] {
  return [
    markdown({
      extensions: [Autolink, Strikethrough, Table, TaskList],
    }),
    // Live-preview decorations (wikilinks, dimmed syntax, heading chrome);
    // link resolution data arrives through the `noteDecorationContext` facet.
    noteDecorations,
    // Hover gutter handles (gutter.ts): hovering a line's gutter slot shows
    // `+` (insert a blank line below) and `⋮⋮` (native HTML5 drag moving the
    // whole line block via `moveLines`, drop indicator as a line decoration).
    // Gutter-only: no keymap claims, so the slash menu's `Prec.highest`
    // keymap and the completion keymap below are untouched.
    noteGutter,
    // Raw bytes rule: only "\n" separates lines, so "\r\n" and lone "\r" are
    // ordinary document content. Every separator therefore survives edits,
    // undo and prop echoes byte-exactly instead of being normalized.
    EditorState.lineSeparator.of("\n"),
    EditorView.lineWrapping,
    noteTheme,
    history(),
    bracketMatching(),
    closeBrackets(),
    // Autocompletion without its built-in `Prec.highest` keymap: "who claims
    // Enter/arrows/Escape" is written down in the explicit `keymap.of`
    // ordering below (plus the slash menu's own highest-precedence keymap)
    // instead of emerging from competing `Prec.highest` bindings.
    autocompletion({ defaultKeymap: false }),
    // `[[` note-name completion (wikilinkComplete.ts), riding the default
    // autocompletion config through language data. It coexists with the
    // slash menu's `Prec.highest` keymap below: those handlers claim keys
    // only while their menu is open — with both menus up (e.g. `[[ /h` in a
    // vault containing "A /Heading.md") Enter applies the slash command —
    // and defer to `completionKeymap` otherwise, so a wikilink completion is
    // accepted normally.
    EditorState.languageData.of(() => [{ autocomplete: wikilinkSource }]),
    // Slash menu at the caret (slash.ts): "/" at an empty line or after
    // whitespace opens the block menu; arrows/Enter/Escape drive it while it
    // is open and defer to ordinary editing when it is closed. The React
    // overlay mirrors `slashMenuState` from the component below.
    slashMenu,
    keymap.of([
      // Explicit key ownership, first binding wins: bracket closing; then
      // completion acceptance (only claims while a completion is open); then
      // plain editing keys; then search and history. The slash menu sits
      // above all of this in its own `Prec.highest` keymap and claims only
      // while its menu is open — so with both menus up, Enter is the slash
      // command, and with the slash menu closed every key reaches
      // `completionKeymap` unchanged.
      ...closeBracketsKeymap,
      ...completionKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
    ]),
  ];
}

export interface NoteEditorProps {
  /** Fully controlled document text; never normalized on the way back out. */
  value: string;
  /** Receives the exact document text after every editor-originated change. */
  onChange: (next: string) => void;
  readOnly?: boolean;
  /**
   * ⌘S / Ctrl-S while this editor is mounted: flush the pending draft now
   * through the same revision-checked save the autosave uses. The editor
   * claims the chord itself — `src/app/keyboard.ts` deliberately drops modifier
   * chords from the global map — and suppresses the browser's Save Page As.
   */
  onSaveRequest?: () => void;
  /**
   * Workspace-relative path of the note being edited. Feeds live-preview link
   * resolution together with `noteNames`/`linkSettings`, and scopes the undo
   * history: switching notes starts from a fresh history so `undo` can never
   * cross notes.
   */
  currentPath?: string;
  /**
   * Workspace-relative paths of the workspace's actual notes (the same
   * listing the tree uses). Links only ever resolve against this list.
   */
  noteNames?: readonly string[];
  /**
   * Alias → note paths for the same namespace as `noteNames`. Link
   * decorations, completion and hover previews resolve through it, so an
   * alias link is not marked unresolved (which would offer a create-on-link
   * fork of a note the alias already names).
   */
  noteAliases?: NoteAliasMap;
  /**
   * The workspace's authoritative Obsidian link settings. `null`/omitted is
   * the documented "format unknown" mode: unqualified links stay inert until
   * the real settings arrive (see the `resolveObsidianNote` contract).
   */
  linkSettings?: WorkspaceLinkSettings | null;
  /**
   * Delivers the hovered link's resolved path when the hover-preview card's
   * "Open" affordance is clicked (the same delivery the preview-side links
   * use). Optional: without it the editor-side card's Open renders disabled
   * with a tooltip instead of silently no-opping.
   */
  onOpenNote?: (path: string) => void;
  /**
   * Fired when the editor loses focus. The Notes surface flushes its pending
   * save here instead of waiting out the debounce, so clicking away from the
   * document is never a lost keystroke.
   */
  onBlur?: () => void;
}

/**
 * CodeMirror 6 editor shell for Markdown notes. It consumes the same
 * value/onChange contract the textarea had, so `useDraft` reconciliation and
 * the global dirty guard are untouched: the emitted text is the full document
 * with any leading BOM and every line separator preserved exactly.
 *
 * Input handling is pure CodeMirror; test tooling talks to the editor through
 * the legacy textarea adapter in `tests/helpers/setup.ts`, which only claims
 * untrusted (synthetic) events.
 */
export default function NoteEditor({
  value,
  onChange,
  readOnly = false,
  onSaveRequest,
  currentPath,
  noteNames,
  noteAliases,
  linkSettings,
  onOpenNote,
  onBlur,
}: NoteEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const compartmentsRef = useRef<{
    readOnly: Compartment;
    noteContext: Compartment;
  } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  // Same ref pattern for Open delivery: the decoration context is only
  // reconfigured when the serialized key below changes, so the callback it
  // holds must route to the latest prop instead of snapshotting the one from
  // the render that last reconfigured.
  const onOpenNoteRef = useRef(onOpenNote);
  onOpenNoteRef.current = onOpenNote;
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  const onSaveRequestRef = useRef(onSaveRequest);
  onSaveRequestRef.current = onSaveRequest;
  /**
   * ⌘S / Ctrl-S is the editor's own chord. The global keyboard map keeps
   * dropping every modifier chord on purpose, so the editor claims this one
   * while it is mounted: the browser's Save Page As dialog is suppressed and
   * the surface flushes the pending draft through the same revision-checked
   * save the debounce uses. Alt and Shift variants stay with the browser
   * (Save Page As / Save As), which is where they belong.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key.toLowerCase() !== "s") return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      if (readOnly) return;
      onSaveRequestRef.current?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [readOnly]);
  const deliverOpenNote = useRef<(path: string) => void>((path) => {
    onOpenNoteRef.current?.(path);
  }).current;
  // Slash menu overlay state, mirrored from `slashMenuState` (slash.ts).
  const [slash, setSlash] = useState<SlashMenuState | null>(null);
  // Absolute page coordinates for the overlay anchor (caret rect + scroll).
  const [slashPosition, setSlashPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  // True while the controlled prop is being applied; those updates are not
  // editor changes and must never emit or enter the undo history.
  const externalSyncRef = useRef(false);
  const identityRef = useRef(currentPath);
  const noteContextRef = useRef<NoteDecorationConfig>({
    linkSettings: linkSettings ?? null,
    notes: noteNames ?? [],
    aliases: noteAliases,
    currentPath,
    onOpenNote: onOpenNote ? deliverOpenNote : undefined,
  });
  noteContextRef.current = {
    linkSettings: linkSettings ?? null,
    notes: noteNames ?? [],
    aliases: noteAliases,
    currentPath,
    // Presence (not identity) gates the card's Open affordance: absent prop
    // keeps Open disabled, and the stable wrapper delivers to the latest
    // callback whenever the prop is provided.
    onOpenNote: onOpenNote ? deliverOpenNote : undefined,
  };

  function compartments() {
    if (!compartmentsRef.current) {
      compartmentsRef.current = {
        readOnly: new Compartment(),
        noteContext: new Compartment(),
      };
    }
    return compartmentsRef.current;
  }

  function buildState(text: string): EditorState {
    const {
      readOnly: readOnlyCompartment,
      noteContext: noteContextCompartment,
    } = compartments();
    return EditorState.create({
      doc: text,
      extensions: [
        ...noteExtensions(),
        // Reuse the textarea's `.markdown-editor` box (flex sizing, inset
        // padding) so the editor fills the pane exactly as before.
        EditorView.editorAttributes.of({ class: "markdown-editor" }),
        readOnlyCompartment.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        noteContextCompartment.of(
          noteDecorationContext.of(noteContextRef.current),
        ),
        EditorView.contentAttributes.of({
          "aria-label": "Markdown editor",
        }),
        EditorView.updateListener.of((update) => {
          // Only editor-originated changes emit. Controlled prop syncs are
          // applied through `view.setState` and flagged as external — the
          // distinction is by transaction origin, never by comparing the
          // emitted text against the current prop.
          if (!update.docChanged || externalSyncRef.current) return;
          onChangeRef.current(update.state.doc.toString());
        }),
        EditorView.updateListener.of((update) => {
          // Mirror the slash menu field into React state for the overlay.
          const next = update.state.field(slashMenuState, false) ?? null;
          setSlash((prev) => (sameSlash(prev, next) ? prev : next));
        }),
        // Leaving the document is a save point: the surface flushes its
        // pending draft on blur rather than waiting out the debounce. The
        // handler reads through a ref, so the view is built once.
        EditorView.domEventHandlers({
          blur: () => {
            onBlurRef.current?.();
          },
        }),
      ],
    });
  }

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: buildState(value),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once; every prop is reconciled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fully controlled: the value prop is authoritative, and authoritative
  // updates are applied outside the user's undo history. The prop is also
  // what the parent echoes back for editor-originated changes — an echo
  // matches the document and leaves both document and history untouched. A
  // fresh state (rather than a transaction) keeps `undo` scoped: it can never
  // map an inverse from before a replacement into the current text, and a
  // note switch (`currentPath`) always starts a fresh history.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const identityChanged = identityRef.current !== currentPath;
    identityRef.current = currentPath;
    if (!identityChanged && value === view.state.doc.toString()) return;
    externalSyncRef.current = true;
    try {
      view.setState(buildState(value));
    } finally {
      externalSyncRef.current = false;
    }
    // `view.setState` does not notify update listeners: drop any mirrored
    // slash menu explicitly so a stale overlay can never survive onto the
    // replacement document (the new state's field starts closed too).
    setSlash(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, currentPath]);

  useEffect(() => {
    const view = viewRef.current;
    const compartments = compartmentsRef.current;
    if (!view || !compartments) return;
    view.dispatch({
      effects: compartments.readOnly.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Link resolution context (note list, current path, link settings) plus the
  // hover Open delivery feed the live-preview decorations. The values are read
  // from a ref so a stable serialized key is the only dependency: callers may
  // pass fresh arrays. The callback itself is identity-stable (ref-routed
  // above), so only its presence needs to be part of the key — toggling it
  // must reconfigure or the card's Open affordance goes stale.
  const noteContextKey = JSON.stringify([
    linkSettings ?? null,
    noteNames ?? [],
    noteAliases ? [...noteAliases] : [],
    currentPath ?? null,
    onOpenNote ? 1 : 0,
  ]);
  // What an up hover card or a pending hover request captured is only as new
  // as the last context reconfigure, so a flip of the callback's presence
  // invalidates them: an enabled Open that would now deliver nothing, or a
  // disabled Open despite the callback arriving. Dismiss the editor-owned
  // hover on the flip — deterministic invalidation, the same pattern as a
  // hovered link dying on a document change — and let a fresh hover read the
  // new context.
  const onOpenNotePresent = Boolean(onOpenNote);
  const prevOnOpenNotePresentRef = useRef(onOpenNotePresent);
  useEffect(() => {
    const view = viewRef.current;
    const compartments = compartmentsRef.current;
    const openPresenceChanged =
      prevOnOpenNotePresentRef.current !== onOpenNotePresent;
    prevOnOpenNotePresentRef.current = onOpenNotePresent;
    if (!view || !compartments) return;
    if (openPresenceChanged) {
      // Scoped to this editor's contentDOM: other surfaces' hover cards are
      // untouched. Clears the shown card AND any pending request.
      hideNoteHoverPreviewFrom(view.contentDOM);
    }
    view.dispatch({
      effects: compartments.noteContext.reconfigure(
        noteDecorationContext.of(noteContextRef.current),
      ),
    });
    // A reconfigured context invalidates any open `[[` completion: its
    // options were built against settings/note names that no longer hold.
    closeCompletion(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteContextKey]);

  // The slash overlay anchors at the caret: absolute page coordinates derived
  // from `view.coordsAtPos` at the trigger position (viewport rect + scroll).
  // Recomputed while the menu is open so editor scroll or window resize
  // re-anchors instead of detaching the overlay from its caret.
  useEffect(() => {
    const view = viewRef.current;
    if (!slash || !view) {
      setSlashPosition(null);
      return;
    }
    const reanchor = () => {
      const current = viewRef.current;
      if (current) setSlashPosition(caretAnchor(current, slash.from));
    };
    reanchor();
    const scroller = view.scrollDOM;
    scroller.addEventListener("scroll", reanchor, { passive: true });
    window.addEventListener("resize", reanchor);
    return () => {
      scroller.removeEventListener("scroll", reanchor);
      window.removeEventListener("resize", reanchor);
    };
  }, [slash]);

  function pickSlashItem(item: SLASH_ITEM) {
    const view = viewRef.current;
    if (!view) return;
    // Refuses to act unless the current editor state still holds a live
    // menu: a stale overlay can never inject into a replaced/read-only doc.
    applySlashPick(view, item);
  }

  // While the menu is open, focus or pointer landing outside the editor and
  // the menu dismisses it (Escape and picking an item close it too).
  const slashOpen = slash !== null;
  useEffect(() => {
    if (!slashOpen) return;
    const closeFromOutside = (event: Event) => {
      const view = viewRef.current;
      if (!view) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(".slash-menu")) return;
      if (target && view.contentDOM.contains(target)) return;
      view.dispatch({ effects: closeSlash.of(null) });
    };
    document.addEventListener("focusin", closeFromOutside);
    document.addEventListener("mousedown", closeFromOutside);
    return () => {
      document.removeEventListener("focusin", closeFromOutside);
      document.removeEventListener("mousedown", closeFromOutside);
    };
  }, [slashOpen]);

  // Screen readers follow the highlight through the editor's active
  // descendant; the options themselves stay out of the tab order.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (slash) {
      view.contentDOM.setAttribute(
        "aria-activedescendant",
        `slash-option-${slash.index}`,
      );
    } else {
      view.contentDOM.removeAttribute("aria-activedescendant");
    }
  }, [slash]);

  return (
    <>
      <div ref={hostRef} style={{ display: "contents" }} />
      {slash &&
        slashPosition &&
        createPortal(
          <SlashMenu
            groups={matchSlash(slash.query)}
            index={slash.index}
            position={slashPosition}
            onPick={pickSlashItem}
          />,
          document.body,
        )}
    </>
  );
}
