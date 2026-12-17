import { pinParent, withParent } from "./pinned-path.js";
import { constants, promises as fs } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";
import type {
  WorkspaceExportRefusal,
  WorkspaceExportResult,
  WorkspaceImportRefusal,
  WorkspaceImportResult,
  WorkspaceTransferSkip,
} from "../../shared/types.js";
import {
  ApiError,
  assertNoGitMetadata,
  gitMetadataReason,
  resolveContained,
  validateWorkspacePath,
  type WorkspaceRegistry,
} from "./files.js";
import {
  canonicalForCompare,
  defaultHistoryRoot,
  pathOverlaps,
} from "./workspace.js";
import { invalidateWorkspaceNotes } from "./note-index.js";

const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const MAX_TRANSFER_ENTRIES = 100_000;
const COPY_CHUNK = 1024 * 1024;

type TransferEntry = {
  path: string;
  kind: "file" | "directory";
};

type ImportRecord = {
  importedAt: string;
  /** Absolute source folders this workspace was imported from. */
  sources: string[];
  /** Legacy workspace-wide hashes. Only known sources inherit these. */
  byFolder?: Record<string, Record<string, string>>;
  files: Record<string, string>;
};

type ImportManifest = {
  version: 1;
  /**
   * Raw records. Shape is validated only for the workspace an operation needs,
   * so one corrupt record cannot disable every workspace.
   */
  workspaces: Record<string, unknown>;
};

/**
 * Deterministic test seam for the non-destructive export window: runs after
 * the source has been copied to its temp file and immediately before the
 * destination is re-hashed. Production callers never pass it.
 */
type WorkspaceTransferHooks = {
  beforeImportPublish?: (destination: string) => Promise<void>;
  beforeExportRename?: (destination: string) => Promise<void>;
};

function emptyManifest(): ImportManifest {
  return { version: 1, workspaces: {} };
}

function isImportRecord(value: unknown): value is ImportRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Partial<ImportRecord>;
  return (
    typeof record.importedAt === "string" &&
    Array.isArray(record.sources) &&
    record.sources.every((source) => typeof source === "string") &&
    (record.byFolder === undefined ||
      (record.byFolder !== null &&
        typeof record.byFolder === "object" &&
        !Array.isArray(record.byFolder) &&
        Object.values(record.byFolder).every(
          (files) =>
            files &&
            typeof files === "object" &&
            !Array.isArray(files) &&
            Object.values(files).every((hash) => typeof hash === "string"),
        ))) &&
    !!record.files &&
    typeof record.files === "object" &&
    !Array.isArray(record.files) &&
    Object.values(record.files).every((hash) => typeof hash === "string")
  );
}

function folderHashes(record: ImportRecord, folder: string) {
  // A deletion only has meaning in a folder that previously held the file.
  record.byFolder ??= Object.fromEntries(
    record.sources.map((source) => [source, { ...record.files }]),
  );
  return (record.byFolder[folder] ??= {});
}

async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  let handle: FileHandle | null = null;
  try {
    handle = await fs.open(path, constants.O_RDONLY | NOFOLLOW);
    const stat = await handle.stat();
    if (!stat.isFile()) throw new ApiError(400, "Not a regular file");
    const buffer = Buffer.alloc(COPY_CHUNK);
    let position = 0;
    for (;;) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        buffer.length,
        position,
      );
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return hash.digest("hex");
  } finally {
    if (handle) await handle.close().catch(() => {});
  }
}

