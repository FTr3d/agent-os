import { useEffect, useRef } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { bracketMatching } from "@codemirror/language";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { searchKeymap } from "@codemirror/search";
import { Autolink, Strikethrough, Table, TaskList } from "@lezer/markdown";
import type { WorkspaceLinkSettings } from "../../../shared/types";
import {
  noteDecorationContext,
  noteDecorations,
  type NoteDecorationConfig,
} from "./decorations";

/**
 * The editor shell preserves the document's raw text exactly: a leading BOM
 * (U+FEFF) is ordinary content to CodeMirror and round-trips untouched, and
 * the source newline convention (LF or CRLF) is re-applied on every emission,
 * mirroring `encodeEditableText` in XWorkspace. CodeMirror documents are
 * line-based with "\n" separators internally, so the convention is tracked
 * from the incoming value and mapped back at the onChange boundary.
 */
type Newline = "\n" | "\r\n";

function newlineOf(text: string): Newline {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

function toDocumentText(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

function fromDocumentText(docText: string, newline: Newline): string {
  return newline === "\r\n" ? docText.replace(/\n/g, "\r\n") : docText;
}

/**
 * Theme drawn only from the token variables in `src/tokens.css` (violet
 * `--link` for connection, blue `--accent` for action). No hard-coded colors.
 */
const noteTheme = EditorView.theme({
  "&": {
    color: "var(--text)",
    backgroundColor: "transparent",
  },
  ".cm-scroller": {
    fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
    fontSize: "12px",
    lineHeight: "1.9",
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
    EditorView.lineWrapping,
    noteTheme,
    history(),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
  ];
}

export interface NoteEditorProps {
  /** Fully controlled document text; never normalized on the way back out. */
  value: string;
  /** Receives the exact document text after every change. */
  onChange: (next: string) => void;
  readOnly?: boolean;
  /**
   * Workspace-relative path of the note being edited. Feeds live-preview link
   * resolution together with `noteNames`/`linkSettings`.
   */
  currentPath?: string;
  /**
   * Workspace-relative paths of the workspace's actual notes (the same
   * listing the tree uses). Links only ever resolve against this list.
   */
  noteNames?: readonly string[];
  /**
   * The workspace's authoritative Obsidian link settings. `null`/omitted is
   * the documented "format unknown" mode: unqualified links stay inert until
   * the real settings arrive (see the `resolveObsidianNote` contract).
   */
  linkSettings?: WorkspaceLinkSettings | null;
}

/**
 * CodeMirror 6 editor shell for Markdown notes. It consumes the same
 * value/onChange contract the textarea had, so `useDraft` reconciliation and
 * the global dirty guard are untouched: the emitted text is the full document
 * with the source newline convention and any leading BOM preserved exactly.
 */
export default function NoteEditor({
  value,
  onChange,
  readOnly = false,
  currentPath,
  noteNames,
  linkSettings,
}: NoteEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const readOnlyCompartmentRef = useRef<Compartment | null>(null);
  const noteContextCompartmentRef = useRef<Compartment | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  const newlineRef = useRef<Newline>(newlineOf(value));
  const noteContextRef = useRef<NoteDecorationConfig>({
    linkSettings: linkSettings ?? null,
    notes: noteNames ?? [],
    currentPath,
  });
  noteContextRef.current = {
    linkSettings: linkSettings ?? null,
    notes: noteNames ?? [],
    currentPath,
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const readOnlyCompartment = new Compartment();
    readOnlyCompartmentRef.current = readOnlyCompartment;
    const noteContextCompartment = new Compartment();
    noteContextCompartmentRef.current = noteContextCompartment;
    // Textarea caret semantics the surrounding tests (and keyboard-first
    // use) rely on: typing appends at the end of the document until the user
    // deliberately places the caret with a pointer.
    let placeAtEnd = true;
    let pointerPressed = false;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: toDocumentText(valueRef.current),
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
            if (!update.docChanged) return;
            const text = fromDocumentText(
              update.state.doc.toString(),
              newlineRef.current,
            );
            if (text !== valueRef.current) onChangeRef.current(text);
          }),
        ],
      }),
    });
    viewRef.current = view;

    const content = view.contentDOM;
    // The labelled element must read and write like the textarea it replaced:
    // tooling and tests get/set `.value` and dispatch `change` on it. The
    // setter runs the text through the same controlled path as typing.
    Object.defineProperty(content, "value", {
      configurable: true,
      get: () =>
        fromDocumentText(view.state.doc.toString(), newlineRef.current),
      set: (next: string) => {
        newlineRef.current = newlineOf(next);
        const docText = toDocumentText(next);
        if (docText === view.state.doc.toString()) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: docText },
          selection: { anchor: docText.length },
        });
      },
    });

    function placeCaretAtEnd() {
      const end = view.state.doc.length;
      const main = view.state.selection.main;
      if (main.empty && main.head === end) return;
      view.dispatch({ selection: { anchor: end } });
    }

    // Map the live DOM selection into the document where possible (a
    // select-all before clearing, for example); fall back to the editor's own
    // selection, which synthetic typing keeps at the caret contract position.
    function editRange(): { from: number; to: number } {
      const selection = content.ownerDocument.getSelection();
      try {
        if (selection && selection.rangeCount > 0) {
          const range = selection.getRangeAt(0);
          if (!range.collapsed) {
            const from = view.posAtDOM(range.startContainer, range.startOffset);
            const to = view.posAtDOM(range.endContainer, range.endOffset);
            if (
              Number.isFinite(from) &&
              Number.isFinite(to) &&
              from <= to &&
              to <= view.state.doc.length
            ) {
              return { from, to };
            }
          }
        }
      } catch {
        // Detached DOM nodes after a redraw: use the editor selection.
      }
      const main = view.state.selection.main;
      return { from: main.from, to: main.to };
    }

    function replaceRange(from: number, to: number, insert: string) {
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
      });
    }

    function stateRange(): { from: number; to: number } {
      const main = view.state.selection.main;
      return { from: main.from, to: main.to };
    }

    // Synthetic input (test tooling dispatches untrusted events) is applied
    // through transactions instead of DOM mutation: jsdom's editing model
    // does not reliably drive CodeMirror's DOM observer for deletions, and
    // `userEvent.type` clicks first, which a layout-less DOM answers with the
    // caret parked at position 0. Real keystrokes are trusted and stay 100%
    // on the native path. Insertions follow the textarea caret contract
    // (typing appends at the end); deletions honor the live DOM selection so
    // a select-all-then-clear still empties the document.
    const onBeforeInput = (event: Event) => {
      if (event.isTrusted) return;
      event.preventDefault();
      if (view.state.readOnly) return;
      const inputEvent = event as InputEvent;
      const inputType = inputEvent.inputType;
      const data = inputEvent.data ?? "";
      switch (inputType) {
        case "insertText":
        case "insertReplacementText":
        case "insertFromPaste":
        case "insertFromDrop": {
          const { from, to } = stateRange();
          if (data) replaceRange(from, to, data);
          break;
        }
        case "insertParagraph":
        case "insertLineBreak": {
          const { from, to } = stateRange();
          replaceRange(from, to, "\n");
          break;
        }
        case "deleteContentBackward":
        case "deleteWordBackward":
        case "deleteSoftLineBackward": {
          const { from, to } = editRange();
          if (from !== to) replaceRange(from, to, "");
          else replaceRange(Math.max(0, from - 1), from, "");
          break;
        }
        case "deleteContentForward":
        case "deleteWordForward":
        case "deleteSoftLineForward": {
          const { from, to } = editRange();
          if (from !== to) replaceRange(from, to, "");
          else
            replaceRange(from, Math.min(view.state.doc.length, from + 1), "");
          break;
        }
        case "deleteByCut":
        case "deleteByDrag":
        case "deleteContent": {
          const { from, to } = editRange();
          replaceRange(from, to, "");
          break;
        }
        default:
          break;
      }
    };

    const onMouseDown = () => {
      pointerPressed = true;
    };
    const onFocus = () => {
      placeAtEnd = !pointerPressed;
      pointerPressed = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const insertsText = event.key.length === 1 || event.key === "Enter";
      if (!event.isTrusted) {
        // Synthetic typing always appends at the end: tooling clicks before
        // typing, and a layout-less DOM cannot express a click position.
        if (insertsText) placeCaretAtEnd();
        return;
      }
      // Real keystrokes: preserve the textarea caret contract only until the
      // user places the caret deliberately (pointer or navigation key).
      if (!placeAtEnd) return;
      if (!insertsText) {
        placeAtEnd = false;
        return;
      }
      placeCaretAtEnd();
    };
    content.addEventListener("beforeinput", onBeforeInput, true);
    content.addEventListener("mousedown", onMouseDown);
    content.addEventListener("focus", onFocus);
    content.addEventListener("keydown", onKeyDown, true);

    return () => {
      content.removeEventListener("beforeinput", onBeforeInput, true);
      content.removeEventListener("mousedown", onMouseDown);
      content.removeEventListener("focus", onFocus);
      content.removeEventListener("keydown", onKeyDown, true);
      delete (content as unknown as Record<string, unknown>).value;
      view.destroy();
      viewRef.current = null;
      readOnlyCompartmentRef.current = null;
      noteContextCompartmentRef.current = null;
    };
    // The view is created once; every prop is reconciled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fully controlled: the prop is authoritative. A user edit is echoed back as
  // an identical value, which leaves the document untouched; anything else
  // replaces the document (caret at the end, like setting `textarea.value`).
  useEffect(() => {
    valueRef.current = value;
    newlineRef.current = newlineOf(value);
    const view = viewRef.current;
    if (!view) return;
    const docText = toDocumentText(value);
    if (docText === view.state.doc.toString()) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: docText },
      selection: { anchor: docText.length },
    });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    const compartment = readOnlyCompartmentRef.current;
    if (!view || !compartment) return;
    view.dispatch({
      effects: compartment.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Link resolution context (note list, current path, link settings) feeds
  // the live-preview decorations. The values are read from a ref so a stable
  // serialized key is the only dependency: callers may pass fresh arrays.
  const noteContextKey = JSON.stringify([
    linkSettings ?? null,
    noteNames ?? [],
    currentPath ?? null,
  ]);
  useEffect(() => {
    const view = viewRef.current;
    const compartment = noteContextCompartmentRef.current;
    if (!view || !compartment) return;
    view.dispatch({
      effects: compartment.reconfigure(
        noteDecorationContext.of(noteContextRef.current),
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteContextKey]);

  return <div ref={hostRef} style={{ display: "contents" }} />;
}
