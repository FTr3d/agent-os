import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import type { Server } from "node:http";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createApp } from "../../domain/app.js";
import { WorkspaceTransfer } from "../../domain/workspace/workspace-transfer.js";
import type {
  Entry,
  Note,
  NoteSearchResult,
  WorkspaceExportResult,
  WorkspaceImportResult,
} from "../../shared/types.js";

// Portable by default; this runtime sets TMPDIR to the agent scratch area.
const SCRATCH = process.env.TMPDIR ?? tmpdir();

let dataRoot: string;
let primary: string;
let secondary: string;
let server: Server;
let app: ReturnType<typeof createApp>;
let base: string;

beforeEach(async () => {
  await mkdir(SCRATCH, { recursive: true });
  dataRoot = await mkdtemp(join(SCRATCH, "agent-os-workspace-notes-"));
  primary = join(dataRoot, "workspace");
  secondary = join(dataRoot, "vault-b");
  await mkdir(primary, { recursive: true });
  await mkdir(secondary, { recursive: true });
  seedReviewedPolicySync(dataRoot);
  app = createApp(dataRoot, { workspaceRoot: primary });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await app.locals.ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

async function call(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<{ status: number; data: any }> {
  const response = await fetch(base + "/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

async function registerSecondary(): Promise<void> {
  const created = await call("/workspaces", "POST", {
    id: "vault-b",
    name: "Vault B",
    path: secondary,
  });
  expect(created.status).toBe(201);
}

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function writeVault(root: string): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const add = async (path: string, bytes: Buffer) => {
    await mkdir(join(root, path, ".."), { recursive: true });
    await writeFile(join(root, path), bytes);
    files.set(path, bytes);
  };
  await mkdir(join(root, "notes"), { recursive: true });
  await mkdir(join(root, "attachments"), { recursive: true });
  await mkdir(join(root, "empty folder"), { recursive: true });
  await mkdir(join(root, ".obsidian"), { recursive: true });
  await add(
    "notes/alpha.md",
    Buffer.from(
      "---\r\ntype: topic\r\nunknown key: kept  \r\n---\r\n# Alpha\r\n\r\nCRLF body.  \r\n",
      "utf8",
    ),
  );
  await add("notes/beta.md", Buffer.from("# Beta\n\nPlain note.\n", "utf8"));
  await add(
    "notes/Ünïcode 空間.md",
    Buffer.from("# Unicode path\n\nBytes survive.\n", "utf8"),
  );
  await add(
    "attachments/diagram.png",
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10, 0x0a]),
  );
  await add(".obsidian/app.json", Buffer.from('{"legacyEditor":false}\n'));
  await mkdir(join(root, "repo", ".git"), { recursive: true });
  await writeFile(join(root, "repo", ".git", "config"), "[core]\n");
  return files;
}

test("a workspace-scoped file read never returns another workspace's same-named note", async () => {
  await registerSecondary();
  await writeFile(join(primary, "Same.md"), "# canonical A\n");
  await writeFile(join(secondary, "Same.md"), "# workspace B\n");
  await writeFile(join(primary, "OnlyA.md"), "# only A\n");
  await writeFile(join(secondary, "OnlyB.md"), "# only B\n");

  const scoped = await call("/file?path=Same.md&workspace=vault-b");
  expect(scoped.status).toBe(200);
  expect((scoped.data as Note).content).toBe("# workspace B\n");

  const canonical = await call("/file?path=Same.md");
  expect(canonical.status).toBe(200);
  expect((canonical.data as Note).content).toBe("# canonical A\n");

  const bTree = await call("/files?workspace=vault-b");
  expect(bTree.status).toBe(200);
  const paths = (bTree.data as Entry[]).map((entry) => entry.path);
  expect(paths).toContain("Same.md");
  expect(paths).toContain("OnlyB.md");
  expect(paths).not.toContain("OnlyA.md");

  const aTree = await call("/files");
  expect((aTree.data as Entry[]).map((entry) => entry.path)).not.toContain(
    "OnlyB.md",
  );
});

test("with no workspaces.json the default workspace is the canonical root", async () => {
  const bytes = Buffer.from(
    "---\r\nunknown: kept  \r\n---\r\n# Default\r\n\r\nsentinel-default\r\n",
    "utf8",
  );
  await mkdir(join(primary, "Notes"), { recursive: true });
  await writeFile(join(primary, "Notes/Default.md"), bytes);

  const tree = await call("/files");
  expect(tree.status).toBe(200);
  expect((tree.data as Entry[]).map((entry) => entry.path)).toEqual([
    "Notes",
    "Notes/Default.md",
  ]);

  const read = await call("/file?path=Notes%2FDefault.md");
  expect(read.status).toBe(200);
  expect(Buffer.from((read.data as Note).content, "utf8").equals(bytes)).toBe(
    true,
  );

  const search = await call("/search/notes?q=sentinel-default");
  expect(search.status).toBe(200);
  expect((search.data as NoteSearchResult).hits.map((hit) => hit.path)).toEqual(
    ["Notes/Default.md"],
  );

  // Naming the default workspace explicitly resolves to the same store.
  const named = await call(
    "/file?path=Notes%2FDefault.md&workspace=x-canonical",
  );
  expect(named.status).toBe(200);
  expect((named.data as Note).content).toBe((read.data as Note).content);

  // A named workspace that does not exist is an error, never a silent
  // fallback to the canonical root.
  const missing = await call("/file?path=Notes%2FDefault.md&workspace=missing");
  expect(missing.status).toBe(404);

  let registryExists = true;
  try {
    await lstat(join(dataRoot, "state", "workspaces.json"));
  } catch {
    registryExists = false;
  }
  expect(registryExists).toBe(false);
});

test("two workspaces cannot see each other's notes", async () => {
  await registerSecondary();
  await writeFile(join(primary, "PrivateA.md"), "# private A\n");
  await writeFile(join(secondary, "PrivateB.md"), "# private B\n");

  expect((await call("/file?path=PrivateA.md&workspace=vault-b")).status).toBe(
    404,
  );
  expect((await call("/file?path=PrivateB.md")).status).toBe(404);

  const b = await call("/file?path=PrivateB.md&workspace=vault-b");
  expect(b.status).toBe(200);
  expect((b.data as Note).content).toBe("# private B\n");

  // Traversal cannot climb out of the named workspace into the canonical one.
  const escaped = await call(
    "/file?path=..%2Fworkspace%2FPrivateA.md&workspace=vault-b",
  );
  expect(escaped.status).toBe(400);
});

test("a scoped save writes only the named workspace, with its own revision", async () => {
  await registerSecondary();
  // Registration seeds the same reviewed empty-include policy the canonical
  // workspace offers on first run: the recovery UI only loads the canonical
  // workspace, so a scoped workspace has no out-of-band review step.
  const policy = await call("/workspaces/vault-b/recovery/policy");
  expect(policy.status).toBe(200);
  expect(policy.data.reviewed).toBe(true);
  expect(policy.data.reviewRequired).toBe(false);
  expect(policy.data.includes).toEqual([]);
  await writeFile(join(primary, "Same.md"), "# canonical A\n");
  await writeFile(join(secondary, "Same.md"), "# workspace B\n");

  const read = await call("/file?path=Same.md&workspace=vault-b");
  expect(read.status).toBe(200);
  const bNote = read.data as Note;

  const saved = await call("/file", "PUT", {
    path: "Same.md",
    revision: bNote.revision,
    content: "# B saved\n",
    workspace: "vault-b",
  });
  expect(saved.status).toBe(200);
  expect((saved.data as Note).content).toBe("# B saved\n");

  const reread = await call("/file?path=Same.md&workspace=vault-b");
  expect((reread.data as Note).content).toBe("# B saved\n");
  const canonical = await call("/file?path=Same.md");
  expect((canonical.data as Note).content).toBe("# canonical A\n");

  // A revision token from the old read is stale for the workspace.
  const stale = await call("/file", "PUT", {
    path: "Same.md",
    revision: bNote.revision,
    content: "# conflict\n",
    workspace: "vault-b",
  });
  expect(stale.status).toBe(409);
  expect(
    (await call("/file?path=Same.md&workspace=vault-b")).data.content,
  ).toBe("# B saved\n");
});

test("import copies a real vault byte-for-byte and it appears in the tree", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "real-vault");
  await mkdir(vault, { recursive: true });
  const source = await writeVault(vault);

  const imported = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(imported.status).toBe(201);
  const result = imported.data as WorkspaceImportResult;
  expect(result.written).toEqual(
    expect.arrayContaining([
      "notes/alpha.md",
      "notes/beta.md",
      "notes/Ünïcode 空間.md",
      "attachments/diagram.png",
      ".obsidian/app.json",
    ]),
  );
  expect(result.skipped.map((entry) => entry.path)).toContain("repo/.git");
  expect(result.refused).toEqual([]);

  for (const [path, bytes] of source) {
    const copied = await readFile(join(secondary, path));
    expect(sha(copied), path).toBe(sha(bytes));
  }
  // Empty directories are part of structure fidelity.
  expect((await lstat(join(secondary, "empty folder"))).isDirectory()).toBe(
    true,
  );

  const tree = await call("/files?workspace=vault-b");
  expect(tree.status).toBe(200);
  const paths = (tree.data as Entry[]).map((entry) => entry.path);
  expect(paths).toContain("notes");
  expect(paths).toContain("notes/alpha.md");
  expect(paths).toContain("notes/Ünïcode 空間.md");

  const opened = await call("/file?path=notes%2Falpha.md&workspace=vault-b");
  expect(opened.status).toBe(200);
  expect((opened.data as Note).content).toBe(
    source.get("notes/alpha.md")!.toString("utf8"),
  );

  // Non-Markdown attachments are served by the general file API.
  const attachment = await fetch(
    base + "/api/workspaces/vault-b/file?path=attachments%2Fdiagram.png",
  );
  expect(attachment.status).toBe(200);
  expect(
    Buffer.from(await attachment.arrayBuffer()).equals(
      source.get("attachments/diagram.png")!,
    ),
  ).toBe(true);

  // Import never crosses into `.git` metadata on disk.
  let gitCopied = true;
  try {
    await lstat(join(secondary, "repo", ".git"));
  } catch {
    gitCopied = false;
  }
  expect(gitCopied).toBe(false);
});

