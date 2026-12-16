// @vitest-environment jsdom
/**
 * Task 12 — hover preview popover on links (Notes Notion-UX plan), round-1
 * fix set.
 *
 * Contract under test: hovering a resolved link (rendered preview or editor
 * decoration) starts ONE 350ms timer — at 349ms nothing renders, at 350ms a
 * card (≤420px wide, ≤320px tall caps, viewport-limited on both, position
 * clamped so the bounding box never leaves the window) renders the target
 * note's content through the existing `NotePreview`, with the note bytes
 * coming from the existing read API (`api.note`). The hover region is
 * contiguous with the anchor on BOTH axes (no dead zone — the pointer path to
 * Open is hoverable), moving within one link never restarts the timer,
 * mouse-leave (through a cancellable leave grace) and Escape unmount the card,
 * a link to the note currently open never previews, unresolved links are
 * inert, one shared popover instance replaces the card instead of stacking,
 * and editor hovers die with their link (doc replaced → dismissed) while
 * harmless decoration rebuilds keep the card.
 */
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../../shared/types";
import NotePreview from "../../src/components/notes/NotePreview";
import HoverPreview, {
  HOVER_LEAVE_GRACE_MS,
  HOVER_PREVIEW_DELAY_MS,
  hideNoteHoverPreview,
} from "../../src/components/notes/HoverPreview";
import {
  noteDecorationContext,
  noteDecorations,
} from "../../src/components/notes/decorations";
import NoteEditor from "../../src/components/notes/NoteEditor";
import { api } from "../../src/client/api";

vi.mock("../../src/client/api", () => ({
  api: { note: vi.fn() },
  isDemo: false,
}));

const noteMock = vi.mocked(api.note);

const settings: WorkspaceLinkSettings = {
  workspaceId: "ws-hover",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "obsidian",
  detail: "fixed test fixture",
};

const BRIDGE = 8;

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  noteMock.mockReset();
  noteMock.mockImplementation(async (path: string) => ({
    path,
    revision: "rev-hover",
    content: `# ${path}\n\nFirst line of ${path}.\n\nSecond line of ${path}.`,
  }));
});

afterEach(() => {
  hideNoteHoverPreview();
  cleanup();
  vi.useRealTimers();
  setViewport(1024, 768);
});

/** Preview with one link per hover rule: other note, own note, unresolved. */
function renderPreview(currentPath = "Index.md") {
  return render(
    <NotePreview
      content={"See [[Target]] and [[Other]] and [[Self]] and [[Nope]] here."}
      currentPath={currentPath}
      onOpenNote={() => {}}
      resolveNotePath={(target) =>
        target === "Target"
          ? "Target.md"
          : target === "Other"
            ? "Other.md"
            : target === "Self"
              ? "Index.md"
              : null
      }
    />,
  );
}

function link(path: string): HTMLElement {
  const element = document.querySelector(`[data-wikilink-path="${path}"]`);
  expect(element, `link to ${path} rendered`).toBeTruthy();
  return element as HTMLElement;
}

function region(): HTMLElement {
  return screen.getByTestId("hover-preview") as HTMLElement;
}

function hoverCard(): HTMLElement {
  const card = region().querySelector(".hover-preview__card");
  expect(card, "card inside the hover region").toBeTruthy();
  return card as HTMLElement;
}

function px(value: string): number {
  return Number.parseFloat(value);
}

/**
 * jsdom has no layout (getBoundingClientRect is always zero), so the card's
 * rendered box is asserted from the exact values that define it in a real
 * browser: the region's fixed position plus the card's viewport-limited
 * inline caps. The worst case — a card filling both caps — must fit the
 * window; any real layout is smaller.
 */
