// @vitest-environment jsdom
/**
 * Task 13 — embedded notes (`![[...]]`), read-only transclusion with cycle
 * protection.
 *
 * Contract under test: `![[note]]` and `![[note#heading]]` render the target
 * note's content through the existing `NotePreview` recursively at depth + 1
 * (`maxDepth: 2`), wrapped in a card whose source chip (`source · open`)
 * calls `onOpenNote` with the resolved target path; content bytes come from
 * the existing read API (`api.note`). A self-embed, a cycle, a depth
 * overflow, a deferred block-ID (`^id`) embed or an unresolved target
 * renders an inert chip labeled `embed: <target>` — never a guess. The
 * CodeMirror side renders a standalone `![[...]]` line as the embed block
 * widget in live preview with the raw text untouched underneath (substrate
 * rule).
 */
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../../shared/types";
import NotePreview, {
  resolveObsidianNotePath,
} from "../../src/components/notes/NotePreview";
import {
  noteDecorationContext,
  noteDecorations,
} from "../../src/components/notes/decorations";
import { api } from "../../src/client/api";

vi.mock("../../src/client/api", () => ({
  api: { note: vi.fn() },
  isDemo: false,
}));

const noteMock = vi.mocked(api.note);

const settings: WorkspaceLinkSettings = {
  workspaceId: "ws-embeds",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "obsidian",
  detail: "fixed test fixture",
};

const NOTES = [
  "A.md",
  "B.md",
  "C.md",
  "D.md",
  "F.md",
  "H.md",
  "S.md",
  "T.md",
  "No&pe.md",
  "H^blk.md",
];

/**
 * Brief fixture: A embeds B, B embeds A (cycle), C embeds itself and an
 * unknown target. F exercises `![[note#heading]]`, a missing heading and the
 * deferred block-ID shape; D exercises depth overflow from a depth-2 root.
 * S/T exercise heading sections: `# Secret` lives INSIDE a fenced code block
 * (never a section) and `Title` is a setext heading (must resolve).
 */
const FILES: Record<string, string> = {
  "A.md": "A intro\n\n![[B]]\n",
  "B.md": "B intro\n\n![[A]]\n",
  "C.md": "C intro\n\n![[C]]\n\n![[Nope]]\n",
  "D.md": "D intro\n\n![[B]]\n",
  "F.md": "F intro\n\n![[H#Beta]]\n\n![[H#Missing]]\n\n![[H^blk]]\n",
  "H.md":
    "# Alpha\n\nAlpha body\n\n# Beta\n\nBeta body\n\n## Beta sub\n\nBeta sub body\n",
  "S.md": "```\n# Secret\n```\n\nTitle\n=====\n\nSetext body\n",
  "T.md": "T intro\n\n![[S#Secret]]\n\n![[S#Title]]\n",
  "No&pe.md": "ampersand body\n",
  "H^blk.md": "caret body\n",
};

const resolveNotePath = (target: string, context: { currentPath?: string }) =>
  resolveObsidianNotePath(target, NOTES, context.currentPath, settings);

function renderNote(path: string, depth = 0) {
  const onOpenNote = vi.fn();
  const utils = render(
    <NotePreview
      content={FILES[path]}
      currentPath={path}
      onOpenNote={onOpenNote}
      resolveNotePath={resolveNotePath}
      embed={{ depth, maxDepth: 2, onOpenNote }}
    />,
  );
  return { onOpenNote, ...utils };
}

function chipFor(target: string): HTMLElement {
  const el = document.querySelector(
    `[data-testid="embed-chip"][data-embed-target="${target}"]`,
  );
  expect(el, `inert chip for ${target} rendered`).toBeTruthy();
  return el as HTMLElement;
}

function chipTexts(): string[] {
  return Array.from(
    document.querySelectorAll('[data-testid="embed-chip"]'),
  ).map((el) => el.textContent ?? "");
}