test("import refuses sources that escape or contain symlinks", async () => {
  await registerSecondary();
  expect(
    (
      await call("/workspaces/vault-b/import", "POST", {
        path: "relative/folder",
      })
    ).status,
  ).toBe(400);

  await writeFile(join(dataRoot, "outside.txt"), "outside\n");
  const vault = join(dataRoot, "linked-vault");
  await mkdir(vault, { recursive: true });
  await symlink(join(dataRoot, "outside.txt"), join(vault, "escape.txt"));
  const refused = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(refused.status).toBe(400);
  expect(String(refused.data.error)).toMatch(/symlink/i);
  // Preflight refused before copying anything.
  let copied = true;
  try {
    await lstat(join(secondary, "escape.txt"));
  } catch {
    copied = false;
  }
  expect(copied).toBe(false);
});

test("export round-trips bytes and refuses a destination edited since import", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "real-vault");
  await mkdir(vault, { recursive: true });
  const source = await writeVault(vault);
  expect(
    (await call("/workspaces/vault-b/import", "POST", { path: vault })).status,
  ).toBe(201);

  // The app-side edit that must reach Obsidian.
  const appEdit = Buffer.from(
    "# Alpha\r\n\r\nEdited inside Agent OS.\r\n",
    "utf8",
  );
  await writeFile(join(secondary, "notes/alpha.md"), appEdit);
  await writeFile(join(secondary, "notes/new.md"), "# Brand new\n");

  const exported = await call("/workspaces/vault-b/export", "POST", {
    path: vault,
  });
  expect(exported.status).toBe(200);
  const result = exported.data as WorkspaceExportResult;
  expect(result.written).toEqual(
    expect.arrayContaining(["notes/alpha.md", "notes/new.md"]),
  );
  expect(await readFile(join(vault, "notes/alpha.md"))).toEqual(appEdit);
  expect(await readFile(join(vault, "notes/new.md"))).toEqual(
    Buffer.from("# Brand new\n"),
  );
  // Untouched files round-trip byte-for-byte, attachments included.
  expect(sha(await readFile(join(vault, "notes/beta.md")))).toBe(
    sha(source.get("notes/beta.md")!),
  );
  expect(sha(await readFile(join(vault, "attachments/diagram.png")))).toBe(
    sha(source.get("attachments/diagram.png")!),
  );

  // Now the Obsidian side edits the same note; export must not overwrite it.
  const obsidianEdit = Buffer.from("# Alpha\n\nEdited in Obsidian.\n");
  await writeFile(join(vault, "notes/alpha.md"), obsidianEdit);
  await writeFile(
    join(secondary, "notes/alpha.md"),
    Buffer.from("# Alpha\n\nSecond app edit.\n"),
  );

  const refused = await call("/workspaces/vault-b/export", "POST", {
    path: vault,
  });
  expect(refused.status).toBe(200);
  const refusedResult = refused.data as WorkspaceExportResult;
  expect(refusedResult.refused).toEqual(
    expect.arrayContaining([
      { path: "notes/alpha.md", reason: "changed-since-import" },
    ]),
  );
  expect(await readFile(join(vault, "notes/alpha.md"))).toEqual(obsidianEdit);
});

