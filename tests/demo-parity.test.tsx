// @vitest-environment jsdom
/**
 * Task 17 — demo-mode parity (schema v7).
 *
 * Pins the demo adapter to the landed notes contracts:
 *  - the chained migration (v1 → … → v6 → v7) succeeds and never changes a
 *    visitor's data; the v6 → v7 step is a `{ version: 7 }` stub because
 *    `backlinksIndex` is a derived view — computed on demand from demo notes,
 *    never stored (mirroring the server's on-request build);
 *  - demo `getBacklinks` equals the pure `buildBacklinkIndex` over the same
 *    notes (the demo adapter calls the same shared implementation that
 *    `server/links.ts` re-exports — one code path, no duplicated port);
 *  - demo `rename` rewrites links with the exact `rewriteLinks` semantics
 *    (Task 10 + fix rounds) and bumps every rewritten note's revision so a
 *    stale write gets a clean 409 — while byte-identical rewrites churn
 *    nothing (server `store.rename` parity);
 *  - the demo adapter's content fetch serves the client-side embed pipeline
 *    (`NotePreview`'s lazy `api.note(resolvedPath)` for `![[...]]` cards).
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import NotePreview, {
  resolveObsidianNotePath,
} from "../src/components/NotePreview";
import {
  buildBacklinkIndex,
  rewriteLinks,
  type LinkSettings,
} from "../shared/links";
import { DEMO_STORAGE_KEY, createDemoApi } from "../src/demo";
import { reviewedDemoApi } from "./policy-fixture";
import type {
  Note,
  RenameResult,
  WorkspaceLinkSettings,
} from "../shared/types";

afterEach(cleanup);

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

type DemoApi = ReturnType<typeof createDemoApi>;

const settings: WorkspaceLinkSettings = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "default",
  detail: "demo parity probe",
};
const linkRules: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

/** Every demo note as it stands now, with its current revision. */
async function collect(api: DemoApi) {
  const files: { path: string; content: string; revision: string }[] = [];
  for (const entry of await api.entries()) {
    if (entry.kind !== "file") continue;
    const note = await api.note(entry.path);
    files.push({
      path: note.path,
      content: note.content,
      revision: note.revision,
    });
  }
  return files;
}

test("chained v1→v7 migration preserves the visitor's data; v6→v7 is a stub", async () => {
  const storage = memoryStorage();
  // Materialize the existing fixtures, then rebuild the stored state as the
  // v1 shape — the same chained-migration seed the earlier demo suites use.
  const seeded = createDemoApi(storage);
  await seeded.projects();
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  const v1 = {
    version: 1,
    notes: raw.notes,
    folders: raw.folders,
    trash: raw.trash,
    tasks: raw.tasks,
  };
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(v1));

  // The whole chain (v1 → v2 → … → v6 → v7) runs on read.
  const api = createDemoApi(storage);
  await api.entries();
  const stored = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  expect(stored.version).toBe(7);
  // No data change: every field the visitor had passes through untouched.
  expect(stored.notes).toEqual(v1.notes);
  expect(stored.folders).toEqual(v1.folders);
  expect(stored.trash).toEqual(v1.trash);
  expect(stored.tasks).toEqual(v1.tasks);
  // The chain only ADDS fields (empty projects, files, review, history).
  expect(stored.projects).toEqual([]);
  expect(Array.isArray(stored.files)).toBe(true);
  expect(Array.isArray(stored.history)).toBe(true);

  // The chained output is the v6 fixture (the v6 → v7 stub adds only the
  // version): resetting its version to 6 and re-reading round-trips
  // byte-identically except the version bump.
  const v6 = { ...stored, version: 6 };
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(v6));
  await createDemoApi(storage).entries();
  const migrated = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  expect(migrated).toEqual({ ...v6, version: 7 });
});

