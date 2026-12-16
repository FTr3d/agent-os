/**
 * Task 5: the rebuildable note index.
 *
 * The filesystem stays the only source of truth: the index is a cache keyed by
 * workspace-relative path, validated per entry by the file's change key
 * (device, inode, mode, size, mtime, ctime), and deletable at any moment. These
 * tests pin the entry contract (path, keys, links, relations, mtime), the
 * single-entry repair on change, the rebuild-identical guarantee for listings,
 * search and backlinks, and the cache's honest bounds.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { promises as fsp } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import {
  NoteIndex,
  invalidateWorkspaceNotes,
} from "../../domain/workspace/note-index.js";
import { buildBacklinkIndex } from "../../domain/workspace/links.js";
import type { LinkSettings } from "../../domain/workspace/links.js";
import { Store } from "../../domain/core/store.js";
import {
  WorkspaceFiles,
  WorkspaceRegistry,
  hashBytes,
} from "../../domain/workspace/files.js";
import type { NoteIndexEntry } from "../../domain/workspace/note-index.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

/** Shortest wikilinks: a unique basename resolves, a duplicate stays inert. */
const SETTINGS: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

let dataRoot: string;
let store: Store;
let root: string;

beforeEach(async () => {
  await fsp.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fsp.mkdtemp(join(SCRATCH, "agent-os-note-index-"));
  store = new Store(dataRoot);
  await store.init();
  root = store.workspaceRoot;

  await fsp.writeFile(
    join(root, "A.md"),
    [
      "---",
      "type: topic",
      "---",
      "# A",
      "",
      "Links to [[B]] and [[C]].",
      "",
    ].join("\n"),
  );
  await fsp.writeFile(join(root, "B.md"), "# B\n\nBack to [[A]].\n");
  await fsp.writeFile(join(root, "C.md"), "# C\n\nNothing here yet.\n");
  await fsp.writeFile(
    join(root, "Project.md"),
    [
      "---",
      "type: project",
      "tasks:",
      '  - "[[A]]"',
      '  - "[[Missing]]"',
      "---",
      "# Project",
      "",
    ].join("\n"),
  );
  await fsp.mkdir(join(root, "folder"), { recursive: true });
  await fsp.writeFile(join(root, "folder", "D.md"), "# D\n\nSee [[A]].\n");
  // Neither a hidden note nor a non-Markdown file is a note.
  await fsp.writeFile(join(root, ".hidden.md"), "# Hidden\n");
  await fsp.writeFile(join(root, "notes.txt"), "not a note\n");
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fsp.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const byPath = (entries: NoteIndexEntry[], path: string): NoteIndexEntry =>
  entries.find((entry) => entry.path === path)!;

describe("the entry contract", () => {
  test("read back path, frontmatter keys, outbound links and mtime per note", async () => {
    const a = await store.index.entry("A.md", SETTINGS);
    expect(a.path).toBe("A.md");
    expect(a.keys).toEqual(["type"]);
    expect(a.links).toEqual(["B.md", "C.md"]);
    expect(a.relations).toEqual({});
    expect(a.mtimeMs).toBe((await fsp.stat(join(root, "A.md"))).mtimeMs);
    expect(a.size).toBe((await fsp.stat(join(root, "A.md"))).size);

    const c = await store.index.entry("C.md", SETTINGS);
    expect(c.keys).toEqual([]);
    expect(c.links).toEqual([]);
    expect(c.relations).toEqual({});
  });

  test("lists every listed note once, with hidden and non-note files out", async () => {
    const entries = await store.index.entries(SETTINGS);
    expect(entries.map((entry) => entry.path)).toEqual([
      "A.md",
      "B.md",
      "C.md",
      "Project.md",
      "folder/D.md",
    ]);
  });

  test("a frontmatter list of wikilinks is a relation under its own key", async () => {
    const project = await store.index.entry("Project.md", SETTINGS);
    expect(project.keys).toEqual(["type", "tasks"]);
    // Per key, not flattened: the rollup traverses `tasks` and nothing else.
    expect(project.relations).toEqual({
      tasks: [
        { target: "A", path: "A.md", reason: "resolved" },
        { target: "Missing", path: null, reason: "missing" },
      ],
    });
    // The same links are still outbound links of the note.
    expect(project.links).toEqual(["A.md"]);
  });

  test("listing matches the filesystem tree and keeps the index shape", async () => {
    const list = await store.index.list();
    expect(list.map((entry) => entry.path).sort()).toEqual(
      ["A.md", "B.md", "C.md", "Project.md", "folder", "folder/D.md"].sort(),
    );
    expect(list.find((entry) => entry.path === "folder")?.kind).toBe("folder");
    expect(list.find((entry) => entry.path === "A.md")?.kind).toBe("file");
  });
});

describe("invalidation", () => {
  test("changing one file on disk repairs only that entry", async () => {
    const index = store.index;
    await index.entries(SETTINGS);
    const before = new Map(
      (await index.entries(SETTINGS)).map((entry) => [entry.path, entry]),
    );

    const spy = vi.spyOn(fsp, "readFile");
    spy.mockClear();
    await fsp.writeFile(
      join(root, "B.md"),
      "# B\n\nRewritten on disk; now [[C]] only, with more text.\n",
    );
    const after = await index.entries(SETTINGS);
    const reads = spy.mock.calls.map(([file]) => relative(root, String(file)));
    spy.mockRestore();

    // Exactly the changed note was re-read; the other entries came from the
    // cache, unchanged.
    expect(reads).toEqual(["B.md"]);
    expect(byPath(after, "A.md")).toEqual(before.get("A.md"));
    expect(byPath(after, "C.md")).toEqual(before.get("C.md"));
    expect(byPath(after, "Project.md")).toEqual(before.get("Project.md"));
    expect(byPath(after, "B.md").links).toEqual(["C.md"]);
    expect(byPath(after, "B.md").size).not.toBe(before.get("B.md")!.size);
  });

  test("deleting the index rebuilds an identical result", async () => {
    const warm = await store.index.entries(SETTINGS);
    const warmBacklinks = await store.index.backlinks(SETTINGS);
    store.index.clear();
    expect(await store.index.entries(SETTINGS)).toEqual(warm);
    expect(await store.index.backlinks(SETTINGS)).toEqual(warmBacklinks);

    // A second, brand-new index over the same store agrees too.
    const fresh = new NoteIndex(store);
    expect(await fresh.entries(SETTINGS)).toEqual(warm);
  });

  test("a hand-edited file is picked up on the next request, no restart", async () => {
    const before = await store.searchResult("sentinel");
    expect(before.hits).toEqual([]);

    await fsp.writeFile(
      join(root, "C.md"),
      "# C\n\nA sentinel appears here.\n",
    );

    const after = await store.searchResult("sentinel");
    expect(after.hits).toEqual([
      { path: "C.md", line: 3, snippet: "A sentinel appears here." },
    ]);
  });
});

describe("search and backlinks answer from the index", () => {
  test("a warm search does not re-read unchanged notes", async () => {
    const spy = vi.spyOn(fsp, "readFile");
    await store.searchResult("links");
    const cold = spy.mock.calls.length;
    expect(cold).toBeGreaterThan(0);

    spy.mockClear();
    const warm = await store.searchResult("links");
    expect(spy.mock.calls.length).toBe(0);
    expect(warm.hits).toEqual([
      { path: "A.md", line: 6, snippet: "Links to [[B]] and [[C]]." },
    ]);
    spy.mockRestore();
  });

  test("clearing the index between identical queries changes nothing", async () => {
    const first = await store.searchResult("links");
    store.index.clear();
    const second = await store.searchResult("links");
    // Same hits, same caps, same accounting: only the latency differs.
    expect(second).toEqual(first);

    const warm = await store.backlinkIndex(SETTINGS);
    store.index.clear();
    const cold = await store.backlinkIndex(SETTINGS);
    expect(cold).toEqual(warm);
  });

  test("backlinks are exactly the pure builder over the same notes", async () => {
    const files: { path: string; content: string | null }[] = [];
    for (const entry of await store.index.list()) {
      if (entry.kind !== "file") continue;
      files.push({
        path: entry.path,
        content: (await store.read(entry.path)).content,
      });
    }
    expect(await store.backlinkIndex(SETTINGS)).toEqual(
      buildBacklinkIndex(files, SETTINGS),
    );
  });

  test("search caps survive the move: limit, file size and honest warnings", async () => {
    await fsp.writeFile(
      join(root, "Huge.md"),
      "needle\n" + "x".repeat(1024 * 1024),
    );
    const result = await store.searchResult("needle", { limit: 200 });
    expect(result.caps).toEqual({
      hits: 200,
      files: 2000,
      fileBytes: 1024 * 1024,
      totalBytes: 16 * 1024 * 1024,
    });
    expect(result.truncated).toBe(true);
    expect(result.warnings).toContainEqual({
      path: "Huge.md",
      reason: "too-large",
    });
    expect(result.hits.every((hit) => hit.path !== "Huge.md")).toBe(true);

    await expect(
      store.searchResult("needle", { limit: 0 }),
    ).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      store.searchResult("needle", { limit: 201 }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("workspace scoping", () => {
  test("the same relative path in two workspaces is two entries", async () => {
    const otherRoot = join(dataRoot, "other");
    await fsp.mkdir(otherRoot, { recursive: true });
    await fsp.writeFile(join(otherRoot, "A.md"), "# A\n\nOnly [[B]].\n");
    await fsp.writeFile(join(otherRoot, "B.md"), "# B\n\nOther workspace.\n");
    const other = new Store(dataRoot, { workspaceRoot: otherRoot });

    expect((await store.index.entry("A.md", SETTINGS)).links).toEqual([
      "B.md",
      "C.md",
    ]);
    expect((await other.index.entry("A.md", SETTINGS)).links).toEqual(["B.md"]);
    expect((await store.index.list()).map((entry) => entry.path)).toContain(
      "folder",
    );
    expect((await other.index.list()).map((entry) => entry.path)).not.toContain(
      "folder",
    );
  });
});

/** Build a note body of exactly `length` UTF-8 bytes (ASCII fill). */
const padded = (prefix: string, length: number): string =>
  prefix + "x".repeat(Math.max(0, length - prefix.length));

describe("the cache bound is honest", () => {
  test("leaving the content budget never poisons a later query", async () => {
    // 17 notes of just over 1 MiB exceed the 16 MiB content budget. Search
    // is the cheap path through the cache: it loads and splits bytes but
    // does not build a Markdown tree, so the test stays fast.
    const bulk: string[] = [];
    for (let i = 0; i < 17; i++) {
      const path = `Bulk${String(i).padStart(2, "0")}.md`;
      await fsp.writeFile(
        join(root, path),
        padded(`needle ${i}\n`, 1024 * 1024),
      );
      bulk.push(path);
    }
    const firstBatch = new Set(bulk.slice(0, 15));
    const secondBatch = new Set(bulk.slice(15));
    const first = await store.searchResult("needle", {
      authorize: (path) => firstBatch.has(path),
    });
    expect(first.hits).toHaveLength(15);
    expect(first.warnings).toEqual([]);

    // A second query loads the remaining two notes, pushing the cached
    // bytes past the budget and evicting the first batch.
    const second = await store.searchResult("needle", {
      authorize: (path) => secondBatch.has(path),
    });
    expect(second.hits).toHaveLength(2);

    // Repeating the first query must return exactly the first answer.
    // Before the fix the evicted entries were stat-only tombstones that a
    // later lookup accepted as valid, so their hits and links vanished.
    const again = await store.searchResult("needle", {
      authorize: (path) => firstBatch.has(path),
    });
    expect(again).toEqual(first);
  }, 60_000);

  test("an oversized note is never read, retained, or used for backlinks", async () => {
    // Larger than the content budget and far larger than the search ceiling.
    await fsp.writeFile(
      join(root, "Huge.md"),
      padded("---\ntype: huge\n---\n# Huge\n\n[[C]]\n", 17 * 1024 * 1024),
    );

    const entries = await store.index.entries(SETTINGS);
    const huge = byPath(entries, "Huge.md");
    expect(huge.keys).toEqual([]);
    expect(huge.links).toEqual([]);

    const small = ["A.md", "B.md", "C.md", "Project.md", "folder/D.md"];
    const smallBytes = (
      await Promise.all(
        small.map(async (path) => (await fsp.stat(join(root, path))).size),
      )
    ).reduce((total, size) => total + size, 0);
    const cache = store.index as unknown as { cachedBytes: number };
    expect(cache.cachedBytes).toBe(smallBytes);

    // Backlinks honour the same file ceiling as search: the huge note's
    // [[C]] is too large to be read, not silently scanned and retained.
    const backlinks = await store.index.backlinks(SETTINGS);
    expect(
      backlinks.get("C.md")!.linked.map((hit) => hit.source),
    ).not.toContain("Huge.md");
  }, 120_000);
});

describe("change detection", () => {
  test("a same-size edit with a preserved mtime is picked up", async () => {
    const file = join(root, "C.md");
    const fixed = new Date("2024-01-01T00:00:00.000Z");
    const before = `# C\n\n${"x".repeat(32)}\n`;
    const after = `# C\n\n[[A]]${"y".repeat(27)}\n`;
    expect(Buffer.byteLength(after)).toBe(Buffer.byteLength(before));

    await fsp.writeFile(file, before);
    await fsp.utimes(file, fixed, fixed);
    const statBefore = await fsp.stat(file);
    expect((await store.index.entry("C.md", SETTINGS)).links).toEqual([]);

    // `cp -p` / `rsync -a` / `tar -x` restore mtime and size; only ctime and
    // filesystem identity can tell that the bytes changed.
    await fsp.writeFile(file, after);
    await fsp.utimes(file, fixed, fixed);
    const statAfter = await fsp.stat(file);
    expect(statAfter.ino).toBe(statBefore.ino);
    expect(statAfter.size).toBe(statBefore.size);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);

    expect((await store.index.entry("C.md", SETTINGS)).links).toEqual(["A.md"]);
  });

  test("concurrent cold loads read and account one revision once", async () => {
    const size = (await fsp.stat(join(root, "A.md"))).size;
    const spy = vi.spyOn(fsp, "readFile");
    await Promise.all(
      Array.from({ length: 8 }, () => store.index.entry("A.md", SETTINGS)),
    );
    const reads = spy.mock.calls.filter(([file]) =>
      String(file).endsWith("A.md"),
    ).length;
    spy.mockRestore();

    // One read for the burst, one accounting entry: `cachedBytes` cannot
    // drift upward (or double-subtract into a negative, eviction-disabling
    // number) when callers race on a cold path.
    expect(reads).toBe(1);
    const cache = store.index as unknown as { cachedBytes: number };
    expect(cache.cachedBytes).toBe(size);
  });
});

describe("writes outside Store", () => {
  test("a protected file write invalidates the affected note", async () => {
    const registry = new WorkspaceRegistry(dataRoot, {});
    await registry.init({
      id: "default",
      name: "Default",
      root,
      excludes: [],
      dailyPattern: "",
    });
    const files = new WorkspaceFiles(registry);
    expect((await store.index.entry("C.md", SETTINGS)).links).toEqual([]);

    const spy = vi.spyOn(store.index, "invalidate");
    const old = await fsp.readFile(join(root, "C.md"));
    await files.write(
      "default",
      "C.md",
      Buffer.from("# C\n\nNow [[A]] is here.\n"),
      hashBytes(old),
    );
    expect(spy).toHaveBeenCalledWith("C.md");
    spy.mockRestore();

    expect((await store.index.entry("C.md", SETTINGS)).links).toEqual(["A.md"]);
  });

  test("out-of-band invalidation reaches only the matching workspace root", async () => {
    const otherRoot = join(dataRoot, "other");
    await fsp.mkdir(otherRoot, { recursive: true });
    await fsp.writeFile(join(otherRoot, "A.md"), "# A\n\nOther.\n");
    const other = new Store(dataRoot, { workspaceRoot: otherRoot });
    await store.index.entry("A.md", SETTINGS);
    await other.index.entry("A.md", SETTINGS);

    const mine = vi.spyOn(store.index, "invalidate");
    const theirs = vi.spyOn(other.index, "invalidate");
    invalidateWorkspaceNotes(root, "A.md");
    expect(mine).toHaveBeenCalledWith("A.md");
    expect(theirs).not.toHaveBeenCalled();
  });
});

describe("listing and relation honesty", () => {
  test("a listing propagates an unreadable subtree instead of dropping it", async () => {
    await fsp.mkdir(join(root, "locked"), { recursive: true });
    await fsp.writeFile(join(root, "locked", "Inner.md"), "# Inner\n");
    const realOpendir = fsp.opendir.bind(fsp) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    const spy = vi.spyOn(fsp, "opendir").mockImplementation(((
      path: unknown,
      ...rest: unknown[]
    ) => {
      if (String(path).endsWith("/locked")) {
        const error = new Error(
          "EACCES: permission denied",
        ) as NodeJS.ErrnoException;
        error.code = "EACCES";
        return Promise.reject(error);
      }
      return realOpendir(path, ...rest);
    }) as unknown as typeof fsp.opendir);

    // The note tree is the caller's view of the vault: an unreadable folder
    // is an error, never a silently shorter tree.
    await expect(store.index.list()).rejects.toMatchObject({ code: "EACCES" });
    // Search keeps its bounded contract: the same subtree becomes a warning.
    const search = await store.searchResult("inner");
    expect(search.warnings).toContainEqual({
      path: "locked",
      reason: "unreadable",
    });
    expect(search.hits).toEqual([]);
    spy.mockRestore();
  });

  test("an unquoted frontmatter wikilink is still a relation", async () => {
    await fsp.writeFile(
      join(root, "Unquoted.md"),
      [
        "---",
        "type: topic",
        "relates:",
        "  - [[A]]",
        "  - [[Missing]]",
        "---",
        "# Unquoted",
        "",
      ].join("\n"),
    );
    const entry = await store.index.entry("Unquoted.md", SETTINGS);
    expect(entry.keys).toEqual(["type", "relates"]);
    expect(entry.relations).toEqual({
      relates: [
        { target: "A", path: "A.md", reason: "resolved" },
        { target: "Missing", path: null, reason: "missing" },
      ],
    });
  });
});
