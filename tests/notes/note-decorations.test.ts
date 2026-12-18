// @vitest-environment jsdom
import { createElement } from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { Text } from "@codemirror/state";
import type { DecorationSet } from "@codemirror/view";
import type { WorkspaceLinkSettings } from "../../shared/types";
import {
  NotePreview,
  resolveObsidianNotePath,
} from "../../src/components/notes/NotePreview";
import NoteEditor from "../../src/components/notes/NoteEditor";
import { buildDecorations } from "../../src/components/notes/decorations";

/**
 * Unit tests for the pure live-preview decoration builder. Link resolution
 * follows the documented `resolveObsidianNotePath` contract: tests inject a
 * fixed `WorkspaceLinkSettings` (never fetch) and a fixed note list, and every
 * expected `data-wikilink-path` is computed through the resolver itself.
 */

const settings: WorkspaceLinkSettings = {
  workspaceId: "ws-test",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "obsidian",
  detail: "fixed test fixture",
};
const notes = ["Alpha.md", "Beta.md"];
const currentPath = "Index.md";

const source = [
  "---",
  "title: Test",
  "tags: [a]",
  "---",
  "",
  "# H1",
  "",
  "See [[Alpha]] and [[Alpha|alias]] and [label](Beta.md) and [[Nope]].",
  "",
  "`code` and **bold** marks.",
].join("\n");

const doc = Text.of(source.split("\n"));

type Marked = {
  from: number;
  to: number;
  classes: string[];
  attributes: Record<string, string> | undefined;
};

function listDecorations(set: DecorationSet): Marked[] {
  const out: Marked[] = [];
  for (let iter = set.iter(); iter.value; iter.next()) {
    const spec = iter.value.spec as {
      class?: string;
      attributes?: Record<string, string>;
    };
    out.push({
      from: iter.from,
      to: iter.to,
      classes: (spec.class ?? "").split(/\s+/).filter(Boolean),
      attributes: spec.attributes,
    });
  }
  return out;
}

function findExact(
  marks: Marked[],
  className: string,
  from: number,
  to: number,
): Marked | undefined {
  return marks.find(
    (m) => m.classes.includes(className) && m.from === from && m.to === to,
  );
}

function syntaxOnLine(marks: Marked[], lineNumber: number): Marked[] {
  const line = doc.line(lineNumber);
  return marks.filter(
    (m) =>
      m.classes.includes("note-cm__syntax") &&
      m.to > line.from &&
      m.from < line.to,
  );
}

// Fixture offsets, derived from the source so the ranges stay exact.
const alphaFrom = source.indexOf("[[Alpha]]");
const aliasFrom = source.indexOf("[[Alpha|alias]]");
const mdFrom = source.indexOf("[label](Beta.md)");
const nopeFrom = source.indexOf("[[Nope]]");
const codeFrom = source.indexOf("`code`");
const boldFrom = source.indexOf("**bold**");

const alphaPath = resolveObsidianNotePath(
  "Alpha",
  notes,
  currentPath,
  settings,
);
const betaPath = resolveObsidianNotePath(
  "Beta.md",
  notes,
  currentPath,
  settings,
);

describe("buildDecorations — wikilink resolution", () => {
  test("fixture sanity: the injected settings resolve Alpha and Beta.md", () => {
    expect(alphaPath).toBe("Alpha.md");
    expect(betaPath).toBe("Beta.md");
    expect(resolveObsidianNotePath("Nope", notes, currentPath, settings)).toBe(
      null,
    );
  });

  test("resolved wikilinks get the resolved class with data-wikilink-path matching resolveObsidianNotePath", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, { notes, currentPath }),
    );
    const plain = findExact(
      marks,
      "note-cm__wikilink--resolved",
      alphaFrom,
      alphaFrom + "[[Alpha]]".length,
    );
    expect(plain).toBeTruthy();
    expect(plain?.attributes?.["data-wikilink-path"]).toBe(alphaPath);

    const alias = findExact(
      marks,
      "note-cm__wikilink--resolved",
      aliasFrom,
      aliasFrom + "[[Alpha|alias]]".length,
    );
    expect(alias).toBeTruthy();
    expect(alias?.attributes?.["data-wikilink-path"]).toBe(alphaPath);
  });

  test("markdown note links resolve through the same contract", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, { notes, currentPath }),
    );
    const link = findExact(
      marks,
      "note-cm__wikilink--resolved",
      mdFrom,
      mdFrom + "[label](Beta.md)".length,
    );
    expect(link).toBeTruthy();
    expect(link?.attributes?.["data-wikilink-path"]).toBe(betaPath);
  });

  test("unresolved wikilinks get the unresolved class and no path attribute", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, { notes, currentPath }),
    );
    const dead = findExact(
      marks,
      "note-cm__wikilink--unresolved",
      nopeFrom,
      nopeFrom + "[[Nope]]".length,
    );
    expect(dead).toBeTruthy();
    expect(dead?.attributes?.["data-wikilink-path"]).toBeUndefined();
  });
});