test("demo getBacklinks equals the pure buildBacklinkIndex over the same notes", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create(
    "Notes/Beta.md",
    "# Beta\n\nBack to [[Alpha]]. Beta mentions itself once.\n",
  );
  await api.create("Archive/Beta.md", "# Archived Beta\n\nNothing here.\n");
  await api.create(
    "Notes/Alpha.md",
    [
      "# Alpha",
      "",
      "Wikilink: [[Archive/Beta]] resolves by suffix.",
      "",
      "Alias: [[Archive/Beta|the archived one]].",
      "",
      "Markdown: [x](Notes/Beta.md).",
      "",
      "Root-relative: [y](/Archive/Beta.md).",
      "",
      "Note form: [z](note:Notes/Beta.md).",
      "",
      "Reference: [r][dup].",
      "",
      "[dup]: Notes/Beta.md",
      "[dup]: Nope.md",
      "",
      "Plain Beta and beta and BETA mentions here.",
      "",
      "Fenced code:",
      "",
      "```",
      "Beta in a fence",
      "```",
      "",
      "Inline code with `Beta` inside.",
      "",
      "<div>Beta in raw html</div>",
      "",
      "Escaped \\[[Beta]] stays literal.",
      "",
      "Bare [[Beta]] is ambiguous.",
      "",
      "[[Nope]] unresolved stays inert.",
    ].join("\n"),
  );

  // The adapter derives from every demo note (the seeded sample notes
  // included), so the expected index is built over the same full listing.
  const files = await collect(api);
  const expected = buildBacklinkIndex(files, settings);
  for (const file of files) {
    const fromDemo = await api.getBacklinks(file.path);
    expect({ path: file.path, ...fromDemo }).toEqual({
      path: file.path,
      linked: expected.get(file.path)?.linked ?? [],
      unlinked: expected.get(file.path)?.unlinked ?? [],
    });
  }

  // Both hit classes are exercised on the duplicate-basename pair, and the
  // exclusion classes never leak into contexts.
  const beta = await api.getBacklinks("Notes/Beta.md");
  const archived = await api.getBacklinks("Archive/Beta.md");
  expect(beta.linked.length).toBeGreaterThan(0);
  expect(beta.unlinked.length).toBeGreaterThan(0);
  expect(archived.linked.length).toBeGreaterThan(0);
  expect(archived.unlinked.length).toBeGreaterThan(0);
  const contexts = [
    ...beta.linked,
    ...beta.unlinked,
    ...archived.linked,
    ...archived.unlinked,
  ].map((hit) => hit.context);
  for (const hidden of ["Beta in a fence", "Beta in raw html", "`Beta` inside"]) {
    expect(contexts.some((context) => context.includes(hidden))).toBe(false);
  }
});

test("demo rename rewrites links with rewriteLinks semantics and bumps revisions", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("B.md", "# Beta\n\nSelf [[B]] links follow the move.\n");
  await api.create("A.md", "# A\n\nSee [[B]] and [[/B]] and [x](B.md).\n");
  await api.create("C/Notes.md", "# Notes\n\nAlias [[B|the bee]] stays.\n");
  await api.create("Notes/Beta.md", "# Beta\n");
  await api.create("Beta.md", "# Root Beta\n");
  await api.create("D.md", "# D\n\n[[Beta]] ambiguous and [[Nope]] unresolved.\n");

  const before = new Map((await collect(api)).map((f) => [f.path, f]));
  const b = (await api.note("B.md")) as Note;
  const result = (await api.rename(b, "Archive/Journal.md")) as RenameResult;

  // Server parity: the same pure rewrite over the same pre-move listing.
  const rewrites = rewriteLinks([...before.values()], "B.md", "Archive/Journal.md", linkRules);
  const changed = rewrites
    .filter(
      (entry) =>
        entry.path !== "B.md" &&
        before.get(entry.path)!.content !== entry.content,
    )
    .map((entry) => entry.path)
    .sort();
  expect(result.rewritten).toEqual(changed);
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);

  // The moved note mirrors at the top level and is reported as `note`.
  expect(result.path).toBe("Archive/Journal.md");
  expect(result.note.path).toBe("Archive/Journal.md");
  expect(result.rewritten).not.toContain("B.md");
  const movedRewrite = rewrites.find((entry) => entry.path === "B.md");
  if (movedRewrite) expect(result.content).toBe(movedRewrite.content);
  expect(result.content).toContain("[[Journal]]");

  // Every rewritten note holds the pure rewrite's bytes and a NEW revision;
  // untouched notes keep theirs.
  for (const entry of rewrites) {
    if (entry.path === "B.md") continue;
    const after = await api.note(entry.path);
    const pre = before.get(entry.path)!;
    if (pre.content === entry.content) {
      expect(after.revision).toBe(pre.revision);
    } else {
      expect(after.content).toBe(entry.content);
      expect(after.revision).not.toBe(pre.revision);
    }
  }

  // Concretely: A.md re-points through the shortest-unique rules, C/Notes.md
  // keeps its alias, and D.md's ambiguous/unresolved links stay untouched.
  const a = await api.note("A.md");
  expect(a.content).toContain("[[Journal]]");
  expect(a.content).toContain("[[/Archive/Journal]]");
  expect(a.content).toContain("[x](Journal.md)");
  const c = await api.note("C/Notes.md");
  expect(c.content).toContain("[[Journal|the bee]]");
  const d = await api.note("D.md");
  expect(d.content).toBe(before.get("D.md")!.content);
  expect(d.revision).toBe(before.get("D.md")!.revision);

  // A stale write against a pre-rename revision gets a clean 409, and the
  // rewritten links still resolve to the moved note (no 0-backlinks gap).
  await expect(
    api.save(before.get("A.md")!, "stale write"),
  ).rejects.toMatchObject({ status: 409 });
  const backlinks = await api.getBacklinks("Archive/Journal.md");
  expect(backlinks.linked.map((hit) => hit.source)).toEqual(
    expect.arrayContaining(["A.md", "C/Notes.md"]),
  );
});

