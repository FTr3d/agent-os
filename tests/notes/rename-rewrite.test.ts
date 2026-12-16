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
import { Store } from "../../domain/core/store.js";
import {
  buildBacklinkIndex,
  linkFor,
  resolveObsidianNotePath,
  rewriteLinks,
} from "../../domain/workspace/links.js";
import type { WorkspaceLinkSettings } from "../../shared/types.js";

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
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

/** Temp vault on disk backed by a real `Store`, with the vault's own link settings. */
async function seedVault(
  files: Record<string, string>,
  settings: Pick<
    WorkspaceLinkSettings,
    "useMarkdownLinks" | "newLinkFormat"
  > = SHORT,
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

  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );

  // The rename response lists every other file whose links were rewritten.
  expect(result.rewritten).toEqual(["A.md", "C/Notes.md"]);
  expect(result.note).toMatchObject({
    path: "Archive/Journal.md",
    content: "# Journal\n",
  });
  // Revision is the content hash: the moved note's own bytes are unchanged.
  expect(result.note.revision).toBe(beforeB.revision);

  // Re-pointed per the vault's newLinkFormat (shortest-unique here).
  expect((await store.read("A.md")).content).toBe(
    "See [[Journal]] for the journal.\n",
  );
  expect((await store.read("C/Notes.md")).content).toBe("[x](Journal.md)\n");

  // Ambiguous and unresolved links stay byte-identical (Review Focus 3).
  const afterD = await store.read("D.md");
  expect(afterD.content).toBe(beforeD.content);
  expect(afterD.revision).toBe(beforeD.revision);
  expect((await store.read("Old/Notes.md")).revision).toBe(beforeOld.revision);

  // Rewritten files get new revisions, so a stale write is a clean 409
  // (Review Focus 4).
  expect((await store.read("A.md")).revision).not.toBe(beforeA.revision);
  await expect(
    store.update("A.md", beforeA.revision, "stale"),
  ).rejects.toMatchObject({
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
  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );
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
  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );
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
  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );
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
  const source =
    "See [a][ref] and [b][ref].\n\n[ref]: B.md\n\n[unused]: B.md\n";
  const store = await seedVault({ "E.md": source, "B.md": "b\n" });
  const beforeB = await store.read("B.md");
  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );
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
  const result = await store.rename(
    "B.md",
    "Archive/Journal.md",
    beforeB.revision,
  );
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
  expect(index.get("Archive/B.md")?.linked.map((hit) => hit.source)).toEqual([
    "A.md",
  ]);
  // No rewrite means no revision churn: the pre-rename revision is still valid.
  await expect(
    store.update("A.md", beforeA.revision, "still fresh"),
  ).resolves.toMatchObject({ path: "A.md" });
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
  expect(rewrites).toEqual([
    { path: "Note.md", content: "[[Journal]] [[Dup]]\n" },
  ]);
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
  const result = await store.rename(
    "B.md",
    "Archive/New Name.md",
    beforeB.revision,
  );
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
  const result = await store.rename(
    "B.md",
    "Archive/New Name.md",
    beforeB.revision,
  );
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
  expect(
    index.get("Archive/New Name.md")?.linked.map((hit) => hit.source),
  ).toEqual(["A.md"]);
});

/* ------------------------------------------------------------------ *
 * Final-review repairs (2026-12-09): the moved note's outgoing
 * references, and producer round-trip validation.
 * ------------------------------------------------------------------ */

