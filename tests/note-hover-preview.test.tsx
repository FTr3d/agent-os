// @vitest-environment jsdom
/**
 * Task 12 — hover preview popover on links (Notes Notion-UX plan).
 *
 * Contract under test: hovering a resolved link (rendered preview or editor
 * decoration) starts ONE 350ms timer — at 349ms nothing renders, at 350ms a
 * card (≤420px wide, position clamped to the viewport) renders the target
 * note's content through the existing `NotePreview`, with the note bytes
 * coming from the existing read API (`api.note`). Mouse-leave and Escape
 * unmount the card; a link to the note currently open never previews;
 * unresolved links are inert; one shared popover instance replaces the card
 * instead of stacking.
 */
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../shared/types";
import NotePreview from "../src/components/NotePreview";
import HoverPreview, {
  HOVER_PREVIEW_DELAY_MS,
  hideNoteHoverPreview,
} from "../src/components/notes/HoverPreview";
import {
  noteDecorationContext,
  noteDecorations,
} from "../src/components/notes/decorations";
import { api } from "../src/api";

vi.mock("../src/api", () => ({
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

  test("mouse-leave unmounts the card", () => {
    renderPreview();
    fireEvent.mouseOver(link("Target.md"));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.getByTestId("hover-preview")).toBeTruthy();
    act(() => {
      fireEvent.mouseOut(link("Target.md"), { relatedTarget: document.body });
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

  test("the card is capped at 420px wide and clamped inside the viewport", async () => {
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
    const card = screen.getByTestId("hover-preview") as HTMLElement;
    expect(card.style.maxWidth).toBe("420px");
    const left = Number.parseFloat(card.style.left);
    const top = Number.parseFloat(card.style.top);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThanOrEqual(window.innerWidth - 420 - 8);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThanOrEqual(window.innerHeight - 8);
    await act(async () => {});
    expect(screen.getByText("First line of Target.md.")).toBeTruthy();
  });
});

describe("editor hover hook (decorations.ts)", () => {
  function mountEditor(currentPath: string): {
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
        }),
      ],
      parent,
    });
    return { view, parent };
  }

  test("previews from the decoration spans — 349ms nothing, 350ms the card", async () => {
    const { view, parent } = mountEditor("Index.md");
    try {
      const span = parent.querySelector(".note-cm__wikilink--resolved");
      expect(span).toBeTruthy();
      expect(span?.getAttribute("data-wikilink-path")).toBe("Alpha.md");
      fireEvent.mouseOver(span as HTMLElement);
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
      const span = parent.querySelector(".note-cm__wikilink--resolved");
      expect(span).toBeTruthy();
      fireEvent.mouseOver(span as HTMLElement);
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
});
