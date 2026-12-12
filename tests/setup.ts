import { EditorView } from "@codemirror/view";
import { configure } from "@testing-library/react";

if (typeof window !== "undefined") {
  // Coverage instrumentation slows jsdom + real HTTP enough that a 1s
  // Testing Library wait can miss a correct render. Keep the suite's
  // behavioral timeouts generous; a genuine missing element still fails.
  configure({ asyncUtilTimeout: 15000 });
}

// Shared jsdom shims. Keep every shim guarded so node-only suites are untouched.
if (typeof window !== "undefined") {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false;
      },
    })) as unknown as typeof window.matchMedia;
  }

  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }

  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = function scrollIntoView() {};
  }
  if (!Element.prototype.scrollTo) {
    Element.prototype.scrollTo = function scrollTo() {};
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.getAnimations) {
    Element.prototype.getAnimations = () => [];
  }
  if (!Element.prototype.animate) {
    Element.prototype.animate = (() =>
      ({
        finished: Promise.resolve(),
        cancel() {},
        commitStyles() {},
        finish() {},
        play() {},
        pause() {},
        reverse() {},
        updatePlaybackRate() {},
        addEventListener() {},
        removeEventListener() {},
        onfinish: null,
        oncancel: null,
        currentTime: 0,
        playbackRate: 1,
        playState: "finished",
      }) as unknown as Animation) as typeof Element.prototype.animate;
  }
  if (typeof SVGGeometryElement === "undefined") {
    (
      globalThis as unknown as { SVGGeometryElement: typeof SVGElement }
    ).SVGGeometryElement = SVGElement;
  }
  // jsdom Ranges have no layout: CodeMirror measures text through
  // Range#getClientRects. Return empty measurements instead of throwing.
  if (typeof Range !== "undefined") {
    if (!Range.prototype.getClientRects) {
      Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    }
    if (!Range.prototype.getBoundingClientRect) {
      Range.prototype.getBoundingClientRect = () =>
        ({
          x: 0,
          y: 0,
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          width: 0,
          height: 0,
          toJSON() {
            return {};
          },
        }) as DOMRect;
    }
  }
  if (typeof CSS === "undefined") {
    (globalThis as unknown as { CSS: { escape(value: unknown): string } }).CSS =
      {
        escape(value: unknown) {
          return String(value).replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
        },
      };
  } else if (!CSS.escape) {
    (CSS as unknown as { escape(value: unknown): string }).escape = (value) =>
      String(value).replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
  }
}

/**
 * Legacy textarea adapter for CodeMirror editors — TEST INFRASTRUCTURE ONLY.
 *
 * The pre-existing suites interact with "Markdown editor" exactly as they
 * interacted with the textarea it replaced: `.value` reads/writes,
 * `fireEvent.change`, `userEvent.type` (which clicks first and expects typing
 * to append at the end) and `user.clear`. This adapter provides that contract
 * for UNTRUSTED (synthetic) events only — real input is left entirely to
 * CodeMirror. Tests can switch the adapter off with
 * `globalThis.__noteEditorNativeInput = true` to exercise the native path
 * (jsdom cannot produce `isTrusted` events).
 */