test("moving a note keeps its outgoing resolved links pointing at the same notes", async () => {
  const store = await seedVault({
    "Folder/A.md": [
      "Markdown: [B](./B.md)",
      "Embed: ![[./B]]",
      "Heading: [[./B#Sec]]",
      "Alias: [[./B|the bee]]",
      "Reference: [r][b]",
      "",
      "[b]: ./B.md",
      "Unresolved: [[Nope]] stays",
      "",
    ].join("\n"),
    "Folder/B.md": "b\n",
  });
  const before = await store.read("Folder/A.md");
  const result = await store.rename(
    "Folder/A.md",
    "Archive/A.md",
    before.revision,
  );
  // The moved note's own bytes changed, so it carries the rewrite — reported
  // as `note`, never inside `rewritten`.
  expect(result.rewritten).toEqual([]);
  expect(result.note.content).toBe(
    [
      "Markdown: [B](B.md)",
      "Embed: ![[B]]",
      "Heading: [[B#Sec]]",
      "Alias: [[B|the bee]]",
      "Reference: [r][b]",
      "",
      "[b]: B.md",
      "Unresolved: [[Nope]] stays",
      "",
    ].join("\n"),
  );
  // The re-pointed text still means Folder/B.md from the new location, and
  // the index sees every shape (wikilink, embed, heading, alias, reference).
  const notes = ["Archive/A.md", "Folder/B.md"];
  for (const text of ["B", "../Folder/B"]) {
    expect(resolveObsidianNotePath(text, notes, "Archive/A.md", SHORT)).toBe(
      "Folder/B.md",
    );
  }
  // The old spelling is exactly what broke: `./B` now names the wrong folder.
  expect(
    resolveObsidianNotePath("./B", notes, "Archive/A.md", SHORT),
  ).toBeNull();
  const index = buildBacklinkIndex(
    [
      { path: "Archive/A.md", content: result.note.content },
      { path: "Folder/B.md", content: "b\n" },
    ],
    SHORT,
  );
  expect(index.get("Folder/B.md")?.linked.map((hit) => hit.line)).toEqual([
    1, 2, 3, 4, 5,
  ]);
});

test("outgoing links that still mean the same note are left byte-identical", async () => {
  const source =
    "Bare [[B]] and root [[/Folder/B]] and exact [n](note:Folder/B.md) stay.\n";
  const store = await seedVault({
    "Folder/A.md": source,
    "Folder/B.md": "b\n",
  });
  const before = await store.read("Folder/A.md");
  const result = await store.rename(
    "Folder/A.md",
    "Archive/A.md",
    before.revision,
  );
  // Every form still names Folder/B.md from Archive/: no rewrite, no churn —
  // the moved note keeps its pre-rename revision.
  expect(result.rewritten).toEqual([]);
  expect(result.note.content).toBe(source);
  expect(result.note.revision).toBe(before.revision);
});

test("an outgoing link that would re-target a different note is re-pointed", async () => {
  const store = await seedVault(
    {
      "Folder/A.md": "Keep [[B]] on the original.\n",
      "Folder/B.md": "the original B\n",
      "Archive/B.md": "a different B\n",
    },
    RELATIVE,
  );
  const before = await store.read("Folder/A.md");
  const result = await store.rename(
    "Folder/A.md",
    "Archive/A.md",
    before.revision,
  );
  // `[[B]]` meant Folder/B.md before the move but would mean Archive/B.md
  // after it — the text is re-pointed at the note it always named.
  expect(result.note.content).toBe("Keep [[../Folder/B]] on the original.\n");
  expect(result.rewritten).toEqual([]);
});

test("the moved-note pass survives CRLF sources", async () => {
  const store = await seedVault({
    "Folder/A.md": "One: [B](./B.md)\r\nTwo: [[./B]]\r\n",
    "Folder/B.md": "b\n",
  });
  const before = await store.read("Folder/A.md");
  const result = await store.rename(
    "Folder/A.md",
    "Archive/A.md",
    before.revision,
  );
  // Byte-exact line endings; only the destination/target spans are spliced.
  expect(result.note.content).toBe("One: [B](B.md)\r\nTwo: [[B]]\r\n");
  expect(result.rewritten).toEqual([]);
});

/* ------------------------------------------------------------------ *
 * The frontmatter region (spec §5.2): a relation is a frontmatter list of
 * wikilinks, so rename rewriting must reach it without a Markdown parser
 * extension — the `---`-delimited prefix is the region, every byte outside a
 * rewritten target stays identical (CRLF, unknown keys, key order, trailing
 * spaces), and a relation that named the moved note through an alias follows
 * the rename too.
 * ------------------------------------------------------------------ */

