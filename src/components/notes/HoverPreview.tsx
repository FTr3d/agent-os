import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import NotePreview from "../NotePreview";

/**
 * Hover preview popover for note links (Notes Notion-UX plan).
 *
 * `HoverPreview({ path, anchorRect, onOpen })` is one ≤420px card anchored to
 * the hovered link's viewport rect, rendering the target note's content via
 * the existing `NotePreview` with bytes from the existing read API
 * (`api.note` — the same call the note page uses, so it works in the browser
 * demo too). The card appears after a 350ms hover timer; mouse-leave or
 * Escape dismisses it; links to the note currently open never preview; the
 * "Open" affordance calls `onOpen(path)`.
 *
 * `showNoteHoverPreview` / `hideNoteHoverPreview` drive ONE shared popover
 * instance (a single lazily-created React root in `document.body`), so any
 * number of preview surfaces — rendered `NotePreview`s and the CodeMirror
 * hover hook in `decorations.ts` — replace the card instead of stacking.
 */

/** Geometry of the hovered link, as returned by `getBoundingClientRect`. */
export type HoverAnchorRect = {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
};

export type HoverPreviewProps = {
  /** Workspace-relative path of the note to preview. */
  path: string;
  /** Viewport rect of the hovered link the card anchors to. */
  anchorRect: HoverAnchorRect;
  /** "Open" affordance: open this note in the app. */
  onOpen: (path: string) => void;
};

/** The card is never wider than this. */
export const HOVER_PREVIEW_MAX_WIDTH = 420;
/** Hover must hold this long before the card appears. */
export const HOVER_PREVIEW_DELAY_MS = 350;
const EDGE_MARGIN = 8;

/**
 * Fixed position just below the anchor, clamped to the viewport: the card
 * flips above the link when the space below is taken, and never leaves the
 * window on either axis. Deterministic from the rect plus the measured card
 * height (0 before first layout, which keeps the first paint anchored below).
 */
function clampedPosition(
  rect: HoverAnchorRect,
  cardHeight: number,
): CSSProperties {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const width = Math.min(
    HOVER_PREVIEW_MAX_WIDTH,
    Math.max(0, viewportWidth - 2 * EDGE_MARGIN),
  );
  const left = Math.min(
    Math.max(rect.left, EDGE_MARGIN),
    Math.max(EDGE_MARGIN, viewportWidth - width - EDGE_MARGIN),
  );
  let top = rect.bottom + EDGE_MARGIN;
  if (
    top + cardHeight + EDGE_MARGIN > viewportHeight &&
    rect.top - EDGE_MARGIN - cardHeight >= EDGE_MARGIN
  ) {
    top = rect.top - EDGE_MARGIN - cardHeight;
  }
  top = Math.min(
    Math.max(top, EDGE_MARGIN),
    Math.max(EDGE_MARGIN, viewportHeight - cardHeight - EDGE_MARGIN),
  );
  return {
    position: "fixed",
    left,
    top,
    maxWidth: HOVER_PREVIEW_MAX_WIDTH,
  };
}

