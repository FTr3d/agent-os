import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import NotePreview from "./NotePreview";

/**
 * Hover preview popover for note links (Notes Notion-UX plan).
 *
 * `HoverPreview({ path, anchorRect, onOpen })` is one card anchored to the
 * hovered link's viewport rect, rendering the target note's content via the
 * existing `NotePreview` with bytes from the existing read API (`api.note` —
 * the same call the note page uses, so it works in the browser demo too). The
 * card appears after a 350ms hover timer; mouse-leave or Escape dismisses it;
 * links to the note currently open never preview; the "Open" affordance calls
 * `onOpen(path)` — when no callback is registered the button renders disabled
 * with a tooltip instead of silently no-oping.
 *
 * The popover is a hover REGION (`.hover-preview`) wrapping the visible card
 * (`.hover-preview__card`): the region's bridge padding sits exactly between
 * link and card, so the pointer path from link to Open is contiguous hoverable
 * surface — no dead zone that would dismiss the card mid-flight. The region
 * is placed so its bridge edge touches the anchor (below, or above when the
 * card flips over the link), and the card's own maxWidth/maxHeight are
 * viewport-limited, so the worst-case box never leaves the window.
 *
 * `showNoteHoverPreview` / `hideNoteHoverPreview` drive ONE shared popover
 * instance (a single lazily-created React root in `document.body`), so any
 * number of preview surfaces — rendered `NotePreview`s and the CodeMirror
 * hover hook in `decorations.ts` — replace the card instead of stacking.
 * Requests are deduped by (path, source): moving the pointer inside one link
 * never restarts the 350ms timer. The card dismisses when its source leaves
 * the document, and surfaces can invalidate it explicitly
 * (`noteHoverPreviewTarget` / `hideNoteHoverPreviewFrom`) when their content
 * stops backing the hovered link.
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
  /**
   * "Open" affordance: open this note in the app. Omitted where no open
   * callback is wired (e.g. the editor hover context before its integration
   * lands) — the button then renders disabled with a tooltip, never a silent
   * no-op.
   */
  onOpen?: (path: string) => void;
};

/** The card is never wider than this. */
export const HOVER_PREVIEW_MAX_WIDTH = 420;
/** The card is never taller than this. */
export const HOVER_PREVIEW_MAX_HEIGHT = 320;
/** Hover must hold this long before the card appears. */
export const HOVER_PREVIEW_DELAY_MS = 350;
/**
 * Dismissal after leaving goes through a short cancellable grace: a pointer
 * crossing a gap between link and card is over the page for a moment, and
 * reaching the card or region inside the window keeps the hover alive.
 */
export const HOVER_LEAVE_GRACE_MS = 120;
const EDGE_MARGIN = 8;
/** Hoverable region padding bridging link and card (never a dead zone). */
export const HOVER_PREVIEW_BRIDGE = 8;

type Placement = {
  /** Region (bridge + card) fixed top-left — the box spans to the anchor. */
  left: number;
  top: number;
  /** Which side of the anchor the bridge sits on. */
  side: "below" | "above";
  /**
   * Hoverable horizontal bridge inside the region box: with a short card
   * clamped left of a right-edge anchor, the region extends across the gap so
   * every downward crossing point between card and anchor is on it.
   */
  paddingLeft: number;
  paddingRight: number;
  /** Viewport-limited card caps: the card may never exceed these. */
  maxWidth: number;
  maxHeight: number;
};

/**
 * Place the region so its bridge edge touches the anchor (card below the
 * link, flipping above when the space below is taken) and clamp the CARD box
 * — width cap, height cap and position — so its worst case (a card filling
 * both caps) stays inside the viewport on both axes. The region box spans
 * horizontally from the card to the anchor (measured card width), closing any
 * gap that clamping leaves. The size used for placement is the measured card
 * size, or the caps before the first layout (the conservative worst case).
 */
function placeCard(
  rect: HoverAnchorRect,
  size: { width: number; height: number },
): Placement {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const maxWidth = Math.min(
    HOVER_PREVIEW_MAX_WIDTH,
    Math.max(0, viewportWidth - 2 * EDGE_MARGIN),
  );
  const maxHeight = Math.min(
    HOVER_PREVIEW_MAX_HEIGHT,
    Math.max(0, viewportHeight - 2 * EDGE_MARGIN),
  );
  const cardLeft = Math.min(
    Math.max(rect.left, EDGE_MARGIN),
    Math.max(EDGE_MARGIN, viewportWidth - maxWidth - EDGE_MARGIN),
  );
  const cardWidth = Math.max(0, size.width);
  const boxHeight = Math.min(
    size.height > 0 ? size.height : maxHeight,
    maxHeight,
  );
  let side: "below" | "above" = "below";
  let cardTop = rect.bottom + HOVER_PREVIEW_BRIDGE;
  if (cardTop + boxHeight > viewportHeight - EDGE_MARGIN) {
    const above = rect.top - HOVER_PREVIEW_BRIDGE - boxHeight;
    if (above >= EDGE_MARGIN) {
      side = "above";
      cardTop = above;
    }
  }
  cardTop = Math.min(
    Math.max(cardTop, EDGE_MARGIN),
    Math.max(EDGE_MARGIN, viewportHeight - boxHeight - EDGE_MARGIN),
  );
  const spanLeft = Math.min(rect.left, cardLeft);
  const spanRight = Math.max(rect.right, cardLeft + cardWidth);
  return {
    left: spanLeft,
    top: side === "below" ? cardTop - HOVER_PREVIEW_BRIDGE : cardTop,
    side,
    paddingLeft: cardLeft - spanLeft,
    paddingRight: spanRight - (cardLeft + cardWidth),
    maxWidth,
    maxHeight,
  };
}

