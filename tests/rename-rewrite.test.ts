/**
 * Task 10: rename/move link rewriting.
 *
 * Pins the rewrite contract: a link is rewritten only if it resolved to the
 * renamed note BEFORE the move (Review Focus 3 — unresolved and ambiguous
 * links are byte-identical), the new link text follows the vault's
 * `newLinkFormat` while each link keeps its own written syntax, and every
 * rewritten file changes bytes so its revision moves and a stale client write
 * gets a clean 409 (Review Focus 4).
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Store } from "../server/store.js";
import {
  buildBacklinkIndex,
  linkFor,
  resolveObsidianNotePath,
  rewriteLinks,
} from "../server/links.js";
import type { WorkspaceLinkSettings } from "../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

const SHORT: WorkspaceLinkSettings = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "obsidian",
  detail: "test fixture",
};
const RELATIVE: WorkspaceLinkSettings = { ...SHORT, newLinkFormat: "relative" };
const ABSOLUTE: WorkspaceLinkSettings = { ...SHORT, newLinkFormat: "absolute" };

let dataRoot: string;

beforeEach(async () => {
  dataRoot = await mkdtemp(join(SCRATCH, "rename-rewrite-"));
});

afterEach(async () => {
  await rm(dataRoot, { recursive: true, force: true });
});

/** Temp vault on disk backed by a real `Store`, with the vault's own link settings. */
async function seedVault(
  files: Record<string, string>,
  settings: Pick<WorkspaceLinkSettings, "useMarkdownLinks" | "newLinkFormat"> = SHORT,
): Promise<Store> {
  const vault = join(dataRoot, "vault");
  await mkdir(join(vault, ".obsidian"), { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    const target = join(vault, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  await writeFile(
    join(vault, ".obsidian", "app.json"),
    JSON.stringify({
      useMarkdownLinks: settings.useMarkdownLinks,
      newLinkFormat: settings.newLinkFormat,
    }),
  );
  const store = new Store(dataRoot, { workspaceRoot: vault });
  await store.init();
  return store;
}

/* ------------------------------------------------------------------ *
 * The brief's scenario: rename B.md -> Archive/Journal.md.
 * ------------------------------------------------------------------ */

test("rename re-points resolved links and leaves ambiguous/unresolved links byte-identical", async () => {
  const store = await seedVault({
    "A.md": "See [[B]] for the journal.\n",
    "C/Notes.md": "[x](B.md)\n",
    "D.md": "[[Notes]]\n\n[y](Notes.md)\n\n[[Nope]]\n",
    "Old/Notes.md": "The old notes file.\n",
    "B.md": "# Journal\n",
  });
  const beforeA = await store.read("A.md");
  const beforeD = await store.read("D.md");
  const beforeOld = await store.read("Old/Notes.md");
  const beforeB = await store.read("B.md");

  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);

  // The rename response lists every other file whose links were rewritten.
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);
  expect(result.note).toMatchObject({
    path: "Archive/Journal.md",
    content: "# Journal\n",
  });
  // Revision is the content hash: the moved note's own bytes are unchanged.
  expect(result.note.revision).toBe(beforeB.revision);

  // Re-pointed per the vault's newLinkFormat (shortest-unique here).
  expect((await store.read("A.md")).content).toBe("See [[Journal]] for the journal.\n");
  expect((await store.read("C/Notes.md")).content).toBe("[x](Journal.md)\n");

  // Ambiguous and unresolved links stay byte-identical (Review Focus 3).
  const afterD = await store.read("D.md");
  expect(afterD.content).toBe(beforeD.content);
  expect(afterD.revision).toBe(beforeD.revision);
  expect((await store.read("Old/Notes.md")).revision).toBe(beforeOld.revision);

  // Rewritten files get new revisions, so a stale write is a clean 409
  // (Review Focus 4).
  expect((await store.read("A.md")).revision).not.toBe(beforeA.revision);
  await expect(store.update("A.md", beforeA.revision, "stale")).rejects.toMatchObject({
    status: 409,
  });
});

test("newLinkFormat=relative re-points resolved links; source-relative non-resolutions stay untouched", async () => {
  const store = await seedVault(
    {
      "A.md": "See [[B]].\n",
      // `../B.md` resolves to the rename target; plain `B.md` means `C/B.md`
      // under the relative format and never resolved to `B.md` at all.
      "C/Notes.md": "[x](../B.md)\n[y](B.md)\n",
      "B.md": "b\n",
    },
    RELATIVE,
  );
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);
  expect((await store.read("A.md")).content).toBe("See [[Archive/Journal]].\n");
  expect((await store.read("C/Notes.md")).content).toBe(
    "[x](../Archive/Journal.md)\n[y](B.md)\n",
  );
});