test("frontmatter relations rewrite on rename; every other byte survives (CRLF, unknown keys, order, trailing spaces)", async () => {
  const project = [
    "---",
    "type: project",
    "zeta: keep me   ",
    "tasks:",
    '  - "[[A]]"',
    '  - "[[Book the movers]]"',
    "alpha: 1",
    "---",
    "",
    "Body [[A]]",
    "",
  ].join("\r\n");
  const store = await seedVault({
    "Project.md": project,
    "A.md": "# A\n",
  });
  const before = await store.read("A.md");
  const result = await store.rename("A.md", "B.md", before.revision);
  expect(result.rewritten).toEqual(["Project.md"]);
  const expected = project
    .replace('  - "[[A]]"', '  - "[[B]]"')
    .replace("Body [[A]]", "Body [[B]]");
  expect((await store.read("Project.md")).content).toBe(expected);
  // The rewrite really is byte-exact outside the target spans: CRLF count
  // and the unknown key's trailing spaces are untouched.
  expect((await store.read("Project.md")).content).toContain(
    "zeta: keep me   \r\n",
  );
});

test("frontmatter relations rewrite when YAML indents the sequence past Markdown's list threshold", async () => {
  // Valid YAML: a block sequence under `tasks:` may be indented at any depth.
  // Markdown reads a blank line followed by four spaces as an indented code
  // block, so the region pass — not the Markdown tree — has to own it.
  const project = ["---", "tasks:", "", '    - "[[A]]"', "---", ""].join("\n");
  const store = await seedVault({
    "Project.md": project,
    "A.md": "# A\n",
  });
  const before = await store.read("A.md");
  const result = await store.rename("A.md", "B.md", before.revision);
  expect(result.rewritten).toEqual(["Project.md"]);
  expect((await store.read("Project.md")).content).toBe(
    project.replace('    - "[[A]]"', '    - "[[B]]"'),
  );
});

test("a frontmatter relation that named the moved note by alias follows the rename", async () => {
  const store = await seedVault({
    "Project.md": ["---", "related:", '  - "[[Old Title]]"', "---", ""].join(
      "\n",
    ),
    "A.md": ["---", "aliases: [Old Title]", "---", "# A", ""].join("\n"),
  });
  const before = await store.read("A.md");
  const result = await store.rename("A.md", "New.md", before.revision);
  expect(result.rewritten).toEqual(["Project.md"]);
  // Matched by alias before the move, so it now names the moved note's new
  // target text (shortest-unique) — not a silent pointer at "Old Title".
  expect((await store.read("Project.md")).content).toBe(
    ["---", "related:", '  - "[[New]]"', "---", ""].join("\n"),
  );
  // The alias itself travels with the note, byte-identical.
  expect((await store.read("New.md")).content).toBe(
    ["---", "aliases: [Old Title]", "---", "# A", ""].join("\n"),
  );
});

test("a rename-produced link that would read back ambiguous is emitted root-qualified", async () => {
  const store = await seedVault({
    "Folder/Source.md": "Wikilink [[A]] and [markdown](A.md).\n",
    "A.md": "a\n",
    "Folder/Folder/New.md": "deeper\n",
  });
  const before = await store.read("A.md");
  const result = await store.rename("A.md", "Folder/New.md", before.revision);
  expect(result.rewritten).toEqual(["Folder/Source.md"]);
  const after = await store.read("Folder/Source.md");
  // The un-qualified spelling `Folder/New` reads back as null from inside
  // Folder/ (root vs source-relative conflict with Folder/Folder/New.md):
  // the producer validates its output and emits the explicit root form.
  expect(after.content).toBe(
    "Wikilink [[/Folder/New]] and [markdown](/Folder/New.md).\n",
  );
  const notes = ["Folder/Source.md", "Folder/New.md", "Folder/Folder/New.md"];
  expect(
    resolveObsidianNotePath("/Folder/New", notes, "Folder/Source.md", SHORT),
  ).toBe("Folder/New.md");
  expect(
    resolveObsidianNotePath("/Folder/New.md", notes, "Folder/Source.md", SHORT),
  ).toBe("Folder/New.md");
  // The spelling the producer used to emit stays a reader-side null.
  expect(
    resolveObsidianNotePath("Folder/New", notes, "Folder/Source.md", SHORT),
  ).toBeNull();
  // And the rewritten links count as backlinks again — no 0-backlinks gap.
  const index = buildBacklinkIndex(
    [
      { path: "Folder/Source.md", content: after.content },
      { path: "Folder/New.md", content: result.note.content },
      { path: "Folder/Folder/New.md", content: "deeper\n" },
    ],
    SHORT,
  );
  expect(index.get("Folder/New.md")?.linked.map((hit) => hit.line)).toEqual([
    1,
  ]);
});
