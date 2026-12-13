// @vitest-environment jsdom
/**
 * Alias-aware links (spec §5.2, plan task 6): Obsidian ships
 * `markdown:add-alias` as a first-class command, so `[[Box 2018]]` must open
 * the note whose frontmatter declares `aliases: [Box 2018]`. An alias claimed
 * by two notes is ambiguous — never a guess — and casing does not matter.
 *
 * The reader is pinned end-to-end through `XWorkspace` (the same harness as
 * `tests/note-wikilink.test.tsx`) because the resolver alone is not the
 * contract: the surface has to feed it the workspace's aliases.
 */
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const h = vi.hoisted(() => ({
  noteContents: {} as Record<string, string>,
  aliases: [] as { path: string; aliases: string[] }[],
}));

vi.mock("../src/api", () => {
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

import { XWorkspace } from "../src/components/XWorkspace";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  for (const key of Object.keys(h.noteContents)) delete h.noteContents[key];
  h.aliases = [];
});

const BOX = [
  "---",
  "aliases: [Box 2018]",
  "---",
  "# Box",
  "",
].join("\n");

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