test("an unscoped trash/restore never touches another workspace's identical note", async () => {
  await registerSecondary();
  const bytes = Buffer.from("# Identical bytes\n", "utf8");
  await writeFile(join(primary, "Same.md"), bytes);
  await writeFile(join(secondary, "Same.md"), bytes);

  const bNote = (await call("/file?path=Same.md&workspace=vault-b"))
    .data as Note;
  const trashed = await call("/trash", "POST", {
    path: "Same.md",
    revision: bNote.revision,
    workspace: "vault-b",
  });
  expect(trashed.status).toBe(201);
  expect(trashed.data.workspaceId).toBe("vault-b");

  // Trashing B's copy leaves canonical A's identical file alone.
  expect((await call("/file?path=Same.md")).data.content).toBe(
    bytes.toString("utf8"),
  );
  let bExists = true;
  try {
    await lstat(join(secondary, "Same.md"));
  } catch {
    bExists = false;
  }
  expect(bExists).toBe(false);

  // The unscoped trash view and restore only see canonical records.
  expect((await call("/trash")).data).toEqual([]);
  const scopedTrash = await call("/trash?workspace=vault-b");
  expect(scopedTrash.data.map((item: { id: string }) => item.id)).toEqual([
    trashed.data.id,
  ]);
  const refusedRestore = await call("/restore", "POST", {
    id: trashed.data.id,
  });
  expect(refusedRestore.status).toBe(409);
  expect(String(refusedRestore.data.error)).toMatch(/another workspace/);
  expect((await call("/file?path=Same.md")).data.content).toBe(
    bytes.toString("utf8"),
  );

  // Scoped restore is the only path that re-creates B's note.
  const restored = await call("/restore", "POST", {
    id: trashed.data.id,
    workspace: "vault-b",
  });
  expect(restored.status).toBe(200);
  expect((restored.data as Note).content).toBe(bytes.toString("utf8"));
  expect(
    (await call("/file?path=Same.md&workspace=vault-b")).data.content,
  ).toBe(bytes.toString("utf8"));
});