describe("buildDecorations — syntax dimming", () => {
  test("markdown marks get the syntax-dim class off the cursor line", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, {
        notes,
        currentPath,
        cursorPos: doc.line(6).from,
      }),
    );
    // [[ and ]] marks of a wikilink.
    expect(
      findExact(marks, "note-cm__syntax", alphaFrom, alphaFrom + 2),
    ).toBeTruthy();
    expect(
      findExact(
        marks,
        "note-cm__syntax",
        alphaFrom + "[[Alpha]]".length - 2,
        alphaFrom + "[[Alpha]]".length,
      ),
    ).toBeTruthy();
    // Inline code backticks.
    expect(
      findExact(marks, "note-cm__syntax", codeFrom, codeFrom + 1),
    ).toBeTruthy();
    expect(
      findExact(
        marks,
        "note-cm__syntax",
        codeFrom + "`code`".length - 1,
        codeFrom + "`code`".length,
      ),
    ).toBeTruthy();
    // Strong-emphasis marks.
    expect(
      findExact(marks, "note-cm__syntax", boldFrom, boldFrom + 2),
    ).toBeTruthy();
    expect(
      findExact(
        marks,
        "note-cm__syntax",
        boldFrom + "**bold**".length - 2,
        boldFrom + "**bold**".length,
      ),
    ).toBeTruthy();
  });

  test("syntax marks on the cursor line are not dimmed", () => {
    const line10 = doc.line(10);
    const marks = listDecorations(
      buildDecorations(doc, settings, {
        notes,
        currentPath,
        cursorPos: line10.from + 3,
      }),
    );
    expect(syntaxOnLine(marks, 10)).toHaveLength(0);
    // Marks away from the cursor line stay dimmed.
    expect(
      findExact(marks, "note-cm__syntax", alphaFrom, alphaFrom + 2),
    ).toBeTruthy();

    const line8 = doc.line(8);
    const onLinkLine = listDecorations(
      buildDecorations(doc, settings, {
        notes,
        currentPath,
        cursorPos: line8.from + 6,
      }),
    );
    expect(syntaxOnLine(onLinkLine, 8)).toHaveLength(0);
    expect(
      findExact(onLinkLine, "note-cm__syntax", codeFrom, codeFrom + 1),
    ).toBeTruthy();
    expect(line8.from <= alphaFrom && alphaFrom < line8.to).toBe(true);
  });
});

describe("buildDecorations — headings and frontmatter", () => {
  test("headings get the heading class and dimmed hash marks", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, { notes, currentPath }),
    );
    const line6 = doc.line(6);
    const heading = findExact(marks, "note-cm__heading", line6.from, line6.to);
    expect(heading).toBeTruthy();
    expect(heading?.attributes?.["data-heading-level"]).toBe("1");
    expect(
      findExact(marks, "note-cm__syntax", line6.from, line6.from + 1),
    ).toBeTruthy();
  });

  test("frontmatter gets no decorations at all", () => {
    const marks = listDecorations(
      buildDecorations(doc, settings, { notes, currentPath }),
    );
    const frontmatterEnd = doc.line(4).to;
    expect(marks.every((m) => m.from >= frontmatterEnd)).toBe(true);
  });
});

describe("NoteEditor — the ViewPlugin is mounted", () => {
  test("decorations reach the editor DOM through noteExtensions", () => {
    render(
      createElement(NoteEditor, {
        value: "# H1\n\nSee [[Alpha]] here.\n",
        onChange: () => {},
        currentPath,
        noteNames: notes,
        linkSettings: settings,
      }),
    );
    const content = document.querySelector(".cm-content") as HTMLElement;
    expect(content.querySelector(".note-cm__heading")).toBeTruthy();
    expect(
      content.querySelector(
        '.note-cm__wikilink--resolved[data-wikilink-path="Alpha.md"]',
      ),
    ).toBeTruthy();
    expect(content.querySelector(".note-cm__syntax")).toBeTruthy();
    cleanup();
  });

  test("a context-only reconfiguration repaints stale decorations", async () => {
    const value = "See [[Alpha]] here.\n";
    const { rerender } = render(
      createElement(NoteEditor, { value, onChange: () => {} }),
    );
    const content = () => document.querySelector(".cm-content") as HTMLElement;
    // Unknown settings + empty note list: the link stays inert.
    expect(content().querySelector("[data-wikilink-path]")).toBeNull();
    expect(
      content().querySelector(".note-cm__wikilink--unresolved"),
    ).toBeTruthy();
    // The resolution context arrives through props only — the document text
    // never changes, so a stale plugin would keep the link unresolved.
    rerender(
      createElement(NoteEditor, {
        value,
        onChange: () => {},
        currentPath,
        noteNames: ["Alpha.md"],
        linkSettings: settings,
      }),
    );
    await waitFor(() => {
      expect(
        content().querySelector(
          '.note-cm__wikilink--resolved[data-wikilink-path="Alpha.md"]',
        ),
      ).toBeTruthy();
    });
    cleanup();
  });
});