test("newLinkFormat=absolute re-points with vault-root text per link", async () => {
  const store = await seedVault(
    {
      "A.md": "See [[B]].\n",
      "C/Notes.md": "[x](B.md)\n",
      "B.md": "b\n",
    },
    ABSOLUTE,
  );
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);
  expect((await store.read("A.md")).content).toBe("See [[Archive/Journal]].\n");
  expect((await store.read("C/Notes.md")).content).toBe(
    "[x](Archive/Journal.md)\n",
  );
});

test("rewrites touch only the target text: aliases, headings, embeds and note: links keep their shape", async () => {
  const source = [
    "[[B|alias]]",
    "[[B#Heading]]",
    "![[B]]",
    "[n](note:B.md)",
    "\\[[B]] stays",
    "`[[B]]` stays",
    "",
  ].join("\n");
  const store = await seedVault({ "A.md": source, "B.md": "b\n" });
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);
  expect(result.rewritten).toEqual(["A.md"]);
  expect((await store.read("A.md")).content).toBe(
    [
      "[[Journal|alias]]",
      "[[Journal#Heading]]",
      "![[Journal]]",
      "[n](note:Archive%2FJournal.md)",
      "\\[[B]] stays",
      "`[[B]]` stays",
      "",
    ].join("\n"),
  );
});

test("reference links rewrite the referenced definition once; unused definitions stay byte-identical", async () => {
  const source = "See [a][ref] and [b][ref].\n\n[ref]: B.md\n\n[unused]: B.md\n";
  const store = await seedVault({ "E.md": source, "B.md": "b\n" });
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);
  // A definition is link machinery (Task 8 taxonomy): it is rewritten only
  // when a reference resolves through it to the renamed note.
  expect(result.rewritten).toEqual(["E.md"]);
  expect((await store.read("E.md")).content).toBe(
    "See [a][ref] and [b][ref].\n\n[ref]: Journal.md\n\n[unused]: B.md\n",
  );
});

test("self-links inside the moved note follow the move", async () => {
  const store = await seedVault(
    {
      "A.md": "x\n",
      "B.md": "Self: [[B]] and [me](B.md)\n",
    },
    RELATIVE,
  );
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/Journal.md", beforeB.revision);
  // Relative text is computed from the note's NEW location, and the moved
  // note is reported as `note`, never inside `rewritten`.
  expect(result.rewritten).toEqual([]);
  expect(result.note.content).toBe("Self: [[Journal]] and [me](Journal.md)\n");
});

test("a move that keeps link text identical churns no revisions", async () => {
  const store = await seedVault({ "A.md": "See [[B]].\n", "B.md": "b\n" });
  const beforeA = await store.read("A.md");
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/B.md", beforeB.revision);
  // `[[B]]` still names the note uniquely after the move, so nothing changes.
  expect(result.rewritten).toEqual([]);
  expect((await store.read("A.md")).revision).toBe(beforeA.revision);
  // And the link still follows the moved note.
  const files = [
    { path: "A.md", content: (await store.read("A.md")).content },
    { path: "Archive/B.md", content: result.note.content },
  ];
  const index = buildBacklinkIndex(files, SHORT);
  expect(index.get("Archive/B.md")?.linked.map((hit) => hit.source)).toEqual(["A.md"]);
  // No rewrite means no revision churn: the pre-rename revision is still valid.
  await expect(store.update("A.md", beforeA.revision, "still fresh")).resolves.toMatchObject(
    { path: "A.md" },
  );
});

test("unreadable notes keep their namespace: ambiguous links stay untouched", () => {
  const rewrites = rewriteLinks(
    [
      { path: "Note.md", content: "[[B]] [[Dup]]\n" },
      { path: "B.md", content: "b\n" },
      { path: "Dup.md", content: "d\n" },
      { path: "Old/Dup.md", content: null },
    ],
    "B.md",
    "Archive/Journal.md",
    SHORT,
  );
  // `[[Dup]]` is ambiguous even though one duplicate is unreadable.
  expect(rewrites).toEqual([{ path: "Note.md", content: "[[Journal]] [[Dup]]\n" }]);
});

/* ------------------------------------------------------------------ *
 * Fix round 2: producer/rename reconciliation. The editor's producer
 * (insertLink) qualifies root-level duplicates explicitly; the server's
 * rename rewrite must not strip that qualification — a working reference
 * must survive the move unambiguously (editor → rename → reader).
 * ------------------------------------------------------------------ */