test("export reports a vault-side delete instead of recreating the file", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "delete-vault");
  await mkdir(join(vault, "notes"), { recursive: true });
  await writeFile(join(vault, "notes/alpha.md"), "# Alpha\n");
  await writeFile(join(vault, "notes/beta.md"), "# Beta\n");
  expect(
    (await call("/workspaces/vault-b/import", "POST", { path: vault })).status,
  ).toBe(201);

  await rm(join(vault, "notes/beta.md"));
  const exported = await call("/workspaces/vault-b/export", "POST", {
    path: vault,
  });
  expect(exported.status).toBe(200);
  const result = exported.data as WorkspaceExportResult;
  expect(result.skipped).toEqual(
    expect.arrayContaining([
      { path: "notes/beta.md", reason: "deleted-in-vault" },
    ]),
  );
  expect(result.written).not.toContain("notes/beta.md");

  let recreated = true;
  try {
    await lstat(join(vault, "notes/beta.md"));
  } catch {
    recreated = false;
  }
  expect(recreated).toBe(false);
  // The workspace copy is untouched and stays the source of truth for B.
  expect(await readFile(join(secondary, "notes/beta.md"), "utf8")).toBe(
    "# Beta\n",
  );
});

test("export refuses a vault edit made after the destination check", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "race-vault");
  await mkdir(join(vault, "notes"), { recursive: true });
  await writeFile(join(vault, "notes/alpha.md"), "# Race baseline\n");
  expect(
    (await call("/workspaces/vault-b/import", "POST", { path: vault })).status,
  ).toBe(201);
  await writeFile(join(secondary, "notes/alpha.md"), "# App edit\n");

  const raceEdit = Buffer.from("# Obsidian mid-export\n", "utf8");
  const destination = join(vault, "notes", "alpha.md");
  let injected = false;
  const transfer = new WorkspaceTransfer(dataRoot, app.locals.workspaces, {
    hooks: {
      beforeExportRename: async (path) => {
        if (!injected && path === destination) {
          injected = true;
          await writeFile(path, raceEdit);
        }
      },
    },
  });
  const result = await transfer.exportWorkspace("vault-b", { path: vault });
  expect(injected).toBe(true);
  expect(result.refused).toEqual(
    expect.arrayContaining([
      { path: "notes/alpha.md", reason: "changed-since-import" },
    ]),
  );
  expect(result.written).not.toContain("notes/alpha.md");
  expect(await readFile(destination)).toEqual(raceEdit);
});

