// @vitest-environment jsdom
/**
 * Alias-aware links (spec §5.2, plan task 6): Obsidian ships
 * `markdown:add-alias` as a first-class command, so `[[Box 2018]]` must open
 * the note whose frontmatter declares `aliases: [Box 2018]`. An alias claimed
 * by two notes is ambiguous — never a guess — and casing does not matter.
 *
 * The reader is pinned end-to-end through `XWorkspace` (the same harness as
 * `tests/notes/note-wikilink.test.tsx`) because the resolver alone is not the
 * contract: the surface has to feed it the workspace's aliases.
 */
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  noteContents: {} as Record<string, string>,
  aliases: [] as { path: string; aliases: string[] }[],
}));

vi.mock("../../src/client/api", () => {
  const encoder = new TextEncoder();
  const readNote = async (path: string) => ({
    path,
    content: h.noteContents[path] ?? "",
    revision: `rev-${path}`,
  });
  const api = {
    entries: async () =>
      Object.keys(h.noteContents).map((path) => ({
        path,
        kind: "file" as const,
      })),
    trashList: async () => [],
    workspace: async () => ({
      id: "x-canonical",
      name: "Studio",
      root: "/workspace",
      excludes: [],
      dailyPattern: "Daily/YYYY-MM-DD.md",
    }),
    linkSettings: async () => ({
      workspaceId: "x-canonical",
      useMarkdownLinks: false,
      newLinkFormat: "shortest" as const,
      source: "obsidian" as const,
      detail: "Read from the workspace .obsidian/app.json settings.",
    }),
    filesPage: async () => ({ files: [], nextCursor: null, warnings: [] }),
    note: readNote,
    noteMetadata: async (path: string) => ({
      path,
      size: encoder.encode(h.noteContents[path] ?? "").length,
      revision: `rev-${path}`,
      revisionDeferred: false,
      mediaType: "text/markdown" as const,
    }),
    noteBounded: async (path: string) => readNote(path),
    noteAliases: async () => h.aliases,
    getBacklinks: async () => ({ linked: [], unlinked: [] }),
  };
  return { api, isDemo: false };
});

import { XWorkspace } from "../../src/components/workspace/XWorkspace";
import {
  aliasIndex,
  readAliases,
  resolveObsidianNote as sharedResolve,
  resolveObsidianNotePath as sharedResolvePath,
} from "../../shared/notes/links";
import {
  resolveObsidianNote as readerResolve,
  resolveObsidianNotePath as readerResolvePath,
} from "../../src/components/notes/NotePreview";
import { deriveCreatePath } from "../../src/components/notes/wikilinkComplete";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  for (const key of Object.keys(h.noteContents)) delete h.noteContents[key];
  h.aliases = [];
});

const BOX = ["---", "aliases: [Box 2018]", "---", "# Box", ""].join("\n");

async function openPreview(name: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Note actions" }));
  return screen.findByRole("menuitem", { name });
}

test("[[Box 2018]] opens the note that declares it as an alias", async () => {
  h.noteContents["Inbox.md"] = "See [[Box 2018]].";
  // The filename deliberately does not contain the alias: only frontmatter
  // aliases can resolve this link (a basename suffix never could).
  h.noteContents["Sources/box-study.md"] = BOX;
  h.aliases = [{ path: "Sources/box-study.md", aliases: ["Box 2018"] }];
  render(<XWorkspace requestedPath="Inbox.md" />);
  await screen.findByRole("heading", { level: 2, name: "Inbox.md" });
  fireEvent.click(await openPreview("Preview"));
  await waitFor(() => {
    expect(
      document.querySelector('[data-wikilink-path="Sources/box-study.md"]'),
    ).not.toBeNull();
  });
});

test("an alias claimed by two notes stays unresolved — the reader never guesses", async () => {
  h.noteContents["Inbox.md"] = "See [[Box 2018]].";
  h.noteContents["Sources/box-study.md"] = BOX;
  h.noteContents["Archive/box-copy.md"] = BOX;
  h.aliases = [
    { path: "Sources/box-study.md", aliases: ["Box 2018"] },
    { path: "Archive/box-copy.md", aliases: ["Box 2018"] },
  ];
  render(<XWorkspace requestedPath="Inbox.md" />);
  await screen.findByRole("heading", { level: 2, name: "Inbox.md" });
  fireEvent.click(await openPreview("Preview"));
  const unresolved = await screen.findByTitle(/— Create note\?$/);
  expect(unresolved.getAttribute("data-wikilink-path")).toBeNull();
});

/* ------------------------------------------------------------------ *
 * The pure contract behind both surfaces.
 * ------------------------------------------------------------------ */

const SETTINGS = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest" as const,
};
const NAMESPACE = ["Inbox.md", "Sources/box-study.md", "Archive/box-copy.md"];
const UNIQUE = aliasIndex([
  { path: "Sources/box-study.md", aliases: ["Box 2018"] },
]);
const AMBIGUOUS = aliasIndex([
  { path: "Sources/box-study.md", aliases: ["Box 2018"] },
  { path: "Archive/box-copy.md", aliases: ["Box 2018"] },
]);