test("an explicit root wikilink keeps its root qualification across rename", async () => {
  const store = await seedVault({
    "Source.md": "See [[/Plan]].\n",
    "Plan.md": "plan\n",
    "Folder/Next.md": "the other next\n",
  });
  const before = await store.read("Plan.md");
  const result = await store.rename("Plan.md", "Next.md", before.revision);
  expect(result.rewritten).toEqual(["Source.md"]);
  expect((await store.read("Source.md")).content).toBe("See [[/Next]].\n");
  // The rewritten link resolves unambiguously to the renamed note…
  const notes = ["Source.md", "Next.md", "Folder/Next.md"];
  expect(resolveObsidianNotePath("/Next", notes, "Source.md", SHORT)).toBe(
    "Next.md",
  );
  // …while the bare spelling the old rewrite produced stays ambiguous.
  expect(resolveObsidianNotePath("Next", notes, "Source.md", SHORT)).toBeNull();
});

test("an unqualified root link also survives a rename into a duplicated basename", async () => {
  const store = await seedVault({
    "Source.md": "See [[Plan]].\n",
    "Plan.md": "plan\n",
    "Folder/Next.md": "the other next\n",
  });
  const before = await store.read("Plan.md");
  const result = await store.rename("Plan.md", "Next.md", before.revision);
  expect(result.rewritten).toEqual(["Source.md"]);
  // `[[Next]]` would be ambiguous after the move; the producer qualifies.
  expect((await store.read("Source.md")).content).toBe("See [[/Next]].\n");
});

test("explicit root Markdown destinations keep their root form across rename", async () => {
  const store = await seedVault({
    "Source.md": "See [p](/Plan.md).\n",
    "Plan.md": "plan\n",
    "Folder/Next.md": "the other next\n",
  });
  const before = await store.read("Plan.md");
  await store.rename("Plan.md", "Next.md", before.revision);
  expect((await store.read("Source.md")).content).toBe("See [p](/Next.md).\n");
});

test("the server producer qualifies root duplicates exactly like the editor's insertLink", () => {
  const notes = ["Next.md", "Folder/Next.md"];
  expect(linkFor("Next.md", { notes, settings: SHORT })).toBe("[[/Next]]");
  expect(
    linkFor("Next.md", {
      notes,
      settings: { useMarkdownLinks: true, newLinkFormat: "shortest" },
    }),
  ).toBe("[Next](/Next.md)");
  // A non-root duplicate keeps its shortest-unique suffix instead.
  expect(linkFor("Folder/Next.md", { notes, settings: SHORT })).toBe(
    "[[Folder/Next]]",
  );
});

/* ------------------------------------------------------------------ *
 * Fix round 1 regressions: Markdown-link destination rewrites.
 * ------------------------------------------------------------------ */

test("angle-form destinations keep their brackets when the new name has spaces", async () => {
  const store = await seedVault(
    {
      "A.md": "[x](<B.md>)\n[y](<B>)\n",
      "B.md": "b\n",
    },
    { ...SHORT, useMarkdownLinks: true },
  );
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/New Name.md", beforeB.revision);
  expect(result.rewritten).toEqual(["A.md"]);
  const after = await store.read("A.md");
  // The %20-encoded text goes INSIDE the existing brackets — never
  // re-wrapped in a second pair (`<<New%20Name.md>>` is not a link).
  expect(after.content).toBe("[x](<New%20Name.md>)\n[y](<New%20Name.md>)\n");
  // And the rewritten links still resolve: no 0-backlinks-after-rewrite.
  const index = buildBacklinkIndex(
    [
      { path: "A.md", content: after.content },
      { path: "Archive/New Name.md", content: result.note.content },
    ],
    { ...SHORT, useMarkdownLinks: true },
  );
  // Both rewritten links resolve — one hit per source line.
  expect(index.get("Archive/New Name.md")?.linked).toEqual([
    { source: "A.md", line: 1, context: "[x](<New%20Name.md>)" },
    { source: "A.md", line: 2, context: "[y](<New%20Name.md>)" },
  ]);
});

test("leading whitespace after '(' is left in place and the destination is re-pointed", async () => {
  const store = await seedVault(
    {
      "A.md": "[x]( B.md)\n",
      "B.md": "b\n",
    },
    { ...SHORT, useMarkdownLinks: true },
  );
  const beforeB = await store.read("B.md");
  const result = await store.rename("B.md", "Archive/New Name.md", beforeB.revision);
  expect(result.rewritten).toEqual(["A.md"]);
  const after = await store.read("A.md");
  // CommonMark allows whitespace before the destination; the rewrite splices
  // over the destination itself, not before it (`<…> B.md` is a title-less
  // non-link).
  expect(after.content).toBe("[x]( <New%20Name.md>)\n");
  const index = buildBacklinkIndex(
    [
      { path: "A.md", content: after.content },
      { path: "Archive/New Name.md", content: result.note.content },
    ],
    { ...SHORT, useMarkdownLinks: true },
  );
  expect(index.get("Archive/New Name.md")?.linked.map((hit) => hit.source)).toEqual([
    "A.md",
  ]);
});