test("one unrepresentable filename is skipped, not an import abort", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "bad-name-vault");
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, "Meeting 10:30.md"), "# Colon\n");
  await writeFile(join(vault, "ok.md"), "# Fine\n");

  const imported = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(imported.status).toBe(201);
  const result = imported.data as WorkspaceImportResult;
  expect(result.written).toEqual(["ok.md"]);
  expect(result.skipped).toEqual(
    expect.arrayContaining([
      { path: "Meeting 10:30.md", reason: "invalid-path" },
    ]),
  );
  expect(await readFile(join(secondary, "ok.md"), "utf8")).toBe("# Fine\n");
  let copied = true;
  try {
    await lstat(join(secondary, "Meeting 10:30.md"));
  } catch {
    copied = false;
  }
  expect(copied).toBe(false);
});

test("a source root named .git is skipped like nested metadata", async () => {
  await registerSecondary();
  const gitRoot = join(dataRoot, "checkout", ".git");
  await mkdir(gitRoot, { recursive: true });
  await writeFile(join(gitRoot, "config"), "[core]\n");

  const imported = await call("/workspaces/vault-b/import", "POST", {
    path: gitRoot,
  });
  expect(imported.status).toBe(201);
  const result = imported.data as WorkspaceImportResult;
  expect(result.written).toEqual([]);
  expect(result.skipped).toEqual([{ path: ".", reason: "git-metadata" }]);
  let copied = true;
  try {
    await lstat(join(secondary, "config"));
  } catch {
    copied = false;
  }
  expect(copied).toBe(false);
});

test("a corrupt manifest record fails only its own workspace", async () => {
  await registerSecondary();
  const manifestFile = join(dataRoot, "state", "workspace-imports.json");
  const brokenRecord = { importedAt: 7, sources: "not-a-list", files: [] };
  await mkdir(join(dataRoot, "state"), { recursive: true });
  await writeFile(
    manifestFile,
    JSON.stringify({
      version: 1,
      workspaces: { "other-workspace": brokenRecord },
    }),
  );

  const vault = join(dataRoot, "manifest-vault");
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, "ok.md"), "# Fine\n");
  const imported = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(imported.status).toBe(201);
  const stored = JSON.parse(await readFile(manifestFile, "utf8"));
  // The unparsable record is preserved byte-shape for its owner to repair.
  expect(stored.workspaces["other-workspace"]).toEqual(brokenRecord);
  expect(stored.workspaces["vault-b"]).toBeDefined();

  stored.workspaces["vault-b"] = { importedAt: 7 };
  await writeFile(manifestFile, JSON.stringify(stored));
  const broken = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(broken.status).toBe(503);
  expect(String(broken.data.error)).toContain(manifestFile);
  expect(String(broken.data.error)).toContain("vault-b");
});

test("a syntactically corrupt manifest names the file and workspace", async () => {
  await registerSecondary();
  const manifestFile = join(dataRoot, "state", "workspace-imports.json");
  await mkdir(join(dataRoot, "state"), { recursive: true });
  await writeFile(manifestFile, "{ this is not json");

  const vault = join(dataRoot, "manifest-vault");
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, "ok.md"), "# Fine\n");
  const imported = await call("/workspaces/vault-b/import", "POST", {
    path: vault,
  });
  expect(imported.status).toBe(503);
  expect(String(imported.data.error)).toContain(manifestFile);
  expect(String(imported.data.error)).toContain("vault-b");
});