function worstCaseBox(): {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
} {
  const root = region();
  const card = hoverCard();
  const left = px(root.style.left) + px(root.style.paddingLeft || "0px");
  const below = root.className.includes("hover-preview--below");
  const top = px(root.style.top) + (below ? BRIDGE : 0);
  const width = px(card.style.maxWidth);
  const height = px(card.style.maxHeight);
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

describe("HoverPreview — the shared hover card", () => {
  test("appears only after the 350ms hover delay and shows the mocked note's first lines", async () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(349);
    });
    expect(screen.queryByTestId("hover-preview")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    await act(async () => {});
    expect(screen.getByText("First line of Target.md.")).toBeTruthy();
    expect(noteMock).toHaveBeenCalledWith("Target.md");
    expect(HOVER_PREVIEW_DELAY_MS).toBe(350);
  });

  test("mouse-leave unmounts the card after the cancellable leave grace", () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    act(() => {
      fireEvent.mouseOut(link("Target.md"), { relatedTarget: document.body });
    });
    // Leave dismisses through the leave grace: a pointer crossing a gap may
    // still reach the card inside the window.
    act(() => {
      vi.advanceTimersByTime(HOVER_LEAVE_GRACE_MS - 1);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByTestId("hover-preview")).toBeNull();
  });

  test("Escape unmounts the card", () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByTestId("hover-preview")).toBeNull();
  });

  test("never previews the link's own note", () => {
    renderPreview("Index.md");
    fireEvent.mouseOver(link("Index.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.queryByTestId("hover-preview")).toBeNull();
  });

  test("unresolved wikilinks are inert: no timer, no card", () => {
    renderPreview();
    const unresolved = document.querySelector('[data-unresolved="true"]');
    expect(unresolved).toBeTruthy();
    fireEvent.mouseOver(unresolved as HTMLElement);
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.queryByTestId("hover-preview")).toBeNull();
  });

  test("the Open affordance hands the link's path to onOpen", () => {
    const onOpen = vi.fn();
    render(
      <NotePreview
        content={"See [[Target]]."}
        currentPath="Index.md"
        onOpenNote={onOpen}
        resolveNotePath={() => "Target.md"}
      />,
    );
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("Target.md");
    expect(screen.queryByTestId("hover-preview")).toBeNull();
  });

  test("Open renders disabled with a tooltip when no callback is registered", () => {
    render(
      <HoverPreview
        path="Target.md"
        anchorRect={{
          top: 10,
          left: 10,
          bottom: 30,
          right: 40,
          width: 30,
          height: 20,
        }}
      />,
    );
    const open = screen.getByRole("button", { name: "Open" });
    expect((open as HTMLButtonElement).disabled).toBe(true);
    expect(open.getAttribute("title")).toBeTruthy();
  });

  test("one shared popover: a second hover replaces the card instead of stacking", async () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getAllByTestId("hover-preview")).toHaveLength(1);
    fireEvent.mouseOver(link("Other.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getAllByTestId("hover-preview")).toHaveLength(1);
    await act(async () => {});
    expect(screen.getByText("First line of Other.md.")).toBeTruthy();
    expect(screen.queryByText("First line of Target.md.")).toBeNull();
  });

  test("moving within one formatted link does not restart the 350ms timer", () => {
    render(
      <NotePreview
        content={"See [outer **inner**](Target.md) here."}
        currentPath="Index.md"
        onOpenNote={() => {}}
        resolveNotePath={() => "Target.md"}
      />,
    );
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const strong = link("Target.md").querySelector("strong");
    expect(strong, "formatted inner text inside the link").toBeTruthy();
    fireEvent.mouseOver(strong as HTMLElement, {
      relatedTarget: link("Target.md"),
    });
    act(() => {
      vi.advanceTimersByTime(50);
    });
    // 350ms total since the pointer entered the link — not 650ms.
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
  });
});