describe("wikilinks inside existing Markdown links stay literal (preview parity)", () => {
  const fixture = "[see [[Alpha]]](https://example.com)";

  test("NotePreview renders one external link with a literal [[Alpha]] label", () => {
    const { container, unmount } = render(
      createElement(NotePreview, {
        content: fixture,
        currentPath,
        onOpenNote: () => {},
        resolveNotePath: (target, ctx) =>
          resolveObsidianNotePath(target, notes, ctx.currentPath, settings),
      }),
    );
    const anchors = container.querySelectorAll("a");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].textContent).toContain("[[Alpha]]");
    expect(container.querySelector("[data-wikilink-path]")).toBeNull();
    unmount();
  });

  test("buildDecorations builds no wikilink decoration for the link label", () => {
    const marks = listDecorations(
      buildDecorations(Text.of([fixture]), settings, { notes, currentPath }),
    );
    expect(
      marks.filter((m) => m.classes.some((c) => c.includes("wikilink"))),
    ).toHaveLength(0);
    // The inner brackets of the label's literal text get no decoration at all.
    const labelStart = fixture.indexOf("[[Alpha]]");
    const labelEnd = labelStart + "[[Alpha]]".length;
    expect(marks.some((m) => m.from < labelEnd && m.to > labelStart)).toBe(
      false,
    );
  });
});

describe("link shapes are excluded only when the preview sees a link", () => {
  function decoratedWikilinks(
    content: string,
  ): { text: string; path: string | null }[] {
    const d = Text.of(content.split("\n"));
    const marks = listDecorations(
      buildDecorations(d, settings, { notes, currentPath }),
    );
    return marks
      .filter((m) => m.classes.some((c) => c.includes("wikilink")))
      .map((m) => ({
        text: d.sliceString(m.from, m.to),
        path: m.attributes?.["data-wikilink-path"] ?? null,
      }));
  }

  function previewWikiPaths(content: string): (string | null)[] {
    const { container, unmount } = render(
      createElement(NotePreview, {
        content,
        currentPath,
        onOpenNote: () => {},
        resolveNotePath: (target, ctx) =>
          resolveObsidianNotePath(target, notes, ctx.currentPath, settings),
      }),
    );
    const paths = Array.from(
      container.querySelectorAll("[data-wikilink-path]"),
    ).map((el) => el.getAttribute("data-wikilink-path"));
    unmount();
    return paths;
  }

  test("adjacent wikilinks [[Alpha]][[Beta]] both decorate", () => {
    const fixture = "[[Alpha]][[Beta]]";
    expect(decoratedWikilinks(fixture)).toEqual([
      { text: "[[Alpha]]", path: "Alpha.md" },
      { text: "[[Beta]]", path: "Beta.md" },
    ]);
    expect(previewWikiPaths(fixture)).toEqual(["Alpha.md", "Beta.md"]);
  });

  test("a wikilink in a label with an UNDEFINED reference decorates", () => {
    const fixture = "[see [[Alpha]]][missing]";
    expect(decoratedWikilinks(fixture)).toEqual([
      { text: "[[Alpha]]", path: "Alpha.md" },
    ]);
    expect(previewWikiPaths(fixture)).toEqual(["Alpha.md"]);
  });

  test("a wikilink in a label with an INVALID inline destination decorates", () => {
    const fixture = "[see [[Alpha]]](not a valid destination)";
    expect(decoratedWikilinks(fixture)).toEqual([
      { text: "[[Alpha]]", path: "Alpha.md" },
    ]);
    expect(previewWikiPaths(fixture)).toEqual(["Alpha.md"]);
  });

  test("an escaped space does not make the destination valid", () => {
    // CommonMark: `\ ` is not a backslash escape (space is not punctuation),
    // so `not\ valid` still contains a space and cannot be a destination.
    const fixture = "[see [[Alpha]]](not\\ valid)";
    expect(decoratedWikilinks(fixture)).toEqual([
      { text: "[[Alpha]]", path: "Alpha.md" },
    ]);
    expect(previewWikiPaths(fixture)).toEqual(["Alpha.md"]);
  });

  test("an EMPTY destination is a real link and the label stays literal", () => {
    for (const fixture of ["[see [[Alpha]]]()", "[see [[Alpha]]]( )"]) {
      expect(decoratedWikilinks(fixture)).toEqual([]);
      expect(previewWikiPaths(fixture)).toEqual([]);
    }
  });

  test("a DEFINED reference keeps its label literal in the decorations", () => {
    // CommonMark: a defined reference is a real link, so its label is source
    // syntax and never a wikilink. (Preview divergence documented in the
    // round-2 report: `NotePreview.tsx` `walkTree` gates on `type === "link"`
    // only, so micromark `linkReference` labels are still wikilink-transformed
    // there — nested-anchor output in a read-only file. The fixtures above
    // pin the reviewed preview parity exactly.)
    const fixture = "[ref]: https://example.com\n\n[see [[Alpha]]][ref]";
    expect(decoratedWikilinks(fixture)).toEqual([]);
  });

  test("image labels are literal like in the preview", () => {
    const fixture = "![see [[Alpha]]](img.png)";
    expect(decoratedWikilinks(fixture)).toEqual([]);
    expect(previewWikiPaths(fixture)).toEqual([]);
  });
});