test("an alias resolves the note that declares it; casing does not matter", () => {
  expect(
    sharedResolvePath("Box 2018", NAMESPACE, "Inbox.md", SETTINGS, UNIQUE),
  ).toBe("Sources/box-study.md");
  expect(
    sharedResolvePath("box 2018", NAMESPACE, "Inbox.md", SETTINGS, UNIQUE),
  ).toBe("Sources/box-study.md");
  expect(
    sharedResolvePath("BOX 2018", NAMESPACE, "Inbox.md", SETTINGS, UNIQUE),
  ).toBe("Sources/box-study.md");
});

test("an alias claimed by two notes is ambiguous, never a guess", () => {
  expect(
    sharedResolve("Box 2018", NAMESPACE, "Inbox.md", SETTINGS, AMBIGUOUS),
  ).toEqual({ path: null, reason: "ambiguous" });
  // Without an alias index the same target stays missing, not ambiguous.
  expect(sharedResolve("Box 2018", NAMESPACE, "Inbox.md", SETTINGS)).toEqual({
    path: null,
    reason: "missing",
  });
});

test("a real file name wins over an alias", () => {
  const notes = ["Box 2018.md", "Sources/box-study.md"];
  expect(
    sharedResolvePath("Box 2018", notes, "Inbox.md", SETTINGS, UNIQUE),
  ).toBe("Box 2018.md");
});

test("an alias that names a path outside the supplied namespace is ignored", () => {
  const stale = aliasIndex([
    { path: "Deleted/box-study.md", aliases: ["Box 2018"] },
  ]);
  expect(
    sharedResolvePath("Box 2018", NAMESPACE, "Inbox.md", SETTINGS, stale),
  ).toBeNull();
});

test("an alias still resolves when the vault's link format is unknown", () => {
  // Aliases are format-independent: no `.obsidian` settings must not hide a
  // name the workspace author declared in frontmatter.
  expect(
    sharedResolvePath("Box 2018", NAMESPACE, "Inbox.md", null, UNIQUE),
  ).toBe("Sources/box-study.md");
});

test("readAliases reads flow lists, block lists, scalars, CRLF and quoting", () => {
  expect(
    readAliases('---\naliases: [Box 2018, "Another, alias"]\n---\nBody\n'),
  ).toEqual(["Box 2018", "Another, alias"]);
  expect(
    readAliases("---\naliases:\n  - Box 2018\n  - 'Second'\n---\n"),
  ).toEqual(["Box 2018", "Second"]);
  expect(readAliases("---\naliases: Solo\n---\n")).toEqual(["Solo"]);
  expect(readAliases("---\r\naliases: [CR, LF]\r\n---\r\n")).toEqual([
    "CR",
    "LF",
  ]);
  expect(readAliases("Body only\n")).toEqual([]);
  expect(readAliases("---\ntitle: no aliases\n---\n")).toEqual([]);
});

test("the reader and the shared resolver agree on every fixture", () => {
  const fixtures: {
    target: string;
    notes: readonly string[];
    from: string;
    format: typeof SETTINGS | null | undefined;
    aliases?: ReturnType<typeof aliasIndex>;
  }[] = [
    {
      target: "Box 2018",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
      aliases: UNIQUE,
    },
    {
      target: "box 2018",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
      aliases: UNIQUE,
    },
    {
      target: "Box 2018",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
      aliases: AMBIGUOUS,
    },
    {
      target: "Box 2018",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: null,
      aliases: UNIQUE,
    },
    {
      target: "Box 2018",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
    },
    {
      target: "Plan",
      notes: ["Alpha/Plan.md", "Beta/Plan.md"],
      from: "Inbox.md",
      format: SETTINGS,
    },
    {
      target: "./box-study",
      notes: NAMESPACE,
      from: "Sources/Other.md",
      format: SETTINGS,
      aliases: UNIQUE,
    },
    {
      target: "/Sources/box-study",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
      aliases: UNIQUE,
    },
    {
      target: "Missing",
      notes: NAMESPACE,
      from: "Inbox.md",
      format: SETTINGS,
      aliases: UNIQUE,
    },
  ];
  for (const fixture of fixtures) {
    const shared = sharedResolve(
      fixture.target,
      fixture.notes,
      fixture.from,
      fixture.format,
      fixture.aliases,
    );
    const reader = readerResolve(
      fixture.target,
      fixture.notes,
      fixture.from,
      fixture.format,
      fixture.aliases,
    );
    expect(reader, JSON.stringify(fixture)).toEqual(shared);
    expect(
      readerResolvePath(
        fixture.target,
        fixture.notes,
        fixture.from,
        fixture.format,
        fixture.aliases,
      ),
    ).toBe(shared.path);
  }
});

test("create-on-link refuses a name an alias already resolves", () => {
  // Creating "Box 2018.md" here would fork a note the alias already names.
  expect(
    deriveCreatePath("Box 2018", "Inbox.md", SETTINGS, NAMESPACE, UNIQUE),
  ).toBeNull();
});
