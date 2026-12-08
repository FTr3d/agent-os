/**
 * Task 8: server backlink index + GET /api/backlinks.
 *
 * Pins the index contract: 1-based `line`, one-line `context`, alias links
 * resolved through the Obsidian contract, name-based unlinked mentions that
 * never overlap code or link source, and `{ linked: [], unlinked: [] }` for
 * an unknown path (not 404).
 */
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { Server } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../server/app.js";
import {
  buildBacklinkIndex,
  resolveObsidianNotePath as serverResolve,
} from "../server/links.js";
import { resolveObsidianNotePath as previewResolve } from "../src/components/NotePreview";
import type { BacklinksResult, WorkspaceLinkSettings } from "../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

const SHORT: WorkspaceLinkSettings = {
  workspaceId: "x-canonical",
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
  source: "obsidian",
  detail: "test fixture",
};
const ABSOLUTE: WorkspaceLinkSettings = {
  ...SHORT,
  newLinkFormat: "absolute",
};
const RELATIVE: WorkspaceLinkSettings = {
  ...SHORT,
  newLinkFormat: "relative",
};

/* ------------------------------------------------------------------ *
 * The index resolves links exactly like the reader (NotePreview).
 * ------------------------------------------------------------------ */

type ResolutionCase = {
  target: string;
  notes: string[];
  from?: string;
  format?: "shortest" | "relative" | "absolute" | { newLinkFormat: "shortest" | "relative" | "absolute" } | null;
  expected: string | null;
};

const resolutionBattery: ResolutionCase[] = [
  // Bare unique basename resolves.
  { target: "Beta", notes: ["Beta.md", "Other.md"], from: "Other.md", format: "shortest", expected: "Beta.md" },
  // Bare target with a duplicate basename is never guessed.
  { target: "Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Other.md", format: "shortest", expected: null },
  // Vault-root format reads a bare target as vault-root, duplicates and all.
  { target: "Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Other.md", format: "absolute", expected: "Beta.md" },
  // Source-relative format reads a bare target from the source directory.
  { target: "Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Archive/Note.md", format: "relative", expected: "Archive/Beta.md" },
  // Path-qualified targets resolve to the exact note.
  { target: "Archive/Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Note.md", format: "shortest", expected: "Archive/Beta.md" },
  { target: "./Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Archive/Note.md", format: "shortest", expected: "Archive/Beta.md" },
  { target: "../Beta", notes: ["Beta.md", "Archive/Beta.md"], from: "Archive/Note.md", format: "shortest", expected: "Beta.md" },
  // Traversal that would escape the workspace root is rejected.
  { target: "../Escape", notes: ["Escape.md"], from: "Note.md", format: "shortest", expected: null },
  // Unique path suffix resolves even without the full path.
  { target: "Plan", notes: ["Projects/Alpha/Plan.md"], from: "Note.md", format: "shortest", expected: "Projects/Alpha/Plan.md" },
  // Case-insensitive matches must be unique.
  { target: "plan", notes: ["Projects/Alpha/Plan.md"], from: "Note.md", format: "shortest", expected: "Projects/Alpha/Plan.md" },
  { target: "Plan", notes: ["Projects/Alpha/Plan.md", "Old/Plan.md"], from: "Note.md", format: "shortest", expected: null },
  // { newLinkFormat } objects carry the same meaning as the bare format.
  { target: "Beta", notes: ["Beta.md"], from: "Note.md", format: { newLinkFormat: "relative" }, expected: "Beta.md" },
  { target: "Beta", notes: ["Beta.md"], from: "Sub/Note.md", format: "relative", expected: null },
  // Legacy no-settings mode stays conservative; unknown format stays inert.
  { target: "Beta", notes: ["Beta.md"], from: undefined, format: undefined, expected: "Beta.md" },
  { target: "Beta", notes: ["Beta.md", "Archive/Beta.md"], from: undefined, format: null, expected: null },
  { target: "Beta", notes: ["Beta.md"], from: "Note.md", format: null, expected: null },
  // Unsafe and empty targets never resolve.
  { target: "bad\\target", notes: ["bad\\target.md"], from: "Note.md", format: "shortest", expected: null },
  { target: "", notes: ["Beta.md"], from: "Note.md", format: "shortest", expected: null },
  { target: "Nope", notes: ["Beta.md"], from: "Note.md", format: "shortest", expected: null },
  // Explicit .md spellings match the same contract.
  { target: "Beta.md", notes: ["Beta.md"], from: "Note.md", format: "absolute", expected: "Beta.md" },
  { target: "Beta.md", notes: ["Beta.md", "Archive/Beta.md"], from: "Note.md", format: "shortest", expected: null },
];

