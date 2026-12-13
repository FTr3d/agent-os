import { constants, promises as fs } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import type {
  WorkspaceExportRefusal,
  WorkspaceExportResult,
  WorkspaceImportRefusal,
  WorkspaceImportResult,
  WorkspaceTransferSkip,
} from "../shared/types.js";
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
  /** sha256 of each path as it stood when it was last imported/exported. */
  files: Record<string, string>;
};

type ImportManifest = {
  version: 1;
  workspaces: Record<string, ImportRecord>;
};

function emptyManifest(): ImportManifest {
  return { version: 1, workspaces: {} };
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
async function copyToTemp(source: string, temp: string): Promise<string> {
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
    return hash.digest("hex");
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

async function fsyncDirectory(directory: string): Promise<void> {
  const handle = await fs.open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function canonicalDirectory(
  input: unknown,
  label: string,
): Promise<string> {
  if (
    typeof input !== "string" ||
    !input.trim() ||
    !isAbsolute(input) ||
    input.includes("\0")
  )
    throw new ApiError(400, `${label} must be an absolute host path`);
  const absolute = resolve(input);
  const stat = await lstatOrNull(absolute);
  if (!stat) throw new ApiError(400, `${label} must exist`);
  if (stat.isSymbolicLink())
    throw new ApiError(400, `${label} cannot be a symlink`);
  if (!stat.isDirectory())
    throw new ApiError(400, `${label} must be a directory`);
  const canonical = await fs.realpath(absolute);
  if (canonical === sep)
    throw new ApiError(400, `${label} cannot be the filesystem root`);
  return canonical;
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

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    options: { protectedPaths?: string[] } = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    this.protectedPaths = [
      join(this.dataRoot, "state"),
      defaultHistoryRoot(this.dataRoot),
      ...(options.protectedPaths ?? []),
    ].map((path) => resolve(path));
  }

  private manifestPath(): string {
    return join(this.dataRoot, "state", "workspace-imports.json");
  }

  private async readManifest(): Promise<ImportManifest> {
    let raw: string;
    try {
      raw = await fs.readFile(this.manifestPath(), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        return emptyManifest();
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ApiError(500, "Import manifest is invalid");
    }
    const manifest = parsed as Partial<ImportManifest>;
    if (
      manifest?.version !== 1 ||
      !manifest.workspaces ||
      typeof manifest.workspaces !== "object" ||
      Array.isArray(manifest.workspaces)
    )
      throw new ApiError(500, "Import manifest is invalid");
    for (const record of Object.values(manifest.workspaces)) {
      if (
        !record ||
        typeof record.importedAt !== "string" ||
        !Array.isArray(record.sources) ||
        !record.sources.every((source) => typeof source === "string") ||
        !record.files ||
        typeof record.files !== "object" ||
        Array.isArray(record.files)
      )
        throw new ApiError(500, "Import manifest is invalid");
      for (const [path, hash] of Object.entries(record.files))
        if (typeof hash !== "string")
          throw new ApiError(500, "Import manifest is invalid");
    }
    return manifest as ImportManifest;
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
    return (
      manifest.workspaces[workspaceId] ?? {
        importedAt: new Date().toISOString(),
        sources: [],
        files: {},
      }
    );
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
    const source = await canonicalDirectory(body.path, "Import source");
    const root = resolve(workspace.root);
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
    // `.git`, traversal and names the workspace cannot represent.
    for (const entry of collected.entries) {
      const relative = this.validateRelative(relativeFor(entry.path));
      await resolveContained(root, relative);
    }

    const manifest = await this.readManifest();
    const record = this.recordFor(manifest, workspace.id);
    const written: string[] = [];
    const unchanged: string[] = [];
    const createdDirectories: string[] = [];
    const refused: WorkspaceImportRefusal[] = [];

    const directories = collected.entries
      .filter((entry) => entry.kind === "directory")
      .sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    for (const entry of directories) {
      const relative = relativeFor(entry.path);
      const absolute = await resolveContained(root, relative);
      if (!(await lstatOrNull(absolute))) {
        await fs.mkdir(absolute, { recursive: true });
        createdDirectories.push(relative);
      }
    }

    for (const entry of collected.entries) {
      if (entry.kind !== "file") continue;
      const relative = relativeFor(entry.path);
      const absolute = await resolveContained(root, relative);
      const existing = await lstatOrNull(absolute);
      const sourcePath = join(source, entry.path);
      const sourceHash = await hashFile(sourcePath);
      if (existing) {
        if (existing.isSymbolicLink()) {
          refused.push({ path: relative, reason: "destination-symlink" });
          continue;
        }
        if (!existing.isFile()) {
          refused.push({ path: relative, reason: "destination-not-a-file" });
          continue;
        }
        const existingHash = await hashFile(absolute);
        if (existingHash !== sourceHash) {
          refused.push({ path: relative, reason: "destination-exists" });
          continue;
        }
        unchanged.push(relative);
        record.files[relative] = sourceHash;
        continue;
      }
      await fs.mkdir(dirname(absolute), { recursive: true });
      const temp = `${absolute}.${randomBytes(6).toString("hex")}.tmp`;
      try {
        const copiedHash = await copyToTemp(sourcePath, temp);
        await fs.rename(temp, absolute);
        await fsyncDirectory(dirname(absolute));
        written.push(relative);
        record.files[relative] = copiedHash;
      } finally {
        await fs.rm(temp, { force: true });
      }
    }

    const now = new Date().toISOString();
    manifest.workspaces[workspace.id] = {
      importedAt: now,
      sources: [...new Set([...record.sources, source])],
      files: record.files,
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
      skipped: collected.skipped.sort((a, b) => a.path.localeCompare(b.path)),
    };
  }

  async exportWorkspace(
    workspaceId: string,
    input: unknown,
  ): Promise<WorkspaceExportResult> {
    const workspace = this.workspaces.get(workspaceId);
    const body = (input ?? {}) as Record<string, unknown>;
    const target = await canonicalDirectory(body.path, "Export target");
    const root = resolve(workspace.root);
    if (pathOverlaps(target, root))
      throw new ApiError(
        400,
        "Export target cannot overlap the workspace being exported",
      );
    await this.assertNotProtected(target, "Export target");

    const collected = await this.collect(root, { refuseSymlinks: false });
    const manifest = await this.readManifest();
    const record = this.recordFor(manifest, workspace.id);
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
      if (!(await lstatOrNull(absolute)))
        await fs.mkdir(absolute, { recursive: true });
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
      const sourcePath = await resolveContained(root, relative);
      let destinationPath: string;
      try {
        destinationPath = await resolveContained(target, relative);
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
      const sourceHash = await hashFile(sourcePath);
      const existing = await lstatOrNull(destinationPath);
      if (existing) {
        if (existing.isSymbolicLink()) {
          refused.push({ path: relative, reason: "destination-symlink" });
          continue;
        }
        if (!existing.isFile()) {
          refused.push({ path: relative, reason: "destination-not-a-file" });
          continue;
        }
        const existingHash = await hashFile(destinationPath);
        if (existingHash === sourceHash) {
          unchanged.push(relative);
          record.files[relative] = existingHash;
          continue;
        }
        const importedHash = record.files[relative];
        if (importedHash === undefined) {
          refused.push({ path: relative, reason: "not-imported" });
          continue;
        }
        if (existingHash !== importedHash) {
          refused.push({ path: relative, reason: "changed-since-import" });
          continue;
        }
      }
      await fs.mkdir(dirname(destinationPath), { recursive: true });
      const temp = `${destinationPath}.${randomBytes(6).toString("hex")}.tmp`;
      try {
        const copiedHash = await copyToTemp(sourcePath, temp);
        if (copiedHash !== sourceHash)
          throw new ApiError(
            409,
            `${relative} changed while it was exported. Retry the export.`,
            "FILE_CHANGED",
            { path: relative },
          );
        await fs.rename(temp, destinationPath);
        await fsyncDirectory(dirname(destinationPath));
        written.push(relative);
        record.files[relative] = copiedHash;
      } finally {
        await fs.rm(temp, { force: true });
      }
    }

    manifest.workspaces[workspace.id] = {
      importedAt: record.importedAt,
      sources: record.sources,
      files: record.files,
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
