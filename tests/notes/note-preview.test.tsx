// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NotePreview, {
  NotePreview as NamedNotePreview,
  resolveObsidianNote,
  resolveObsidianNotePath,
} from "../../src/components/notes/NotePreview";
import { linkFor } from "../../domain/workspace/links";

afterEach(cleanup);

describe("NotePreview rich Markdown", () => {
  test("keeps the legacy named/default export and content-only signature", () => {
    expect(NotePreview).toBe(NamedNotePreview);
    render(<NotePreview content={"# Title\n\nPlain text"} />);
    expect(screen.getByTestId("note-preview")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "Title" }),
    ).toBeTruthy();
    expect(screen.getByText("Plain text")).toBeTruthy();
  });

  test("renders headings, lists, task lists, blockquotes, tables and fenced code", () => {
    const markdown = [
      "## Plan",
      "",
      "- one",
      "- two",
      "",
      "1. first",
      "2. second",
      "",
      "- [x] shipped",
      "- [ ] pending",
      "",
      "> quoted decision",
      "",
      "| Name | State |",
      "| --- | --- |",
      "| Notes | ready |",
      "",
      "```ts",
      "const value = 1 < 2;",
      "```",
    ].join("\n");
    const { container } = render(<NotePreview content={markdown} />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Plan" }),
    ).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(6);
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes).toHaveLength(2);
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);
    expect(screen.getByText("quoted decision")).toBeTruthy();
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText("Notes")).toBeTruthy();
    const code = container.querySelector("pre code");
    expect(code?.textContent).toContain("const value = 1 < 2;");
  });

  test("keeps raw HTML inert and never creates active elements", () => {
    const markdown =
      '<script>window.__pwned = true</script>\n\n<img src="x" onerror="window.__pwned = true">\n\n<svg><script>alert(1)</script></svg>';
    const { container } = render(<NotePreview content={markdown} />);

    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("img[onerror]")).toBeNull();
    expect(
      (window as unknown as { __pwned?: boolean }).__pwned,
    ).toBeUndefined();
  });

  test("neutralises javascript: and data: URLs while keeping ordinary links safe", () => {
    const markdown = [
      "[bad](javascript:alert(1))",
      "",
      "[data](data:text/html;base64,PHNjcmlwdD4=)",
      "",
      "[proto](//evil.example/x)",
      "",
      "![bad](data:text/html;base64,PHNjcmlwdD4=)",
      "",
      "[site](https://example.com/docs)",
      "",
      "![shot](https://example.com/shot.png)",
    ].join("\n");
    const { container } = render(<NotePreview content={markdown} />);

    const bad = screen.getByText("bad") as HTMLAnchorElement;
    expect(bad.getAttribute("href") ?? "").not.toMatch(/^javascript:/i);
    expect(screen.queryByText("bad")?.closest("a")).toBeNull();
    expect(screen.queryByText("data")?.closest("a")).toBeNull();
    expect(screen.queryByText("proto")?.closest("a")).toBeNull();

    expect(container.querySelector('img[src^="data:"]')).toBeNull();

    const site = screen.getByRole("link", {
      name: "site",
    }) as HTMLAnchorElement;
    expect(site.getAttribute("href")).toBe("https://example.com/docs");
    expect(site.getAttribute("rel")).toContain("noopener");
    expect(site.getAttribute("rel")).toContain("noreferrer");

    const shot = container.querySelector(
      'img[src="https://example.com/shot.png"]',
    );
    expect(shot).toBeTruthy();
    expect(shot?.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
  test("keeps content-only rendering backward compatible for note-looking links", () => {
    const { container } = render(<NotePreview content={"[next](./b.md)"} />);
    expect(container.querySelector("a")).toBeNull();
    expect(
      container.querySelector('[data-unresolved="true"]')?.textContent,
    ).toBe("next");
  });

  test("wraps long unbroken text inside the preview", () => {
    const long = "a".repeat(600);
    const { container } = render(<NotePreview content={long} />);
    expect(container.querySelector(".note-preview--rich")?.textContent).toBe(
      long,
    );
  });
});

describe("NotePreview Obsidian-compatible links", () => {
  test("resolves labelled and heading wikilinks through the resolver", async () => {
    const onOpenNote = vi.fn();
    const resolveNotePath = vi.fn((target: string) =>
      target === "Roadmap" ? "planning/Roadmap.md" : null,
    );
    render(
      <NotePreview
        content={"See [[Roadmap|the plan]] and [[Roadmap#Q1 goals]]."}
        currentPath={"daily/2026-12-07.md"}
        onOpenNote={onOpenNote}
        resolveNotePath={resolveNotePath}
      />,
    );

    const labels = screen.getAllByText(/the plan|Roadmap/);
    expect(labels.length).toBe(2);
    expect(
      screen.getByText("the plan").closest("a")?.getAttribute("href"),
    ).toMatch(/^\?surface=Notes&path=planning%2FRoadmap.md/);
    await userEvent.click(screen.getByText("the plan"));
    expect(onOpenNote).toHaveBeenCalledWith("planning/Roadmap.md");
    await userEvent.click(screen.getByText("Roadmap"));
    expect(onOpenNote).toHaveBeenCalledTimes(2);
    expect(resolveNotePath).toHaveBeenCalledWith(
      "Roadmap",
      expect.objectContaining({ currentPath: "daily/2026-12-07.md" }),
    );
  });

  test("shows unresolved wikilinks explicitly instead of inventing paths", () => {
    const onOpenNote = vi.fn();
    const { container } = render(
      <NotePreview
        content={"[[Missing note|not there]]"}
        currentPath={"a.md"}
        onOpenNote={onOpenNote}
        resolveNotePath={() => null}
      />,
    );

    const unresolved = container.querySelector('[data-unresolved="true"]');
    expect(unresolved).toBeTruthy();
    expect(unresolved?.textContent).toBe("not there");
    expect(screen.queryByRole("link", { name: "not there" })).toBeNull();
    expect(onOpenNote).not.toHaveBeenCalled();
  });

  test("never interprets wikilinks inside code fences, inline code or escapes", () => {
    const markdown = [
      "`[[Inline]]`",
      "",
      "```md",
      "[[Fenced]]",
      "```",
      "",
      "\\[[Escaped]]",
      "",
      "[[Real]]",
    ].join("\n");
    const { container } = render(
      <NotePreview
        content={markdown}
        currentPath={"a.md"}
        onOpenNote={() => {}}
        resolveNotePath={() => "Real.md"}
      />,
    );

    expect(container.querySelector("code")?.textContent).toContain(
      "[[Inline]]",
    );
    expect(container.querySelector("pre")?.textContent).toContain("[[Fenced]]");
    expect(screen.getByText("[[Escaped]]")).toBeTruthy();
    expect(
      container.querySelectorAll('[data-wikilink-path="Real.md"]').length,
    ).toBe(1);
  });

  test("opens relative Markdown note links against currentPath", async () => {
    const onOpenNote = vi.fn();
    render(
      <NotePreview
        content={"[next](./b.md) and [up](../shared/c.md)"}
        currentPath={"notes/deep/a.md"}
        onOpenNote={onOpenNote}
      />,
    );

    await userEvent.click(screen.getByText("next"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/deep/b.md");
    await userEvent.click(screen.getByText("up"));
    expect(onOpenNote).toHaveBeenCalledWith("notes/shared/c.md");
  });

  test("does not guess local attachment URLs without an authenticated resolver", () => {
    const { container } = render(
      <NotePreview
        content={"![diagram](./private/diagram.png)"}
        currentPath={"notes/a.md"}
      />,
    );

    expect(container.querySelector('img[src*="diagram"]')).toBeNull();
    expect(screen.getByText(/diagram/i)).toBeTruthy();
  });

  test("uses the asset resolver for local attachments and rejects unsafe results", async () => {
    const resolveAssetUrl = vi.fn((src: string) =>
      src.includes("ok")
        ? "https://files.example.test/asset/1"
        : "javascript:alert(1)",
    );
    const { container } = render(
      <NotePreview
        content={"![ok](./ok.png)\n\n![bad](./bad.png)"}
        currentPath={"notes/a.md"}
        resolveAssetUrl={resolveAssetUrl}
      />,
    );

    expect(
      container.querySelector('img[src="https://files.example.test/asset/1"]'),
    ).toBeTruthy();
    expect(container.querySelector('img[src^="javascript:"]')).toBeNull();
    expect(container.querySelectorAll("img").length).toBe(1);
  });

  test("makes same-note heading links scroll locally without reopening the note", async () => {
    const onOpenNote = vi.fn();
    const { container } = render(
      <NotePreview
        content={"## Q1 goals\n\nSee [[#Q1 goals]] and [jump](#q1-goals)."}
        currentPath={"notes/a.md"}
        onOpenNote={onOpenNote}
        resolveNotePath={() => null}
      />,
    );

    expect(container.querySelector("#q1-goals")).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Q1 goals" }));
    await userEvent.click(screen.getByRole("link", { name: "jump" }));
    expect(onOpenNote).not.toHaveBeenCalled();
  });
});

describe("Obsidian link producer and reader agreement", () => {
  const notes = [
    "Projects/Alpha/Plan.md",
    "Archive/Beta/Plan.md",
    "Daily/Today.md",
    "Daily/2026/Yearly/Today.md",
    "Projects/Alpha/Deep/Deliverable.md",
  ];

  function targetOf(link: string): string {
    const wiki = /^\[\[([^\]|#]+)/.exec(link);
    if (wiki) return wiki[1];
    const markdown = /\]\((?:<([^>]+)>|([^)\s]+))\)\s*$/.exec(link);
    if (!markdown) throw new Error(`Unparsed link: ${link}`);
    return decodeURIComponent(
      (markdown[1] ?? markdown[2]).replace(/^<|>$/g, ""),
    );
  }

  const settings: {
    useMarkdownLinks: boolean;
    newLinkFormat: "shortest" | "relative" | "absolute";
  }[] = [
    { useMarkdownLinks: false, newLinkFormat: "shortest" },
    { useMarkdownLinks: false, newLinkFormat: "relative" },
    { useMarkdownLinks: false, newLinkFormat: "absolute" },
    { useMarkdownLinks: true, newLinkFormat: "shortest" },
    { useMarkdownLinks: true, newLinkFormat: "relative" },
    { useMarkdownLinks: true, newLinkFormat: "absolute" },
  ];

  test.each(settings)(
    "round-trips linkFor output (%o)",
    (setting: (typeof settings)[number]) => {
      for (const from of ["Daily/Today.md", "Daily/2026/Yearly/Today.md"]) {
        for (const target of [
          "Projects/Alpha/Plan.md",
          "Projects/Alpha/Deep/Deliverable.md",
        ]) {
          const link = linkFor(target, { notes, settings: setting, from });
          expect(resolveObsidianNotePath(targetOf(link), notes, from)).toBe(
            target,
          );
        }
      }
    },
  );

  test("supports vault-root paths and rejects ambiguity or absence explicitly", () => {
    expect(
      resolveObsidianNotePath("/Projects/Alpha/Plan", notes, "Daily/Today.md"),
    ).toBe("Projects/Alpha/Plan.md");
    expect(
      resolveObsidianNotePath("Plan", ["Alpha/Plan.md", "Beta/Plan.md"]),
    ).toBeNull();
    expect(
      resolveObsidianNotePath("Missing", notes, "Daily/Today.md"),
    ).toBeNull();
    expect(
      resolveObsidianNotePath("../Escape.md", notes, "Daily/Today.md"),
    ).toBeNull();
  });

  test("refuses a root/relative collision instead of opening the wrong note", () => {
    const colliding = [
      "Projects/Plan.md",
      "Daily/Projects/Plan.md",
      "Daily/Today.md",
    ];
    const link = linkFor("Projects/Plan.md", {
      notes: colliding,
      settings: { useMarkdownLinks: false, newLinkFormat: "absolute" },
      from: "Daily/Today.md",
    });
    expect(link).toBe("[[Projects/Plan]]");
    expect(
      resolveObsidianNotePath("Projects/Plan", colliding, "Daily/Today.md"),
    ).toBeNull();
    // An explicit root form selects the vault-root interpretation.
    expect(
      resolveObsidianNotePath("/Projects/Plan", colliding, "Daily/Today.md"),
    ).toBe("Projects/Plan.md");
    // An explicit relative form selects the source-relative interpretation.
    expect(
      resolveObsidianNotePath("./Projects/Plan", colliding, "Daily/Today.md"),
    ).toBe("Daily/Projects/Plan.md");
    // Markdown absolute-format output has the same collision.
    const markdown = linkFor("Projects/Plan.md", {
      notes: colliding,
      settings: { useMarkdownLinks: true, newLinkFormat: "absolute" },
      from: "Daily/Today.md",
    });
    expect(targetOf(markdown)).toBe("Projects/Plan.md");
    expect(
      resolveObsidianNotePath(targetOf(markdown), colliding, "Daily/Today.md"),
    ).toBeNull();
  });

  test("rejects case-colliding existing notes instead of picking the first", () => {
    expect(resolveObsidianNotePath("plan", ["Plan.md", "plan.md"])).toBe(
      "plan.md",
    );
    expect(resolveObsidianNotePath("Plan", ["Plan.md", "plan.md"])).toBe(
      "Plan.md",
    );
    expect(resolveObsidianNotePath("PLAN", ["Plan.md", "plan.md"])).toBeNull();
    expect(
      resolveObsidianNotePath("alpha/plan", [
        "Projects/Alpha/Plan.md",
        "Other/alpha/plan.md",
      ]),
    ).toBe("Other/alpha/plan.md");
    expect(
      resolveObsidianNotePath("ALPHA/PLAN", [
        "Projects/Alpha/Plan.md",
        "Other/alpha/plan.md",
      ]),
    ).toBeNull();
  });

  test.each(settings)(
    "round-trips linkFor output through a reader configured with the same format (%o)",
    (setting: (typeof settings)[number]) => {
      for (const from of ["Daily/Today.md", "Daily/2026/Yearly/Today.md"]) {
        for (const target of [
          "Projects/Alpha/Plan.md",
          "Projects/Alpha/Deep/Deliverable.md",
        ]) {
          const link = linkFor(target, { notes, settings: setting, from });
          expect(
            resolveObsidianNotePath(targetOf(link), notes, from, setting),
          ).toBe(target);
        }
      }
    },
  );

  test("treats case-folded ambiguity in either root/relative meaning as unsafe", () => {
    // The root spelling is unique, but the source-relative spelling is not.
    expect(
      resolveObsidianNotePath(
        "plan",
        ["plan.md", "Daily/PLAN.md", "Daily/Plan.md", "Daily/Today.md"],
        "Daily/Today.md",
      ),
    ).toBeNull();
    // The relative spelling is unique, but the root spelling is not.
    expect(
      resolveObsidianNotePath(
        "plan",
        ["Daily/plan.md", "PLAN.md", "Plan.md", "Daily/Today.md"],
        "Daily/Today.md",
      ),
    ).toBeNull();
  });
});

describe("configured Obsidian link format authority", () => {
  const colliding = [
    "Projects/Plan.md",
    "Daily/Projects/Plan.md",
    "Daily/Today.md",
  ];

  test("a relative setting resolves source-relative output that is otherwise ambiguous", () => {
    // The producer emits a bare same-folder path for this target; the same
    // spelling also names an existing vault-root note.
    const notes = ["Daily/Sub/Plan.md", "Sub/Plan.md", "Daily/Today.md"];
    const link = linkFor("Daily/Sub/Plan.md", {
      notes,
      settings: { useMarkdownLinks: true, newLinkFormat: "relative" },
      from: "Daily/Today.md",
    });
    expect(link).toBe("[Plan](Sub/Plan.md)");
    // Without authoritative settings the two interpretations stay ambiguous.
    expect(
      resolveObsidianNotePath("Sub/Plan", notes, "Daily/Today.md"),
    ).toBeNull();
    expect(
      resolveObsidianNotePath("Sub/Plan", notes, "Daily/Today.md", "relative"),
    ).toBe("Daily/Sub/Plan.md");
    expect(
      resolveObsidianNotePath("Sub/Plan", notes, "Daily/Today.md", {
        newLinkFormat: "relative",
      }),
    ).toBe("Daily/Sub/Plan.md");
  });

  test("an absolute setting selects the vault-root note in a root/relative collision", () => {
    const link = linkFor("Projects/Plan.md", {
      notes: colliding,
      settings: { useMarkdownLinks: false, newLinkFormat: "absolute" },
      from: "Daily/Today.md",
    });
    expect(link).toBe("[[Projects/Plan]]");
    expect(
      resolveObsidianNotePath("Projects/Plan", colliding, "Daily/Today.md"),
    ).toBeNull();
    expect(
      resolveObsidianNotePath("Projects/Plan", colliding, "Daily/Today.md", {
        newLinkFormat: "absolute",
      }),
    ).toBe("Projects/Plan.md");
    expect(
      resolveObsidianNotePath("Projects/Plan", colliding, "Daily/Today.md", {
        newLinkFormat: "relative",
      }),
    ).toBe("Daily/Projects/Plan.md");
  });

  test("a configured format never guesses the other interpretation or a missing note", () => {
    // Shortest keeps the conservative collision refusal.
    expect(
      resolveObsidianNotePath("Projects/Plan", colliding, "Daily/Today.md", {
        newLinkFormat: "shortest",
      }),
    ).toBeNull();
    // Absolute with no vault-root note does not fall back to a relative match.
    expect(
      resolveObsidianNotePath(
        "Projects/Plan",
        ["Daily/Projects/Plan.md", "Daily/Today.md"],
        "Daily/Today.md",
        { newLinkFormat: "absolute" },
      ),
    ).toBeNull();
    // Relative with no source-relative note does not fall back to the root one.
    expect(
      resolveObsidianNotePath(
        "Sub/Plan",
        ["Sub/Plan.md", "Daily/Today.md"],
        "Daily/Today.md",
        {
          newLinkFormat: "relative",
        },
      ),
    ).toBeNull();
    // An explicit form still overrides the configured format safely.
    expect(
      resolveObsidianNotePath("./Projects/Plan", colliding, "Daily/Today.md", {
        newLinkFormat: "absolute",
      }),
    ).toBe("Daily/Projects/Plan.md");
    expect(
      resolveObsidianNotePath("/Projects/Plan", colliding, "Daily/Today.md", {
        newLinkFormat: "relative",
      }),
    ).toBe("Projects/Plan.md");
  });
});

describe("Unknown and shortest-format safety", () => {
  test("an unknown format never guesses an unqualified target", () => {
    const notes = ["Plan.md", "Daily/Today.md"];
    // Only a vault-root note exists; without an authoritative format that is
    // not proof the link meant it.
    expect(resolveObsidianNote("Plan", notes, "Daily/Today.md", null)).toEqual({
      path: null,
      reason: "missing",
    });
    expect(
      resolveObsidianNotePath("Plan", notes, "Daily/Today.md", null),
    ).toBeNull();
    // Explicit forms stay safe because they select one interpretation.
    expect(
      resolveObsidianNotePath("./Today", notes, "Daily/Today.md", null),
    ).toBe("Daily/Today.md");
    expect(
      resolveObsidianNotePath("/Plan", notes, "Daily/Today.md", null),
    ).toBe("Plan.md");
    // The same target stays inert under an authoritative relative format and
    // resolves only under an authoritative absolute one.
    expect(
      resolveObsidianNotePath("Plan", notes, "Daily/Today.md", {
        newLinkFormat: "relative",
      }),
    ).toBeNull();
    expect(
      resolveObsidianNotePath("Plan", notes, "Daily/Today.md", {
        newLinkFormat: "absolute",
      }),
    ).toBe("Plan.md");
  });

  test("a bare target with duplicate basenames stays unresolved under shortest", () => {
    const duplicates = ["Plan.md", "Other/Plan.md", "Daily/Today.md"];
    expect(
      resolveObsidianNotePath("Plan", duplicates, "Daily/Today.md", {
        newLinkFormat: "shortest",
      }),
    ).toBeNull();
    // The legacy no-format reader follows the same duplicate-basename rule.
    expect(
      resolveObsidianNotePath("Plan", duplicates, "Daily/Today.md"),
    ).toBeNull();
    // A uniquely qualified suffix still resolves.
    expect(
      resolveObsidianNotePath("Other/Plan", duplicates, "Daily/Today.md", {
        newLinkFormat: "shortest",
      }),
    ).toBe("Other/Plan.md");
    expect(
      resolveObsidianNotePath("Other/Plan", duplicates, "Daily/Today.md"),
    ).toBe("Other/Plan.md");
  });
});