test("demo rename leaves byte-identical rewrites untouched (no revision churn)", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("Sub/B.md", "# B\n");
  await api.create("A.md", "See [[B]].\n");
  const beforeA = await api.note("A.md");
  const b = (await api.note("Sub/B.md")) as Note;
  const result = (await api.rename(b, "B.md")) as RenameResult;

  // `[[B]]` reads back as "B" both before and after the move: the rewrite is
  // byte-identical, so the file is left untouched — no write, no churn.
  expect(result.rewritten).toEqual([]);
  const afterA = await api.note("A.md");
  expect(afterA.content).toBe(beforeA.content);
  expect(afterA.revision).toBe(beforeA.revision);
  expect(result.path).toBe("B.md");
  expect(result.note.path).toBe("B.md");
});

const noteMock = vi.hoisted(() => vi.fn());
vi.mock("../src/api", () => ({
  api: { note: noteMock },
  isDemo: true,
}));

test("demo adapter's content fetch serves the client-side embed pipeline", async () => {
  const api = reviewedDemoApi(memoryStorage());
  await api.create("Target.md", "# Target\n\nEmbedded body.\n");
  await api.create("Page.md", "Intro\n\n![[Target]]\n");
  // Route the embed card's lazy read through the REAL demo adapter: this is
  // the demo-mode fetch path (`api.note(resolvedPath)` in NotePreview).
  noteMock.mockImplementation(async (path: string) => api.note(path));

  const notes = ["Target.md", "Page.md"];
  render(
    <NotePreview
      content={"Intro\n\n![[Target]]\n"}
      currentPath="Page.md"
      resolveNotePath={(target, context) =>
        resolveObsidianNotePath(target, notes, context.currentPath, settings)
      }
      embed={{ depth: 0, maxDepth: 2, onOpenNote: () => {} }}
    />,
  );
  await waitFor(() => {
    const card = document.querySelector('[data-testid="note-embed"]');
    expect(card).toBeTruthy();
    expect(card!.textContent).toContain("Embedded body.");
  });
});

test("demo rename keeps the moved note's outgoing links on their notes (CRLF, headings, aliases)", async () => {
  const api = reviewedDemoApi(memoryStorage());
  const content = [
    "Markdown: [Zb](./Zb.md)",
    "Embed: ![[./Zb]]",
    "Heading: [[./Zb#Sec]]",
    "Alias: [[./Zb|the zb]]",
    "Unresolved: [[Nope]] stays.",
    "",
  ].join("\r\n");
  await api.create("Zqx/A.md", content);
  await api.create("Zqx/Zb.md", "# Zb\n");

  const before = new Map((await collect(api)).map((f) => [f.path, f]));
  const a = (await api.note("Zqx/A.md")) as Note;
  const result = (await api.rename(a, "Archive/A.md")) as RenameResult;

  // Server parity: the demo applies the pure rewrite verbatim.
  const rewrites = rewriteLinks([...before.values()], "Zqx/A.md", "Archive/A.md", linkRules);
  const movedRewrite = rewrites.find((entry) => entry.path === "Zqx/A.md");
  expect(result.note.content).toBe(movedRewrite?.content);
  expect(result.rewritten).toEqual([]);
  expect(result.note.content).toBe(
    [
      "Markdown: [Zb](Zb.md)",
      "Embed: ![[Zb]]",
      "Heading: [[Zb#Sec]]",
      "Alias: [[Zb|the zb]]",
      "Unresolved: [[Nope]] stays.",
      "",
    ].join("\r\n"),
  );

  // Every re-pointed shape still names Zqx/Zb.md from the new location —
  // the demo's own backlink derivation sees all four (lines 1-4).
  const backlinks = await api.getBacklinks("Zqx/Zb.md");
  expect(backlinks.linked.map((hit) => hit.line)).toEqual([1, 2, 3, 4]);
  expect(backlinks.linked.map((hit) => hit.source)).toEqual([
    "Archive/A.md",
    "Archive/A.md",
    "Archive/A.md",
    "Archive/A.md",
  ]);
});