describe("HoverPreview — viewport bounding box", () => {
  const anchor = {
    top: 100,
    left: 200,
    bottom: 120,
    right: 260,
    width: 60,
    height: 20,
  };

  test("the worst-case bounding box stays inside the window (narrow viewport)", () => {
    setViewport(320, 200);
    render(
      <HoverPreview path="Target.md" anchorRect={anchor} onOpen={() => {}} />,
    );
    const box = worstCaseBox();
    const card = hoverCard();
    expect(px(card.style.maxWidth)).toBeLessThanOrEqual(window.innerWidth);
    expect(px(card.style.maxHeight)).toBeLessThanOrEqual(window.innerHeight);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  });

  test("the worst-case bounding box stays inside the window (card wider than the anchor)", async () => {
    render(
      <HoverPreview
        path="Target.md"
        anchorRect={{
          top: 750,
          left: 2000,
          bottom: 770,
          right: 2020,
          width: 20,
          height: 20,
        }}
        onOpen={() => {}}
      />,
    );
    const box = worstCaseBox();
    const card = hoverCard();
    expect(card.style.maxWidth).toBe("420px");
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
    await act(async () => {});
    expect(screen.getByText("First line of Target.md.")).toBeTruthy();
  });

  test("the hover region is contiguous with the anchor — no dead zone below the link", () => {
    render(
      <HoverPreview path="Target.md" anchorRect={anchor} onOpen={() => {}} />,
    );
    const root = region();
    expect(root.className).toContain("hover-preview--below");
    // The region starts exactly at the link's bottom edge: the pointer path
    // from link to card crosses hoverable region padding, never a gap.
    expect(px(root.style.top)).toBe(anchor.bottom);
  });

  test("the region bridges from above when the card flips over the anchor", () => {
    render(
      <HoverPreview
        path="Target.md"
        anchorRect={{
          top: 700,
          left: 100,
          bottom: 720,
          right: 160,
          width: 60,
          height: 20,
        }}
        onOpen={() => {}}
      />,
    );
    const root = region();
    expect(root.className).toContain("hover-preview--above");
    const card = hoverCard();
    // Region bottom edge ends exactly at the link's top edge (worst-case
    // card height = the cap, the same value placement used).
    expect(px(root.style.top) + px(card.style.maxHeight) + BRIDGE).toBe(700);
  });

  test("right-edge placement: the region bridges the real horizontal gap to the anchor", () => {
    // A short card near the right edge is clamped left of its anchor. jsdom
    // has no layout, so the measured card size is stubbed to a realistic short
    // card (120×40) and the rest of the geometry is derived from the
    // placement's own computed values — this is the horizontal-axis case.
    const zero = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      toJSON: () => ({}),
    } as DOMRect;
    const rectSpy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains("hover-preview__card")) {
          return {
            ...zero,
            right: 120,
            bottom: 40,
            width: 120,
            height: 40,
          } as DOMRect;
        }
        return zero;
      });
    try {
      const anchor = {
        top: 100,
        left: 880,
        bottom: 120,
        right: 940,
        width: 60,
        height: 20,
      };
      render(
        <HoverPreview path="Target.md" anchorRect={anchor} onOpen={() => {}} />,
      );
      const root = region();
      const regionLeft = px(root.style.left);
      const padLeft = px(root.style.paddingLeft || "0px");
      const padRight = px(root.style.paddingRight || "0px");
      const cardLeft = regionLeft + padLeft;
      const cardRight = cardLeft + 120;
      // The defect geometry: the short card sits entirely left of its anchor,
      // leaving a horizontal gap the vertical-only bridge never covered.
      expect(cardRight).toBeLessThan(anchor.left);
      // Horizontal contact: the region spans from the card all the way to the
      // anchor's right edge, so every downward crossing point is on it.
      expect(cardLeft).toBeLessThanOrEqual(anchor.left);
      expect(cardLeft + 120 + padRight).toBeGreaterThanOrEqual(anchor.right);
      // Vertical contact unchanged: the region's bridge edge touches the
      // anchor's bottom edge.
      expect(px(root.style.top)).toBe(anchor.bottom);
    } finally {
      rectSpy.mockRestore();
    }
  });

  test("a gap crossing survives the leave grace when the pointer reaches the region", () => {
    const onOpen = vi.fn();
    render(
      <NotePreview
        content={"See [[Target]]."}
        currentPath="Index.md"
        onOpenNote={onOpen}
        resolveNotePath={() => "Target.md"}
      />,
    );
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    act(() => {
      fireEvent.mouseOut(link("Target.md"), { relatedTarget: document.body });
    });
    // Crossing the real gap takes the pointer over the page first; reaching
    // the region inside the grace cancels the dismissal.
    act(() => {
      fireEvent.mouseOver(region(), { relatedTarget: document.body });
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("Target.md");
  });

  test("pointer moving from the link into the card region keeps it open and Open clickable", () => {
    const onOpen = vi.fn();
    render(
      <NotePreview
        content={"See [[Target]]."}
        currentPath="Index.md"
        onOpenNote={onOpen}
        resolveNotePath={() => "Target.md"}
      />,
    );
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    // Crossing the boundary: the related target is the region (its bridge
    // padding is what the pointer hits at the link's bottom edge).
    act(() => {
      fireEvent.mouseOut(link("Target.md"), { relatedTarget: region() });
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("Target.md");
  });

  test("returning from the card to the link keeps the card open", () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    act(() => {
      fireEvent.mouseOut(link("Target.md"), { relatedTarget: region() });
    });
    act(() => {
      fireEvent.mouseOut(region(), { relatedTarget: link("Target.md") });
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
  });
});

describe("editor hover hook (decorations.ts)", () => {
  function mountEditor(
    currentPath: string,
    onOpenNote?: (path: string) => void,
  ): {
    view: EditorView;
    parent: HTMLElement;
  } {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({
      doc: "See [[Alpha]] here.",
      extensions: [
        noteDecorations,
        noteDecorationContext.of({
          linkSettings: settings,
          notes: ["Alpha.md"],
          currentPath,
          onOpenNote,
        }),
      ],
      parent,
    });
    return { view, parent };
  }

  function editorSpan(parent: HTMLElement): HTMLElement {
    const span = parent.querySelector(".note-cm__wikilink--resolved");
    expect(span).toBeTruthy();
    return span as HTMLElement;
  }

  test("previews from the decoration spans — 349ms nothing, 350ms the card", async () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      const span = editorSpan(parent);
      expect(span.getAttribute("data-wikilink-path")).toBe("Alpha.md");
      fireEvent.mouseOver(span);
      act(() => {
        vi.advanceTimersByTime(349);
      });
      expect(screen.queryByTestId("hover-preview")).toBeNull();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
      await act(async () => {});
      expect(screen.getByText("First line of Alpha.md.")).toBeTruthy();
      expect(noteMock).toHaveBeenCalledWith("Alpha.md");
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("never previews the note being edited", () => {
    const { view, parent } = mountEditor("Alpha.md");
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("replacing the document with link-less text dismisses the shown card", () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
      act(() => {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: "no links here",
          },
        });
      });
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("a pending hover is cancelled when its link leaves the document", () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(100);
      });
      act(() => {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: "no links here",
          },
        });
      });
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("harmless rebuilds and edits that keep the link do not dismiss the card", () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
      // Cursor move: decorations rebuild, spans are replaced.
      act(() => {
        view.dispatch({ selection: { anchor: 0 } });
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
      // Edit that keeps the link resolvable.
      act(() => {
        view.dispatch({ changes: { from: 0, insert: "intro " } });
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("editor Open is disabled with a tooltip when no onOpenNote is wired", () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      const open = screen.getByRole("button", { name: "Open" });
      expect((open as HTMLButtonElement).disabled).toBe(true);
      expect(open.getAttribute("title")).toBeTruthy();
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });

  test("editor Open delivers onOpenNote from the hover context", () => {
    const onOpen = vi.fn();
    const { view, parent } = mountEditor("Index.md", onOpen);
    try {
      fireEvent.mouseOver(editorSpan(parent));
      act(() => {
        vi.advanceTimersByTime(350);
      });
      const open = screen.getByRole("button", { name: "Open" });
      expect((open as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(open);
      expect(onOpen).toHaveBeenCalledWith("Alpha.md");
    } finally {
      hideNoteHoverPreview();
      view.destroy();
      parent.remove();
    }
  });
});

describe("NoteEditor hover Open delivery (deferred T12 wiring)", () => {
  /**
   * The deferred integration under regression: `NoteEditor` must thread its
   * `onOpenNote` prop into the `noteDecorationContext`, so the editor-side
   * hover card's Open is clickable and delivers the link path — and stays
   * disabled when the prop is absent.
   */
  function editorElement(onOpenNote?: (path: string) => void) {
    return (
      <NoteEditor
        value={"See [[Alpha]] here."}
        onChange={() => {}}
        currentPath="Index.md"
        noteNames={["Alpha.md"]}
        linkSettings={settings}
        onOpenNote={onOpenNote}
      />
    );
  }

  function renderEditor(onOpenNote?: (path: string) => void) {
    return render(editorElement(onOpenNote));
  }

  function editorLink(): HTMLElement {
    const span = document.querySelector(
      '.note-cm__wikilink--resolved[data-wikilink-path="Alpha.md"]',
    );
    expect(span, "resolved wikilink decoration span").toBeTruthy();
    return span as HTMLElement;
  }

  test("editor hover Open is clickable and hands the link path to onOpenNote", () => {
    const onOpenNote = vi.fn();
    renderEditor(onOpenNote);
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      const open = screen.getByRole("button", {
        name: "Open",
      }) as HTMLButtonElement;
      expect(open.disabled).toBe(false);
      fireEvent.click(open);
      expect(onOpenNote).toHaveBeenCalledWith("Alpha.md");
    } finally {
      hideNoteHoverPreview();
    }
  });

  test("editor hover Open stays disabled when NoteEditor gets no onOpenNote", () => {
    renderEditor();
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      const open = screen.getByRole("button", {
        name: "Open",
      }) as HTMLButtonElement;
      expect(open.disabled).toBe(true);
      expect(open.getAttribute("title")).toBeTruthy();
    } finally {
      hideNoteHoverPreview();
    }
  });

  // Callback-presence flips invalidate what an up card or a pending request
  // captured (an enabled Open that would deliver nothing, or a disabled Open
  // despite the callback arriving). The editor-owned hover is dismissed on the
  // flip — deterministic, the T12 pattern for a hovered link that stopped
  // being backed — and a fresh hover reads the new context.

  test("a shown card is dismissed when the wired callback is removed", () => {
    const onOpenNote = vi.fn();
    const { rerender } = renderEditor(onOpenNote);
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      expect(screen.getByTestId("hover-preview")).toBeTruthy();
      rerender(editorElement());
      // The card captured an enabled Open that would now deliver nothing.
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
    }
  });

  test("callback added while the card is up: the stale card dismisses and a fresh hover's Open is clickable", () => {
    const onOpenNote = vi.fn();
    const { rerender } = renderEditor();
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      expect(
        (screen.getByRole("button", { name: "Open" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      rerender(editorElement(onOpenNote));
      // The up card captured "no callback" — it cannot be trusted to flip its
      // own affordance; it dismisses.
      expect(screen.queryByTestId("hover-preview")).toBeNull();
      // A fresh hover reads the new context: Open is clickable and delivers.
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      const open = screen.getByRole("button", {
        name: "Open",
      }) as HTMLButtonElement;
      expect(open.disabled).toBe(false);
      fireEvent.click(open);
      expect(onOpenNote).toHaveBeenCalledWith("Alpha.md");
    } finally {
      hideNoteHoverPreview();
    }
  });

  test("a pending hover is cancelled when the callback is removed before the card shows", () => {
    const onOpenNote = vi.fn();
    const { rerender } = renderEditor(onOpenNote);
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(100);
      });
      rerender(editorElement());
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      // The pending request captured an enabled Open that would now deliver
      // nothing: it must never show.
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
    }
  });

  test("a pending hover is cancelled when the callback is added before the card shows", () => {
    const { rerender } = renderEditor();
    try {
      fireEvent.mouseOver(editorLink());
      act(() => {
        vi.advanceTimersByTime(100);
      });
      rerender(editorElement(vi.fn()));
      act(() => {
        vi.advanceTimersByTime(HOVER_PREVIEW_DELAY_MS);
      });
      // The pending request captured "no callback": its card would show a
      // disabled Open despite the callback existing now — it must never show.
      expect(screen.queryByTestId("hover-preview")).toBeNull();
    } finally {
      hideNoteHoverPreview();
    }
  });
});