beforeEach(() => {
  noteMock.mockReset();
  noteMock.mockImplementation(async (path: string) => ({
    path,
    revision: "rev-embeds",
    content: FILES[path] ?? "",
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("note embeds (![[...]])", () => {
  test("A renders B's content at depth 1 and the A-cycle chip at depth 2", async () => {
    renderNote("A.md");

    const card = await screen.findByTestId("note-embed");
    expect(card.getAttribute("data-embed-target")).toBe("B");
    expect(card.getAttribute("data-embed-path")).toBe("B.md");
    expect(card.getAttribute("data-embed-depth")).toBe("1");
    expect(card.textContent).toContain("B intro");

    // Inside B (depth 1) the `![[A]]` embed is a cycle: the A chip renders at
    // the depth-2 position instead of any content.
    const cycle = chipFor("A");
    expect(card.contains(cycle)).toBe(true);
    expect(cycle.getAttribute("data-embed-depth")).toBe("2");
    expect(cycle.textContent).toBe("embed: A");
    expect(cycle.tagName).toBe("SPAN");
  });

  test("C's self-embed and unresolved target render inert chips, no cards", async () => {
    renderNote("C.md");

    await waitFor(() => {
      expect(chipTexts()).toEqual(["embed: C", "embed: Nope"]);
    });
    expect(document.querySelectorAll('[data-testid="note-embed"]').length).toBe(
      0,
    );
    expect(chipFor("C").getAttribute("data-embed-depth")).toBe("1");
  });

  test("every embed card carries a source chip calling onOpenNote with the target path", async () => {
    const { onOpenNote } = renderNote("A.md");

    const card = await screen.findByTestId("note-embed");
    const source = within(card).getByTestId("embed-source");
    expect(source.textContent).toBe("B.md · open");
    fireEvent.click(source);
    expect(onOpenNote).toHaveBeenCalledWith("B.md");
  });

  test("![[note#heading]] renders only the matching section; missing heading and ^id stay inert", async () => {
    const { onOpenNote } = renderNote("F.md");

    const card = await screen.findByTestId("note-embed");
    expect(card.getAttribute("data-embed-target")).toBe("H#Beta");
    await waitFor(() => {
      expect(card.textContent).toContain("Beta body");
    });
    expect(card.getAttribute("data-embed-path")).toBe("H.md");
    expect(within(card).getByRole("heading", { name: "Beta" })).toBeTruthy();
    expect(card.textContent).toContain("Beta sub body");
    expect(card.textContent).not.toContain("Alpha body");

    const source = within(card).getByTestId("embed-source");
    expect(source.textContent).toBe("H.md · open");
    fireEvent.click(source);
    expect(onOpenNote).toHaveBeenCalledWith("H.md");

    await waitFor(() => {
      expect(chipTexts()).toContain("embed: H#Missing");
    });
    expect(chipTexts()).toContain("embed: H^blk");
    expect(chipFor("H^blk").tagName).toBe("SPAN");
  });

  test("depth overflow renders an inert chip (maxDepth 2)", async () => {
    renderNote("D.md", 2);

    await waitFor(() => {
      expect(chipTexts()).toEqual(["embed: B"]);
    });
    expect(chipFor("B").getAttribute("data-embed-depth")).toBe("3");
    expect(document.querySelectorAll('[data-testid="note-embed"]').length).toBe(
      0,
    );
  });

  test("CM live preview: a ![[...]] line is the embed block widget, raw text untouched", async () => {
    const source = "intro line\n\n![[B]]\n\noutro line\n";
    const onOpenNote = vi.fn();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    let view!: EditorView;

    await act(async () => {
      view = new EditorView({
        state: EditorState.create({
          doc: source,
          extensions: [
            noteDecorations,
            noteDecorationContext.of({
              linkSettings: settings,
              notes: NOTES,
              currentPath: "A.md",
              onOpenNote,
            }),
          ],
        }),
        parent,
      });
    });

    try {
      expect(view.state.doc.toString()).toBe(source);

      const widget = await screen.findByTestId("note-embed");
      expect(view.contentDOM.contains(widget)).toBe(true);
      expect(widget.getAttribute("data-embed-path")).toBe("B.md");
      // The widget renders through the same NotePreview at maxDepth.
      expect(widget.getAttribute("data-embed-depth")).toBe("2");
      await waitFor(() => {
        expect(widget.textContent).toContain("B intro");
      });

      const source2 = within(widget).getByTestId("embed-source");
      fireEvent.click(source2);
      expect(onOpenNote).toHaveBeenCalledWith("B.md");

      // Substrate rule: the raw text is untouched underneath.
      expect(view.state.doc.toString()).toBe(source);

      // On the cursor's line the raw source stays visible and editable.
      await act(async () => {
        const line = view.state.doc.line(3);
        view.dispatch({ selection: { anchor: line.from + 2 } });
      });
      await waitFor(() => {
        expect(
          view.contentDOM.querySelector('[data-testid="note-embed"]'),
        ).toBeNull();
      });
      expect(view.contentDOM.textContent).toContain("![[B]]");
      expect(view.state.doc.toString()).toBe(source);
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  test("production callers (no embed prop) get embeds with root defaults", async () => {
    // The exact shape XWorkspace's preview renders: content, currentPath,
    // onOpenNote, resolveNotePath — no embed prop.
    const onOpenNote = vi.fn();
    render(
      <NotePreview
        content={"A intro\n\n![[B]]\n"}
        currentPath="A.md"
        onOpenNote={onOpenNote}
        resolveNotePath={resolveNotePath}
      />,
    );
    const card = await screen.findByTestId("note-embed");
    expect(card.getAttribute("data-embed-path")).toBe("B.md");
    expect(card.getAttribute("data-embed-depth")).toBe("1");
    await waitFor(() => {
      expect(card.textContent).toContain("B intro");
    });
    fireEvent.click(within(card).getByTestId("embed-source"));
    expect(onOpenNote).toHaveBeenCalledWith("B.md");
  });

  test("heading sections derive from the remark tree: fenced code is not a heading, setext resolves", async () => {
    renderNote("T.md");

    // `# Secret` lives inside a fenced code block: never a section — chip.
    await waitFor(() => {
      expect(chipTexts()).toContain("embed: S#Secret");
    });
    // The setext `Title\n=====` heading resolves to its section.
    const card = await screen.findByTestId("note-embed");
    expect(card.getAttribute("data-embed-target")).toBe("S#Title");
    await waitFor(() => {
      expect(card.textContent).toContain("Setext body");
    });
    expect(card.textContent).not.toContain("Secret");
    expect(within(card).getByTestId("embed-source").textContent).toBe(
      "S.md · open",
    );
  });

  test("inert chips display the inner text exactly as typed", async () => {
    render(
      <NotePreview
        content={"![[  Nope  ]]"}
        currentPath="A.md"
        onOpenNote={() => {}}
        resolveNotePath={resolveNotePath}
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    const chip = await screen.findByTestId("embed-chip");
    expect(chip.textContent).toBe(`embed: ${"  Nope  "}`);
    expect(chip.getAttribute("data-embed-target")).toBe("  Nope  ");
  });

  test("chips display escaped and character-reference targets exactly as typed", async () => {
    render(
      <NotePreview
        content={"![[No\\!pe]]\n\n![[No&amp;p]]"}
        currentPath="A.md"
        onOpenNote={() => {}}
        resolveNotePath={resolveNotePath}
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    const chips = await screen.findAllByTestId("embed-chip");
    expect(chips).toHaveLength(2);
    // Backslash escape: the source spelling keeps its backslash.
    expect(chips[0].textContent).toBe("embed: No\\!pe");
    expect(chips[0].getAttribute("data-embed-target")).toBe("No\\!pe");
    // Character reference: the source spelling keeps its entity.
    expect(chips[1].textContent).toBe("embed: No&amp;p");
    expect(chips[1].getAttribute("data-embed-target")).toBe("No&amp;p");
  });

  test("only the resolver input is normalized (entity target resolves to its decoded name)", async () => {
    render(
      <NotePreview
        content={"![[No&amp;pe]]"}
        currentPath="A.md"
        onOpenNote={() => {}}
        resolveNotePath={resolveNotePath}
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    const card = await screen.findByTestId("note-embed");
    // Display spelling is raw; resolution used the decoded `No&pe`.
    expect(card.getAttribute("data-embed-target")).toBe("No&amp;pe");
    expect(card.getAttribute("data-embed-path")).toBe("No&pe.md");
    await waitFor(() => {
      expect(card.textContent).toContain("ampersand body");
    });
  });

  test("encoded alias/block-ID shapes stay deferred (checks run on decoded text)", async () => {
    // Both targets RESOLVE (B.md, H^blk.md exist) — only the deferred-shape
    // check keeps them inert, and it must see `&#124;` → `|` and `&#94;` → `^`.
    render(
      <NotePreview
        content={"![[B&#124;alias]]\n\n![[H&#94;blk]]"}
        currentPath="A.md"
        onOpenNote={() => {}}
        resolveNotePath={resolveNotePath}
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    const chips = await screen.findAllByTestId("embed-chip");
    expect(chips).toHaveLength(2);
    expect(
      document.querySelectorAll('[data-testid="note-embed"]'),
    ).toHaveLength(0);
    // Display stays the raw source spelling.
    expect(chips[0].textContent).toBe("embed: B&#124;alias");
    expect(chips[1].textContent).toBe("embed: H&#94;blk");
  });

  test("CM widget defers encoded shapes and keeps raw display, exactly like the preview", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    let view!: EditorView;
    await act(async () => {
      view = new EditorView({
        state: EditorState.create({
          // The embed sits on line 2: the widget stands down on the cursor's
          // line (line 1), so the single-line-doc trap does not apply.
          doc: "intro\n![[H&#94;blk]]\n",
          extensions: [
            noteDecorations,
            noteDecorationContext.of({
              linkSettings: settings,
              notes: NOTES,
              currentPath: "A.md",
              onOpenNote: vi.fn(),
            }),
          ],
        }),
        parent,
      });
    });
    try {
      const chip = await screen.findByTestId("embed-chip");
      expect(view.contentDOM.contains(chip)).toBe(true);
      expect(chip.textContent).toBe("embed: H&#94;blk");
      expect(
        view.contentDOM.querySelector('[data-testid="note-embed"]'),
      ).toBeNull();
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  test("mixed spellings display exactly: recognized references raw, unrecognized verbatim", async () => {
    const { container } = render(
      <NotePreview
        content={"![[No&amp;pe]] &bogus;\n\n![[No&Afr;pe]]"}
        currentPath="A.md"
        onOpenNote={() => {}}
        resolveNotePath={() => null}
        embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
      />,
    );
    const chips = await screen.findAllByTestId("embed-chip");
    // A trailing unrecognized reference in the same text node must not leak
    // into the embed's spelling, nor push it to the decoded fallback. (Root
    // block siblings render with `\n` separators; strip those — they are
    // renderer-internal, not content.)
    expect(chips[0].textContent).toBe("embed: No&amp;pe");
    expect(container.textContent?.replace(/\n/g, "")).toContain(
      "No&amp;pe &bogus;",
    );
    // Named references are not all single-BMP: `&Afr;` is astral.
    expect(chips[1].textContent).toBe("embed: No&Afr;pe");
  });

  test("embed cards lift out of paragraphs: valid nesting, no React warnings", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      const { container } = render(
        <NotePreview
          content={"see ![[B]] here"}
          currentPath="A.md"
          onOpenNote={() => {}}
          resolveNotePath={resolveNotePath}
          embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
        />,
      );
      await screen.findByTestId("note-embed");
      // The card is a sibling of the split paragraphs, never inside one.
      expect(container.querySelector("p .note-preview__embed")).toBeNull();
      expect(container.textContent).toContain("see");
      expect(container.textContent).toContain("here");
      const warnings = consoleError.mock.calls.flat().map(String);
      expect(
        warnings.filter((w) =>
          /cannot be a descendant|In HTML|validateDOMNesting/i.test(w),
        ),
      ).toEqual([]);
    } finally {
      consoleError.mockRestore();
    }
  });

  test("CM embed block widget renders for an embed line inside a paragraph", async () => {
    const source = "intro\n![[B]]\noutro\n";
    const onOpenNote = vi.fn();
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    let view!: EditorView;
    await act(async () => {
      view = new EditorView({
        state: EditorState.create({
          doc: source,
          extensions: [
            noteDecorations,
            noteDecorationContext.of({
              linkSettings: settings,
              notes: NOTES,
              currentPath: "A.md",
              onOpenNote,
            }),
          ],
        }),
        parent,
      });
    });
    try {
      const widget = await screen.findByTestId("note-embed");
      expect(view.contentDOM.contains(widget)).toBe(true);
      await waitFor(() => {
        expect(widget.textContent).toContain("B intro");
      });
      // Substrate rule: the raw text is untouched underneath.
      expect(view.state.doc.toString()).toBe(source);
    } finally {
      view.destroy();
      parent.remove();
    }
  });
});