/** Copy raw bytes (never decoded) and return the sha256 of what was copied. */
async function copyToTemp(
  source: string,
  temp: string,
): Promise<{ hash: string; identity: Stats }> {
  const hash = createHash("sha256");
  let from: FileHandle | null = null;
  let to: FileHandle | null = null;
  try {
    from = await fs.open(source, constants.O_RDONLY | NOFOLLOW);
    const stat = await from.stat();
    if (!stat.isFile()) throw new ApiError(400, "Not a regular file");
    to = await fs.open(temp, "wx", stat.mode & 0o777);
    const buffer = Buffer.alloc(COPY_CHUNK);
    let position = 0;
    for (;;) {
      const { bytesRead } = await from.read(buffer, 0, buffer.length, position);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      await to.write(buffer, 0, bytesRead);
      position += bytesRead;
    }
    await to.chmod(stat.mode & 0o777);
    await to.sync();
    return { hash: hash.digest("hex"), identity: await to.stat() };
  } catch (error) {
    if (to) await fs.rm(temp, { force: true });
    throw error;
  } finally {
    if (to) await to.close().catch(() => {});
    if (from) await from.close().catch(() => {});
  }
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await fs.lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function checkTemp(path: string, identity: Stats) {
  const stat = await fs.lstat(path);
  if (
    !stat.isFile() ||
    stat.dev !== identity.dev ||
    stat.ino !== identity.ino ||
    stat.size !== identity.size ||
    stat.mtimeMs !== identity.mtimeMs
  )
    throw new ApiError(409, "Transfer file changed");
}

async function cleanupTemp(path: string, identity: Stats) {
  const stat = await lstatOrNull(path);
  if (stat && stat.dev === identity.dev && stat.ino === identity.ino)
    await fs.unlink(path);
}

async function ensureDirectory(absolute: string): Promise<boolean> {
  return withParent(
    absolute,
    async (path) => {
      try {
        await fs.mkdir(path);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const stat = await fs.lstat(path);
        if (!stat.isDirectory())
          throw new ApiError(400, "Invalid destination directory");
        return false;
      }
    },
    true,
  );
}

/**
 * One workspace's notes, imported from and exported back to ordinary folders.
 *
 * The four round-trip guarantees (spec §6) are enforced here:
 *  1. byte fidelity — files are copied as raw bytes through a temp file and
 *     never decoded, so CRLF, BOMs, trailing spaces and unknown frontmatter
 *     survive;
 *  3. link fidelity — paths and bytes are unchanged, so wikilinks keep
 *     resolving;
 *  4. structure fidelity — the recursive walk recreates folders (including
 *     empty ones) and copies every regular file, `.md` or not.
 *  2. non-destructive export — a manifest remembers each path's hash from the
 *     last import/export; export refuses a destination whose current bytes
 *     differ from that hash and lists it in `refused` instead of overwriting.
 *
 * Import is preflighted (paths, containment, `.git`, symlinks) before the
 * first byte is written, so a refused folder leaves no partial tree behind.
 * Path names are preserved verbatim; a name the workspace path validator
 * cannot represent (control characters, `:`, `\`) is refused, never rewritten.
 */
export class WorkspaceTransfer {
  private readonly dataRoot: string;
  private readonly workspaces: WorkspaceRegistry;
  private readonly protectedPaths: string[];
  private readonly hooks: WorkspaceTransferHooks;

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    options: { protectedPaths?: string[]; hooks?: WorkspaceTransferHooks } = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    this.hooks = options.hooks ?? {};
    this.protectedPaths = [
      join(this.dataRoot, "state"),
      defaultHistoryRoot(this.dataRoot),
      ...(options.protectedPaths ?? []),
    ].map((path) => resolve(path));
  }

  private manifestPath(): string {
    return join(this.dataRoot, "state", "workspace-imports.json");
  }

  private manifestError(workspaceId: string, detail: string): ApiError {
    return new ApiError(
      503,
      `Import manifest ${this.manifestPath()} ${detail}; workspace "${workspaceId}" cannot import or export until it is repaired`,
    );
  }

  private async readManifest(workspaceId: string): Promise<ImportManifest> {
    let raw: string;
    try {
      raw = await fs.readFile(this.manifestPath(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return emptyManifest();
      throw this.manifestError(
        workspaceId,
        `cannot be read (${(error as Error).message})`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw this.manifestError(workspaceId, "is not valid JSON");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw this.manifestError(workspaceId, "has an invalid shape");
    const manifest = parsed as Partial<ImportManifest>;
    if (
      manifest.version !== 1 ||
      !manifest.workspaces ||
      typeof manifest.workspaces !== "object" ||
      Array.isArray(manifest.workspaces)
    )
      throw this.manifestError(workspaceId, "has an invalid shape");
    // Records stay raw. Only the record this operation needs is validated, so
    // one corrupt workspace record neither blocks the others nor gets dropped
    // from the file on the next write.
    return { version: 1, workspaces: manifest.workspaces };
  }

  private async writeManifest(manifest: ImportManifest): Promise<void> {
    const file = this.manifestPath();
    await fs.mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      await fs.writeFile(temp, JSON.stringify(manifest, null, 2) + "\n", {
        mode: 0o600,
      });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }

  private recordFor(
    manifest: ImportManifest,
    workspaceId: string,
  ): ImportRecord {
    const stored = manifest.workspaces[workspaceId];
    if (stored === undefined)
      return {
        importedAt: new Date().toISOString(),
        sources: [],
        files: {},
      };
    if (!isImportRecord(stored))
      throw new ApiError(
        503,
        `Import manifest ${this.manifestPath()} has an invalid record for workspace "${workspaceId}"; repair or remove that record`,
      );
    return stored;
  }

  private async assertNotProtected(path: string, label: string): Promise<void> {
    const candidate = await canonicalForCompare(path);
    for (const protectedPath of this.protectedPaths) {
      const protectedRoot = await canonicalForCompare(protectedPath);
      if (pathOverlaps(candidate, protectedRoot))
        throw new ApiError(
          400,
          `${label} overlaps protected Agent OS state or history`,
        );
    }
  }

  /**
   * Walk one folder without following symlinks. `.git` is skipped (metadata
   * is never workspace content); symlinks and special files are refused
   * outright because copying them would either escape the tree or lose the
   * structure the fidelity guarantee promises.
   */
  private async collect(
    root: string,
    options: { refuseSymlinks: boolean },
  ): Promise<{
    entries: TransferEntry[];
    skipped: WorkspaceTransferSkip[];
    refused: WorkspaceTransferSkip[];
  }> {
    const entries: TransferEntry[] = [];
    const skipped: WorkspaceTransferSkip[] = [];
    const refused: WorkspaceTransferSkip[] = [];
    // A folder inside Git metadata has no relative .git segment to check.
    // Metadata is never workspace content, wherever the root sits.
    if (gitMetadataReason(root.split(sep).join("/"))) {
      return {
        entries: [],
        skipped: [{ path: ".", reason: "git-metadata" }],
        refused: [],
      };
    }
    let visited = 0;
    const walk = async (directory: string, relative: string) => {
      let items: Dirent[];
      try {
        items = await fs.readdir(directory, { withFileTypes: true });
      } catch {
        skipped.push({ path: relative || ".", reason: "unreadable" });
        return;
      }
      items.sort((a, b) => a.name.localeCompare(b.name));
      for (const item of items) {
        visited += 1;
        if (visited > MAX_TRANSFER_ENTRIES)
          throw new ApiError(
            413,
            `Folder exceeds the ${MAX_TRANSFER_ENTRIES}-entry transfer bound`,
          );
        const path = relative ? `${relative}/${item.name}` : item.name;
        if (gitMetadataReason(path)) {
          skipped.push({ path, reason: "git-metadata" });
          continue;
        }
        if (item.isSymbolicLink()) {
          if (options.refuseSymlinks)
            throw new ApiError(
              400,
              `${path} is a symlink; import refuses to follow links outside the folder`,
            );
          refused.push({ path, reason: "symlink" });
          continue;
        }
        if (item.isDirectory()) {
          entries.push({ path, kind: "directory" });
          await walk(join(directory, item.name), path);
          continue;
        }
        if (item.isFile()) {
          entries.push({ path, kind: "file" });
          continue;
        }
        if (options.refuseSymlinks)
          throw new ApiError(400, `${path} is not a regular file or directory`);
        refused.push({ path, reason: "not-a-regular-file" });
      }
    };
    await walk(root, "");
    return { entries, skipped, refused };
  }

  private validateRelative(path: string): string {
    assertNoGitMetadata(path);
    return validateWorkspacePath(path, { allowDotfiles: true });
  }

  async importWorkspace(
    workspaceId: string,
    input: unknown,
  ): Promise<WorkspaceImportResult> {
    const workspace = this.workspaces.get(workspaceId);
    const body = (input ?? {}) as Record<string, unknown>;
    const source = await this.workspaces.hostDirectory(
      body.path,
      "Import source",
    );
    const root = resolve(workspace.root);
    if ((await fs.realpath(root)) !== root)
      throw new ApiError(400, "Workspace root contains a symlink");
    if (pathOverlaps(source, root))
      throw new ApiError(
        400,
        "Import source cannot overlap the target workspace",
      );
    await this.assertNotProtected(source, "Import source");

    const prefix =
      body.target === undefined || body.target === ""
        ? ""
        : validateWorkspacePath(body.target, { allowDotfiles: false });
    const relativeFor = (path: string) => (prefix ? `${prefix}/${path}` : path);

    const collected = await this.collect(source, { refuseSymlinks: true });
    // Preflight every destination path before writing anything: containment,
    // `.git`, traversal and names the workspace cannot represent. One name the
    // workspace cannot express is skipped and listed, never an abort for the
    // whole vault (export already behaves this way).
    const skipped: WorkspaceTransferSkip[] = [...collected.skipped];
    const importable: TransferEntry[] = [];
    for (const entry of collected.entries) {
      let relative: string;
      try {
        relative = this.validateRelative(relativeFor(entry.path));
      } catch {
        skipped.push({
          path: relativeFor(entry.path),
          reason: "invalid-path",
        });
        continue;
      }
      await resolveContained(root, relative);
      importable.push(entry);
    }

    const manifest = await this.readManifest(workspace.id);
    const record = this.recordFor(manifest, workspace.id);
    const hashes = folderHashes(record, source);
    // A prefixed import writes to paths the source folder never held, so
    // recording them under this folder's baseline would make the matching
    // export report a vault-side delete it never observed.
    const trackBaseline = (path: string, hash: string): void => {
      if (!prefix) hashes[path] = hash;
    };
    const written: string[] = [];
    const unchanged: string[] = [];
    const createdDirectories: string[] = [];
    const refused: WorkspaceImportRefusal[] = [];

    const directories = importable
      .filter((entry) => entry.kind === "directory")
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    for (const entry of directories) {
      const relative = relativeFor(entry.path);
      const absolute = await resolveContained(root, relative);
      if (await ensureDirectory(absolute)) {
        createdDirectories.push(relative);
      }
    }

    for (const entry of importable) {
      if (entry.kind !== "file") continue;
      const relative = relativeFor(entry.path);
      const destination = await resolveContained(root, relative);
      const inputFile = await pinParent(
        await resolveContained(source, entry.path),
      );
      try {
        const sourcePath = inputFile.path;
        const output = await pinParent(destination, true);
        try {
          const absolute = output.path;
          const existing = await lstatOrNull(absolute);
          const sourceHash = await hashFile(sourcePath);
          if (existing) {
            if (existing.isSymbolicLink()) {
              refused.push({ path: relative, reason: "destination-symlink" });
              continue;
            }
            if (!existing.isFile()) {
              refused.push({
                path: relative,
                reason: "destination-not-a-file",
              });
              continue;
            }
            const existingHash = await hashFile(absolute);
            if (existingHash !== sourceHash) {
              refused.push({ path: relative, reason: "destination-exists" });
              continue;
            }
            unchanged.push(relative);
            trackBaseline(relative, sourceHash);
            continue;
          }
          const temp = `${absolute}.${randomBytes(12).toString("hex")}.tmp`;
          const { hash: copiedHash, identity } = await copyToTemp(
            sourcePath,
            temp,
          );
          try {
            await this.hooks.beforeImportPublish?.(destination);
            // Publish only if the destination is still absent. A concurrent
            // edit must never be replaced by an import.
            await resolveContained(root, relative);
            await checkTemp(temp, identity);
            try {
              await fs.link(temp, absolute);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== "EEXIST")
                throw error;
              refused.push({ path: relative, reason: "destination-exists" });
              continue;
            }
            await output.handle.sync();
            written.push(relative);
            trackBaseline(relative, copiedHash);
          } finally {
            await cleanupTemp(temp, identity);
          }
        } finally {
          await output.handle.close();
        }
      } finally {
        await inputFile.handle.close();
      }
    }
    // Import publishes bytes outside Store: drop every written revision.
    invalidateWorkspaceNotes(root, written);

    const now = new Date().toISOString();
    manifest.workspaces[workspace.id] = {
      importedAt: now,
      sources: [...new Set([...record.sources, source])],
      files: {},
      byFolder: record.byFolder,
    };
    await this.writeManifest(manifest);

    written.sort((a, b) => a.localeCompare(b));
    unchanged.sort((a, b) => a.localeCompare(b));
    createdDirectories.sort((a, b) => a.localeCompare(b));
    return {
      workspaceId: workspace.id,
      source,
      target: prefix,
      written,
      unchanged,
      createdDirectories,
      refused: refused.sort((a, b) => a.path.localeCompare(b.path)),
      skipped: skipped.sort((a, b) => a.path.localeCompare(b.path)),
    };
  }

  async exportWorkspace(
    workspaceId: string,
    input: unknown,
  ): Promise<WorkspaceExportResult> {
    const workspace = this.workspaces.get(workspaceId);
    const body = (input ?? {}) as Record<string, unknown>;
    const target = await this.workspaces.hostDirectory(
      body.path,
      "Export target",
    );
    const root = resolve(workspace.root);
    if ((await fs.realpath(root)) !== root)
      throw new ApiError(400, "Workspace root contains a symlink");
    if (pathOverlaps(target, root))
      throw new ApiError(
        400,
        "Export target cannot overlap the workspace being exported",
      );
    assertNoGitMetadata(target.split(sep).join("/"));
    await this.assertNotProtected(target, "Export target");

    const collected = await this.collect(root, { refuseSymlinks: false });
    const manifest = await this.readManifest(workspace.id);
    const record = this.recordFor(manifest, workspace.id);
    const hashes = folderHashes(record, target);
    const written: string[] = [];
    const unchanged: string[] = [];
    const refused: WorkspaceExportRefusal[] = [];
    const skipped: WorkspaceTransferSkip[] = [
      ...collected.skipped,
      ...collected.refused,
    ];

    const directories = collected.entries
      .filter((entry) => entry.kind === "directory")
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    for (const entry of directories) {
      const relative = this.validateRelative(entry.path);
      const absolute = await resolveContained(target, relative);
      await ensureDirectory(absolute);
    }

    for (const entry of collected.entries) {
      if (entry.kind !== "file") continue;
      let relative: string;
      try {
        relative = this.validateRelative(entry.path);
      } catch {
        skipped.push({ path: entry.path, reason: "invalid-path" });
        continue;
      }
      const sourceAbsolute = await resolveContained(root, relative);
      let destination: string;
      try {
        destination = await resolveContained(target, relative);
      } catch (error) {
        refused.push({
          path: relative,
          reason:
            error instanceof ApiError && /symlink/i.test(error.message)
              ? "destination-symlink"
              : "destination-not-a-file",
        });
        continue;
      }
      const inputFile = await pinParent(sourceAbsolute);
      try {
        const sourcePath = inputFile.path;
        const output = await pinParent(destination, true);
        try {
          const destinationPath = output.path;
          const sourceHash = await hashFile(sourcePath);
          const existing = await lstatOrNull(destinationPath);
          if (!existing && hashes[relative] !== undefined) {
            // The manifest remembers these bytes, so the vault-side delete is a
            // deliberate edit: never resurrect it by copying the workspace copy.
            skipped.push({ path: relative, reason: "deleted-in-vault" });
            continue;
          }
          let expectedDestinationHash: string | null = null;
          if (existing) {
            if (existing.isSymbolicLink()) {
              refused.push({ path: relative, reason: "destination-symlink" });
              continue;
            }
            if (!existing.isFile()) {
              refused.push({
                path: relative,
                reason: "destination-not-a-file",
              });
              continue;
            }
            const existingHash = await hashFile(destinationPath);
            if (existingHash === sourceHash) {
              unchanged.push(relative);
              hashes[relative] = existingHash;
              continue;
            }
            const importedHash = hashes[relative];
            if (importedHash === undefined) {
              refused.push({ path: relative, reason: "not-imported" });
              continue;
            }
            if (existingHash !== importedHash) {
              refused.push({ path: relative, reason: "changed-since-import" });
              continue;
            }
            expectedDestinationHash = existingHash;
          }
          const temp = `${destinationPath}.${randomBytes(12).toString("hex")}.tmp`;
          const { hash: copiedHash, identity } = await copyToTemp(
            sourcePath,
            temp,
          );
          try {
            if (copiedHash !== sourceHash)
              throw new ApiError(
                409,
                `${relative} changed while it was exported. Retry the export.`,
                "FILE_CHANGED",
                { path: relative },
              );
            await this.hooks.beforeExportRename?.(destination);
            await resolveContained(target, relative);
            // Re-hash immediately before the rename: an Obsidian save after the
            // check above is the one unrecoverable failure the contract names.
            const current = await lstatOrNull(destinationPath);
            if (existing) {
              if (!current) {
                refused.push({
                  path: relative,
                  reason: "changed-since-import",
                });
                continue;
              }
              if (current.isSymbolicLink()) {
                refused.push({ path: relative, reason: "destination-symlink" });
                continue;
              }
              if (!current.isFile()) {
                refused.push({
                  path: relative,
                  reason: "destination-not-a-file",
                });
                continue;
              }
              if (
                (await hashFile(destinationPath)) !== expectedDestinationHash
              ) {
                refused.push({
                  path: relative,
                  reason: "changed-since-import",
                });
                continue;
              }
            } else if (current) {
              refused.push({
                path: relative,
                reason: current.isSymbolicLink()
                  ? "destination-symlink"
                  : current.isFile()
                    ? "not-imported"
                    : "destination-not-a-file",
              });
              continue;
            }
            await resolveContained(target, relative);
            await checkTemp(temp, identity);
            if (existing) await fs.rename(temp, destinationPath);
            else await fs.link(temp, destinationPath);
            await output.handle.sync();
            written.push(relative);
            hashes[relative] = copiedHash;
          } finally {
            await cleanupTemp(temp, identity);
          }
        } finally {
          await output.handle.close();
        }
      } finally {
        await inputFile.handle.close();
      }
    }

    manifest.workspaces[workspace.id] = {
      importedAt: record.importedAt,
      sources: record.sources,
      files: {},
      byFolder: record.byFolder,
    };
    await this.writeManifest(manifest);

    written.sort((a, b) => a.localeCompare(b));
    unchanged.sort((a, b) => a.localeCompare(b));
    skipped.sort((a, b) => a.path.localeCompare(b.path));
    return {
      workspaceId: workspace.id,
      target,
      written,
      unchanged,
      refused: refused.sort((a, b) => a.path.localeCompare(b.path)),
      skipped,
    };
  }
}