export function HoverPreview({ path, anchorRect, onOpen }: HoverPreviewProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 });
  const [state, setState] = useState<{
    content: string | null;
    error: string | null;
  }>({ content: null, error: null });

  useEffect(() => {
    let cancelled = false;
    setState({ content: null, error: null });
    // The read API is imported lazily: `src/client/api` must not join this module's
    // static import graph (`demo.ts` already imports `NotePreview`, so a
    // static edge here would evaluate `isDemo` before test env stubs land).
    void (async () => {
      try {
        const { api } = await import("../../client/api");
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

  // Re-place once the card has real size (flip above when below is taken,
  // extend the horizontal bridge across the real gap to the anchor).
  useLayoutEffect(() => {
    const rect = cardRef.current?.getBoundingClientRect();
    const width = rect?.width ?? 0;
    const height = rect?.height ?? 0;
    setCardSize((previous) =>
      previous.width === width && previous.height === height
        ? previous
        : { width, height },
    );
  });

  const place = placeCard(anchorRect, cardSize);

  return (
    <div
      className={`hover-preview hover-preview--${place.side}`}
      data-testid="hover-preview"
      role="dialog"
      aria-label={`Note preview: ${path}`}
      style={{
        position: "fixed",
        left: place.left,
        top: place.top,
        paddingLeft: place.paddingLeft,
        paddingRight: place.paddingRight,
      }}
      onMouseOver={() => cancelScheduledHideNoteHoverPreview()}
      onMouseLeave={(event) => {
        // Returning to the same link is still this hover (the pointer may
        // cross the bridge edge on its way back).
        const next = event.relatedTarget as Element | null;
        const nextLink = next?.closest?.("[data-wikilink-path]");
        if (nextLink?.getAttribute("data-wikilink-path") === path) return;
        scheduleHideNoteHoverPreview();
      }}
    >
      <div
        ref={cardRef}
        className="hover-preview__card"
        style={{ maxWidth: place.maxWidth, maxHeight: place.maxHeight }}
      >
        <div className="hover-preview__header">
          <span className="hover-preview__path">{path}</span>
          <button
            type="button"
            className={
              onOpen
                ? "hover-preview__open"
                : "hover-preview__open hover-preview__open--disabled"
            }
            disabled={onOpen === undefined}
            title={
              onOpen
                ? undefined
                : "Opening notes from this surface is not wired yet"
            }
            onClick={() => {
              if (!onOpen) return;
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
    </div>
  );
}

type HoverRequest = {
  path: string;
  anchorRect: HoverAnchorRect;
  /**
   * "Open" delivery, when the surface has one. Absent means the card's Open
   * button renders disabled with a tooltip.
   */
  onOpen?: (path: string) => void;
  /**
   * The note currently open (previewed or edited). Links to it never preview
   * — "the link's own note" rule — and callers pass it so the check lives in
   * one place.
   */
  currentPath?: string;
  /**
   * The hovered element or its stable surface root. When it leaves the
   * document — surface unmounted, note re-rendered, editor destroyed — the
   * hover is over and the card dismisses, so it can never outlive its link.
   */
  source: Element;
};

let host: HTMLElement | null = null;
let root: Root | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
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

/** The hover request the card shows or the timer is about to show. */
export function noteHoverPreviewTarget(): {
  path: string;
  source: Element;
} | null {
  return shown ?? pending;
}

/**
 * Dismiss only hovers owned by `source` (used when a surface determines its
 * content no longer backs the hovered link — e.g. an editor document change
 * removed the marked span). Hovers on other surfaces are untouched.
 */
export function hideNoteHoverPreviewFrom(source: Element): void {
  const owned = (request: HoverRequest | null): boolean =>
    request !== null && request.source === source;
  if (owned(pending)) {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    pending = null;
  }
  if (owned(shown)) {
    shown = null;
    paint();
  }
}

/**
 * Start (or restart) the 350ms hover timer for one link. A hover on the
 * note's own link is ignored entirely, and any earlier hover on a different
 * link is cancelled — the pointer moved. Requests are deduped by (path,
 * source): pointer motion INSIDE one link (formatted inner text, nested
 * marks) never restarts the running timer. When the timer fires, the single
 * shared card shows this request (replacing whatever it showed before).
 */
export function showNoteHoverPreview(request: HoverRequest): void {
  if (typeof document === "undefined") return;
  // Re-entering a link (any link) is the opposite of leaving: any pending
  // leave dismissal is off — including for the very link being re-entered,
  // whose timer the dedupe below keeps running.
  cancelScheduledHideNoteHoverPreview();
  const same = (other: HoverRequest | null): boolean =>
    other !== null &&
    other.path === request.path &&
    other.source === request.source;
  if (same(shown) || same(pending)) return;
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  pending = null;
  if (
    request.currentPath !== undefined &&
    request.path === request.currentPath
  ) {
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
  cancelScheduledHideNoteHoverPreview();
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

/**
 * Dismiss through the cancellable leave grace (`HOVER_LEAVE_GRACE_MS`) —
 * used whenever the pointer leaves a hoverable surface. Any gap crossing
 * (clamped placement, curved pointer paths) keeps the card alive as long as
 * the pointer reaches the card, its region or the link again in time.
 */
export function scheduleHideNoteHoverPreview(): void {
  cancelScheduledHideNoteHoverPreview();
  hideTimer = setTimeout(() => {
    hideTimer = null;
    hideNoteHoverPreview();
  }, HOVER_LEAVE_GRACE_MS);
}

/** The pointer re-entered a hoverable surface: the leave is off. */
export function cancelScheduledHideNoteHoverPreview(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

export default HoverPreview;