test("Git metadata descendants cannot become workspace or transfer roots", async () => {
  await registerSecondary();
  const path = join(dataRoot, "checkout", ".git", "objects");
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "private.md"), "metadata");
  expect((await call("/workspaces", "POST", { path })).status).toBe(400);
  const imported = await call("/workspaces/vault-b/import", "POST", { path });
  expect(imported.status).toBe(201);
  expect(imported.data.skipped).toContainEqual({
    path: ".",
    reason: "git-metadata",
  });
  expect(
    (await call("/workspaces/vault-b/export", "POST", { path })).status,
  ).toBe(400);
});

test("export stops if a destination parent becomes a symlink during copying", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "export-vault");
  const outside = join(dataRoot, "other-folder");
  await mkdir(vault);
  await mkdir(outside);
  await mkdir(join(secondary, "notes"));
  await writeFile(join(secondary, "notes", "entry.md"), "content");
  const transfer = new WorkspaceTransfer(dataRoot, app.locals.workspaces, {
    hooks: {
      beforeExportRename: async () => {
        await rename(join(vault, "notes"), join(vault, "old"));
        await symlink(outside, join(vault, "notes"));
      },
    },
  });
  await expect(
    transfer.exportWorkspace("vault-b", { path: vault }),
  ).rejects.toThrow(/symlink/i);
  if (process.platform === "linux") {
    expect(await readdir(join(vault, "old"))).toEqual([]);
  }
  await expect(lstat(join(outside, "entry.md"))).rejects.toMatchObject({
    code: "ENOENT",
  });
});

test("import preserves a destination created during copying", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "import-vault");
  await mkdir(vault);
  await writeFile(join(vault, "entry.md"), "source");
  const transfer = new WorkspaceTransfer(dataRoot, app.locals.workspaces, {
    hooks: {
      beforeImportPublish: async (path) => {
        await writeFile(path, "concurrent edit");
      },
    },
  });
  const result = await transfer.importWorkspace("vault-b", { path: vault });
  expect(result.refused).toContainEqual({
    path: "entry.md",
    reason: "destination-exists",
  });
  expect(await readFile(join(secondary, "entry.md"), "utf8")).toBe(
    "concurrent edit",
  );
});

test("host directory requests require an allowed root before any lookup", async () => {
  await registerSecondary();
  for (const route of [
    "/workspaces",
    "/workspaces/vault-b/import",
    "/workspaces/vault-b/export",
  ]) {
    for (const path of [
      dataRoot + "-sibling",
      join(dataRoot, "..", "unapproved"),
    ]) {
      expect((await call(route, "POST", { path })).status).toBe(403);
    }
  }
});

test("a prefixed import never fakes a vault-side delete for its destination path", async () => {
  await registerSecondary();
  const vault = join(dataRoot, "prefixed-vault");
  await mkdir(vault, { recursive: true });
  await writeFile(join(vault, "a.md"), "# Alpha\n");
  expect(
    (
      await call("/workspaces/vault-b/import", "POST", {
        path: vault,
        target: "Imported",
      })
    ).status,
  ).toBe(201);
  // Exporting back to the source folder must not read the import's own
  // destination path as a file the vault deleted.
  const exported = await call("/workspaces/vault-b/export", "POST", {
    path: vault,
  });
  expect(exported.status).toBe(200);
  const result = exported.data as WorkspaceExportResult;
  expect(result.skipped).not.toContainEqual({
    path: "Imported/a.md",
    reason: "deleted-in-vault",
  });
  expect(result.written).toContain("Imported/a.md");
});

test("exports track edits and deletions independently for each destination", async () => {
  await registerSecondary();
  const original = join(dataRoot, "original");
  const backup = join(dataRoot, "backup");
  await mkdir(original);
  await mkdir(backup);
  await writeFile(join(original, "a.md"), "first");
  expect(
    (await call("/workspaces/vault-b/import", "POST", { path: original }))
      .status,
  ).toBe(201);
  const exportTo = (path: string) =>
    call("/workspaces/vault-b/export", "POST", { path });
  expect((await exportTo(backup)).data.written).toContain("a.md");
  await writeFile(join(secondary, "a.md"), "second");
  expect((await exportTo(backup)).data.written).toContain("a.md");
  await rm(join(backup, "a.md"));
  expect((await exportTo(original)).data.written).toContain("a.md");
  expect((await exportTo(backup)).data.skipped).toContainEqual({
    path: "a.md",
    reason: "deleted-in-vault",
  });
});