test("the server link resolver matches resolveObsidianNotePath exactly", () => {
  for (const c of resolutionBattery) {
    const server = serverResolve(c.target, c.notes, c.from, c.format);
    const preview = previewResolve(c.target, c.notes, c.from, c.format);
    expect(
      server,
      `server/links.ts drifted from NotePreview for ${JSON.stringify(c)}`,
    ).toBe(preview);
    expect(server, `unexpected resolution for ${JSON.stringify(c)}`).toBe(
      c.expected,
    );
  }
});

/* ------------------------------------------------------------------ *
 * Pure index builder
 * ------------------------------------------------------------------ */

const PROSE_FILES = [
  {
    path: "Alpha.md",
    content: [
      "# Alpha",
      "",
      "Leads to [[Beta|the beta note]] every time.",
      "",
      "Plain Beta in prose.",
      "",
      "```",
      "Beta in a fence",
      "```",
      "",
      "Inline `Beta` code stays literal.",
      "",
    ].join("\n"),
  },
  {
    path: "Beta.md",
    content: "# Beta\n\nBeta recurs in prose.\n",
  },
  {
    path: "Archive/Beta.md",
    content: "# Archived\n\nOlder copy.\n",
  },
  {
    path: "Gamma.md",
    content:
      "See [the beta note](Beta.md) and [site](https://example.com/Beta.md) and [top](#beta).\n",
  },
];

test("buildBacklinkIndex classifies linked and unlinked mentions outside code", () => {
  const index = buildBacklinkIndex(PROSE_FILES, ABSOLUTE);
  expect(index.get("Beta.md")).toEqual({
    linked: [
      {
        source: "Alpha.md",
        line: 3,
        context: "Leads to [[Beta|the beta note]] every time.",
      },
      {
        source: "Gamma.md",
        line: 1,
        context:
          "See [the beta note](Beta.md) and [site](https://example.com/Beta.md) and [top](#beta).",
      },
    ],
    unlinked: [
      { source: "Alpha.md", line: 5, context: "Plain Beta in prose." },
    ],
  });
  // Unlinked mentions are name-based: the nested duplicate basename shares
  // them, including the root note's own name text (its file alone is not a
  // source for itself).
  expect(index.get("Archive/Beta.md")).toEqual({
    linked: [],
    unlinked: [
      { source: "Alpha.md", line: 5, context: "Plain Beta in prose." },
      { source: "Beta.md", line: 1, context: "# Beta" },
      { source: "Beta.md", line: 3, context: "Beta recurs in prose." },
    ],
  });
  expect(index.get("Gamma.md")).toEqual({ linked: [], unlinked: [] });
});

test("a bare link with a duplicate basename stays unlinked in shortest mode", () => {
  const index = buildBacklinkIndex(PROSE_FILES, SHORT);
  expect(index.get("Beta.md")?.linked).toEqual([]);
  expect(index.get("Archive/Beta.md")?.linked).toEqual([]);
  // The unlinked prose mention is untouched by link-format ambiguity.
  expect(index.get("Beta.md")?.unlinked).toEqual([
    { source: "Alpha.md", line: 5, context: "Plain Beta in prose." },
  ]);
});