if (typeof window !== "undefined") {
  type CMView = InstanceType<typeof EditorView>;

  function nativeInputOnly(): boolean {
    return (
      (globalThis as { __noteEditorNativeInput?: boolean })
        .__noteEditorNativeInput === true
    );
  }

  function viewFor(node: EventTarget | null): CMView | undefined {
    if (!node || (node as Node).nodeType !== 1) return undefined;
    const el = node as HTMLElement;
    return (
      EditorView.findFromDOM(el) ??
      EditorView.findFromDOM(el.closest(".cm-content") ?? el) ??
      undefined
    );
  }

  // `.value` mirror on the labelled CM content element (always a div). It
  // lives on `HTMLDivElement.prototype` so `fireEvent`'s native-value setter —
  // which inspects exactly one prototype level — finds it; native
  // input/textarea `value` accessors live higher up and shadow this one.
  Object.defineProperty(HTMLDivElement.prototype, "value", {
    configurable: true,
    get(this: HTMLElement): string | undefined {
      const view = viewFor(this);
      return view ? view.state.doc.toString() : undefined;
    },
    set(this: HTMLElement, next: string) {
      const view = viewFor(this);
      if (!view) {
        Object.defineProperty(this, "value", {
          value: next,
          writable: true,
          configurable: true,
          enumerable: true,
        });
        return;
      }
      if (view.state.readOnly) return;
      const text = String(next);
      if (text === view.state.doc.toString()) return;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor: text.length },
      });
    },
  });

  function stateRange(view: CMView): { from: number; to: number } {
    const main = view.state.selection.main;
    return { from: main.from, to: main.to };
  }

  // Map the live DOM selection into the document where possible (a select-all
  // before clearing, for example); fall back to the editor's own selection.
  function editRange(view: CMView): { from: number; to: number } {
    const content = view.contentDOM;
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
    return stateRange(view);
  }

  function replaceRange(
    view: CMView,
    from: number,
    to: number,
    insert: string,
  ): void {
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
    });
  }

  // Synthetic input is applied through transactions instead of DOM mutation:
  // jsdom's editing model does not reliably drive CodeMirror's DOM observer
  // for deletions. Typing follows the textarea caret contract (appends at the
  // end); deletions honor the live DOM selection so select-all-then-clear
  // still empties the document.
  document.addEventListener(
    "beforeinput",
    (event: Event) => {
      if (event.isTrusted || nativeInputOnly()) return;
      const view = viewFor(event.target);
      if (!view || view.state.readOnly) return;
      event.preventDefault();
      const inputEvent = event as InputEvent;
      const inputType = inputEvent.inputType;
      const data = inputEvent.data ?? "";
      switch (inputType) {
        case "insertText":
        case "insertReplacementText":
        case "insertFromPaste":
        case "insertFromDrop": {
          const { from, to } = stateRange(view);
          if (data) replaceRange(view, from, to, data);
          break;
        }
        case "insertParagraph":
        case "insertLineBreak": {
          const { from, to } = stateRange(view);
          replaceRange(view, from, to, "\n");
          break;
        }
        case "deleteContentBackward":
        case "deleteWordBackward":
        case "deleteSoftLineBackward": {
          const { from, to } = editRange(view);
          if (from !== to) replaceRange(view, from, to, "");
          else replaceRange(view, Math.max(0, from - 1), from, "");
          break;
        }
        case "deleteContentForward":
        case "deleteWordForward":
        case "deleteSoftLineForward": {
          const { from, to } = editRange(view);
          if (from !== to) replaceRange(view, from, to, "");
          else
            replaceRange(
              view,
              from,
              Math.min(view.state.doc.length, from + 1),
              "",
            );
          break;
        }
        case "deleteByCut":
        case "deleteByDrag":
        case "deleteContent": {
          const { from, to } = editRange(view);
          replaceRange(view, from, to, "");
          break;
        }
        default:
          break;
      }
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (event: Event) => {
      if (event.isTrusted || nativeInputOnly()) return;
      const view = viewFor(event.target);
      if (!view || view.state.readOnly) return;
      const keyEvent = event as KeyboardEvent;
      if (keyEvent.isComposing) return;
      if (keyEvent.ctrlKey || keyEvent.metaKey || keyEvent.altKey) return;
      // The textarea caret contract applies to every editing key.
      const editingKey =
        keyEvent.key.length === 1 ||
        keyEvent.key === "Enter" ||
        keyEvent.key === "Backspace" ||
        keyEvent.key === "Delete";
      if (!editingKey) return;
      const end = view.state.doc.length;
      const main = view.state.selection.main;
      if (main.empty && main.head === end) return;
      view.dispatch({ selection: { anchor: end } });
    },
    true,
  );
}

export {};