export function HoverPreview({ path, anchorRect, onOpen }: HoverPreviewProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState(0);
  const [state, setState] = useState<{
    content: string | null;
    error: string | null;
  }>({ content: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ content: null, error: null });
    // The read API is imported lazily: `src/api` must not join this module's
    // static import graph (`demo.ts` already imports `NotePreview`, so a
    // static edge here would evaluate `isDemo` before test env stubs land).
    void (async () => {
      try {
        const { api } = await import("../../api");
        const note = await api.note(path);
        if (!cancelled) setState({ content: note.content, error: null });
      } catch {
        if (!cancelled) {
          setState({ content: null, error: `Could not load ${path}.` });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [path]);

  // Re-clamp once the card has real height (flip above when below is taken).
  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight ?? 0;
    setCardHeight((previous) => (previous === height ? previous : height));
  });

  return (
    <div
      ref={cardRef}
      className="hover-preview"
      data-testid="hover-preview"
      role="dialog"
      aria-label={`Note preview: ${path}`}
      style={clampedPosition(anchorRect, cardHeight)}
      onMouseLeave={() => hideNoteHoverPreview()}
    >
      <div className="hover-preview__header">
        <span className="hover-preview__path">{path}</span>
        <button
          type="button"
          className="hover-preview__open"
          onClick={() => {
            hideNoteHoverPreview();
            onOpen(path);
          }}
        >
          Open
        </button>
      </div>
      <div className="hover-preview__body">
        {state.error !== null ? (
          <p className="hover-preview__error">{state.error}</p>
        ) : state.content === null ? (
          <p className="hover-preview__loading">Loading preview…</p>
        ) : (
          <NotePreview content={state.content} currentPath={path} />
        )}
      </div>
    </div>
  );
}

type HoverRequest = {
  path: string;
  anchorRect: HoverAnchorRect;
  onOpen: (path: string) => void;
  /**
   * The note currently open (previewed or edited). Links to it never preview
   * — "the link's own note" rule — and callers pass it so the check lives in
   * one place.
   */
  currentPath?: string;
  /**
   * The hovered element (or its stable surface root). When it leaves the
   * document — surface unmounted, note re-rendered, editor destroyed — the
   * hover is over and the card dismisses, so it can never outlive its link.
   */
  source: Element;
};

let host: HTMLElement | null = null;
let root: Root | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let pending: HoverRequest | null = null;
let shown: HoverRequest | null = null;
let observer: MutationObserver | null = null;

function paint(): void {
  // Synchronous with the hover/leave event so the card never lags the pointer
  // (a scheduled concurrent render would leave a stale card on screen).
  flushSync(() => {
    root?.render(
      shown ? (
        <HoverPreview
          path={shown.path}
          anchorRect={shown.anchorRect}
          onOpen={shown.onOpen}
        />
      ) : null,
    );
  });
}

function ensureRoot(): void {
  if (root || typeof document === "undefined") return;
  host = document.createElement("div");
  host.className = "hover-preview-host";
  document.body.appendChild(host);
  root = createRoot(host);
  // Escape dismisses wherever the pointer is (the card or the link).
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideNoteHoverPreview();
  });
}

/**
 * When the hovered link leaves the document the hover is over: the surface
 * unmounted, the note re-rendered or the editor was destroyed. Dismissing on
 * detach keeps the shared card from ever outliving its anchor (a card that
 * outlived its surface would also leak into unrelated screens and tests).
 */
function ensureObserver(): void {
  if (
    observer ||
    typeof document === "undefined" ||
    typeof MutationObserver === "undefined"
  ) {
    return;
  }
  observer = new MutationObserver(() => {
    if (
      (pending !== null && !pending.source.isConnected) ||
      (shown !== null && !shown.source.isConnected)
    ) {
      hideNoteHoverPreview();
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

/**
 * Start (or restart) the 350ms hover timer for one link. A hover on the
 * note's own link is ignored entirely, and any earlier pending hover is
 * cancelled — the pointer moved. When the timer fires, the single shared card
 * shows this request (replacing whatever it showed before).
 */
export function showNoteHoverPreview(request: HoverRequest): void {
  if (typeof document === "undefined") return;
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  pending = null;
  if (request.currentPath !== undefined && request.path === request.currentPath) {
    return;
  }
  ensureRoot();
  ensureObserver();
  pending = request;
  timer = setTimeout(() => {
    timer = null;
    shown = pending;
    paint();
  }, HOVER_PREVIEW_DELAY_MS);
}

/** Cancel the pending hover and unmount the card (leave / Escape / open). */
export function hideNoteHoverPreview(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  pending = null;
  if (shown !== null) {
    shown = null;
    paint();
  }
}

export default HoverPreview;