test("buildBacklinkIndex keys every file and stays pure", () => {
  const index = buildBacklinkIndex(PROSE_FILES, ABSOLUTE);
  expect([...index.keys()].sort()).toEqual(
    PROSE_FILES.map((f) => f.path).sort(),
  );
  const again = buildBacklinkIndex(PROSE_FILES, ABSOLUTE);
  expect([...again.entries()]).toEqual([...index.entries()]);
});

/* ------------------------------------------------------------------ *
 * GET /api/backlinks over a temp vault
 * ------------------------------------------------------------------ */

describe("GET /api/backlinks", () => {
  let dataRoot: string;
  let primary: string;
  let app: ReturnType<typeof createApp>;
  let server: Server;
  let base: string;

  beforeEach(async () => {
    await mkdir(SCRATCH, { recursive: true });
    dataRoot = await mkdtemp(join(SCRATCH, "agent-os-backlinks-"));
    primary = join(dataRoot, "workspace");
    await mkdir(join(primary, ".obsidian"), { recursive: true });
    await mkdir(join(primary, "Archive"), { recursive: true });
    await mkdir(join(primary, "node_modules"), { recursive: true });
    // The vault's own Obsidian settings: vault-root link format.
    await writeFile(
      join(primary, ".obsidian", "app.json"),
      JSON.stringify({ useMarkdownLinks: false, newLinkFormat: "absolute" }),
    );
    await writeFile(join(primary, "Beta.md"), "# Beta\n\nThe target note.\n");
    await writeFile(
      join(primary, "Alpha.md"),
      [
        "# Alpha",
        "",
        "Leads to [[Beta|the beta note]] every time.",
        "",
        "The nested copy [[Archive/Beta|archived beta]] stays distinct.",
        "",
      ].join("\n"),
    );
    await writeFile(
      join(primary, "Gamma.md"),
      "# Gamma\n\nBeta is mentioned here without a link.\n",
    );
    await writeFile(
      join(primary, "Archive", "Beta.md"),
      "# Archived\n\nOlder copy.\n",
    );
    // Excluded tree: the same exclusions as the note tree (workspace.ts:6-11).
    await writeFile(
      join(primary, "node_modules", "Sneaky.md"),
      "# Sneaky\n\n[[Beta|from node_modules]]\n",
    );
    app = createApp(dataRoot, { workspaceRoot: primary });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    // Storage init keeps running after close; let it settle before removal.
    await (app.locals.ready as Promise<unknown>).catch(() => {});
    await rm(dataRoot, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  });

  async function backlinks(
    query: string,
  ): Promise<{ status: number; data: BacklinksResult | { error: string } }> {
    const response = await fetch(base + "/api/backlinks" + query);
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : null };
  }

  test("returns linked and unlinked hits with 1-based lines", async () => {
    const beta = await backlinks("?path=Beta.md");
    expect(beta.status).toBe(200);
    expect(beta.data).toEqual({
      linked: [
        {
          source: "Alpha.md",
          line: 3,
          context: "Leads to [[Beta|the beta note]] every time.",
        },
      ],
      unlinked: [
        {
          source: "Gamma.md",
          line: 3,
          context: "Beta is mentioned here without a link.",
        },
      ],
    });

    const nested = await backlinks("?path=Archive%2FBeta.md");
    expect(nested.status).toBe(200);
    expect(nested.data).toEqual({
      linked: [
        {
          source: "Alpha.md",
          line: 5,
          context:
            "The nested copy [[Archive/Beta|archived beta]] stays distinct.",
        },
      ],
      unlinked: [
        // Name-based: the root note's own name text names "Beta" too.
        { source: "Beta.md", line: 1, context: "# Beta" },
        {
          source: "Gamma.md",
          line: 3,
          context: "Beta is mentioned here without a link.",
        },
      ],
    });
  });

  test("returns an empty result for an unknown path, not 404", async () => {
    const missing = await backlinks("?path=Nope.md");
    expect(missing.status).toBe(200);
    expect(missing.data).toEqual({ linked: [], unlinked: [] });
  });

  test("requires a path", async () => {
    const bare = await backlinks("");
    expect(bare.status).toBe(400);
  });
});
