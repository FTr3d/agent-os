import { constants, promises as fs } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type {
  Workspace,
  WorkspaceFile,
  WorkspaceFileListOptions,
  WorkspaceFileMetadata,
  WorkspaceFilePage,
  WorkspaceFileWarning,
} from "../../shared/types.js";
import {
  DEFAULT_WORKSPACE,
  INDEX_EXCLUDES,
  canonicalForCompare,
  includeMayMatchDescendant,
  defaultHistoryRoot,
  pathOverlaps,
  policyExclusion,
  recoveryExclusionReason,
} from "./workspace.js";
import type { RecoveryPolicyStore } from "./recovery-policy.js";
import { invalidateWorkspaceNotes } from "./note-index.js";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Stable machine-readable category for additive route errors. */
    public code?: string,
    /** Bounded, non-secret details such as `{ size, limit }`. */
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const MAX_PATH_LENGTH = 1024;
const MAX_SEGMENT_LENGTH = 255;
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Bounded listing contract; later UI tasks consume these exact values. */
export const WORKSPACE_FILE_PAGE_DEFAULT = 100;
export const WORKSPACE_FILE_PAGE_MAX = 500;
export const WORKSPACE_FILE_LIST_MAX = 500;
export const WORKSPACE_FILE_LIST_SCAN_PAGES = 20;
const MAX_SCAN_ENTRIES = 5000;
const MAX_DIRECTORY_ENTRIES = 100_000;
const CLASSIFY_BYTES = 64 * 1024;
const MAX_HASH_BYTES = 4 * 1024 * 1024;
const MAX_PAGE_HASH_BYTES = 16 * 1024 * 1024;
/** Hard ceiling for one deliberate file download. */
export const WORKSPACE_FILE_READ_MAX = 64 * 1024 * 1024;
/** Metadata hashes above this size are deferred rather than buffered. */
export const WORKSPACE_FILE_METADATA_HASH_MAX = MAX_HASH_BYTES;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

export type PathOptions = {
  allowDotfiles?: boolean;
  markdown?: boolean;
  maxLength?: number;
};

/** Validate a workspace-relative path at an API boundary. */
export function validateWorkspacePath(
  value: unknown,
  options: PathOptions = {},
): string {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, "path is required");
  const path = value;
  if (path.length > (options.maxLength ?? MAX_PATH_LENGTH))
    throw new ApiError(400, "Path is too long");
  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    path.includes(":") ||
    /[\x00-\x1f\x7f]/.test(path)
  )
    throw new ApiError(400, "Use a relative path without control characters");
  const segments = path.split("/");
  if (
    segments.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".." ||
        part.length > MAX_SEGMENT_LENGTH ||
        PROTOTYPE_KEYS.has(part),
    )
  )
    throw new ApiError(400, "Use a relative path without traversal segments");
  if (!options.allowDotfiles && segments.some((part) => part.startsWith(".")))
    throw new ApiError(400, "Hidden paths are not available here");
  if (options.markdown && !path.endsWith(".md"))
    throw new ApiError(400, "Use a Markdown path");
  return path;
}

/** `.git` is metadata, not workspace content, and is never mutable here. */
export function gitMetadataReason(path: string): string | null {
  return path.split("/").some((part) => part.toLowerCase() === ".git")
    ? "Git metadata is never available through the file API"
    : null;
}

export function assertNoGitMetadata(path: string): void {
  const reason = gitMetadataReason(path);
  if (reason) throw new ApiError(400, reason);
}

export function assertRecoveryAllowed(
  path: string,
  includes: string[] = [],
): void {
  const reason = recoveryExclusionReason(path, includes);
  if (reason)
    throw new ApiError(
      reason === "Git metadata" ? 400 : 403,
      `${path} is excluded from general-file access: ${reason}`,
    );
}

/**
 * Resolve a workspace-relative path while refusing every symlink component and
 * any lexical escape. The returned path is absolute and inside `root`.
 */
export async function resolveContained(
  root: string,
  path: string,
): Promise<string> {
  const absoluteRoot = resolve(root);
  let rootStat;
  try {
    rootStat = await fs.lstat(absoluteRoot);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new ApiError(404, "Workspace not found");
    throw e;
  }
  if (rootStat.isSymbolicLink())
    throw new ApiError(400, "Storage symlinks are not supported");
  if (!rootStat.isDirectory())
    throw new ApiError(400, "Workspace root is not a directory");

  if ((await fs.realpath(absoluteRoot)) !== absoluteRoot)
    throw new ApiError(400, "Workspace root contains a symlink");
  if (
    path.includes("\\") ||
    path.includes(":") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new ApiError(400, "Use a relative path without traversal segments");
  let current = absoluteRoot;
  const segments = path.split("/");
  let missing = false;
  for (let index = 0; index < segments.length; index++) {
    const part = segments[index];
    current = resolve(current, part);
    if (!current.startsWith(absoluteRoot + sep))
      throw new ApiError(400, "Path escapes the workspace");
    if (missing) continue;
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      if (!stat.isDirectory() && index < segments.length - 1)
        throw new ApiError(400, "A path component is not a directory");
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") {
        missing = true;
        continue;
      }
      if (code === "ENOTDIR")
        throw new ApiError(400, "A path component is not a directory");
      throw e;
    }
  }
  const resolved = resolve(current);
  if (resolved !== absoluteRoot && !resolved.startsWith(absoluteRoot + sep))
    throw new ApiError(400, "Path escapes the workspace");
  return resolved;
}

export function hashBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const MEDIA_TYPES: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  text: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  json: "application/json",
  jsonl: "application/x-ndjson",
  yaml: "application/yaml",
  yml: "application/yaml",
  toml: "application/toml",
  xml: "application/xml",
  html: "text/html",
  htm: "text/html",
  xhtml: "application/xhtml+xml",
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  cjs: "text/javascript",
  ts: "text/plain",
  tsx: "text/plain",
  jsx: "text/plain",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  wasm: "application/wasm",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const ACTIVE_EXTENSIONS = new Set([
  "html",
  "htm",
  "xhtml",
  "svg",
  "xml",
  "xsl",
  "xslt",
  "js",
  "mjs",
  "cjs",
  "pdf",
]);

function extension(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function mediaTypeFor(
  path: string,
  kind: WorkspaceFile["kind"],
): string {
  return (
    MEDIA_TYPES[extension(path)] ??
    (kind === "text" ? "text/plain" : "application/octet-stream")
  );
}

/**
 * Extension-only kind guess for metadata probes whose bytes are too large to
 * classify. It is deliberately conservative: unknown huge files read binary.
 */
export function kindForMetadata(path: string): WorkspaceFile["kind"] {
  const media = mediaTypeFor(path, "binary");
  return media.startsWith("text/") ||
    [
      "application/json",
      "application/x-ndjson",
      "application/xml",
      "application/yaml",
      "application/toml",
    ].includes(media)
    ? "text"
    : "binary";
}

/**
 * UTF-8 decoding is only classification; callers still receive raw bytes.
 * `stream` allows a capped sample that ends mid-codepoint.
 */
export function isTextBytes(bytes: Buffer, stream = false): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(
      bytes,
      stream ? { stream: true } : undefined,
    );
    return true;
  } catch {
    return false;
  }
}

export function classifyFile(
  path: string,
  bytes: Buffer,
): Pick<WorkspaceFile, "kind" | "mediaType" | "size"> {
  const kind = isTextBytes(bytes) ? "text" : "binary";
  return {
    kind,
    mediaType: mediaTypeFor(path, kind),
    size: bytes.length,
  };
}

/** Formats that can execute script or navigate in a same-origin context. */
export function isActiveFormat(path: string, mediaType: string): boolean {
  if (ACTIVE_EXTENSIONS.has(extension(path))) return true;
  return [
    "text/html",
    "application/xhtml+xml",
    "image/svg+xml",
    "application/xml",
    "text/xml",
    "text/javascript",
    "application/javascript",
    "application/pdf",
  ].includes(mediaType);
}

export function openNoFollow(path: string): Promise<FileHandle> {
  return fs.open(path, constants.O_RDONLY | NOFOLLOW);
}

async function readSample(handle: FileHandle, size: number): Promise<Buffer> {
  const length = Math.min(size, CLASSIFY_BYTES);
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(
      buffer,
      offset,
      length - offset,
      offset,
    );
    if (!bytesRead) break;
    offset += bytesRead;
  }
  return buffer.subarray(0, offset);
}

async function hashHandle(handle: FileHandle, size: number): Promise<string> {
  const hash = createHash("sha256");
  const chunk = Buffer.alloc(64 * 1024);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await handle.read(
      chunk,
      0,
      Math.min(chunk.length, size - offset),
      offset,
    );
    if (!bytesRead) break;
    hash.update(chunk.subarray(0, bytesRead));
    offset += bytesRead;
  }
  return hash.digest("hex");
}

/**
 * Exact bounded read. The caller has already statted the handle; a file that
 * shrank or grew during the read is refused, never silently truncated.
 */
async function readBoundedHandle(
  handle: FileHandle,
  size: number,
  limit: number,
  relative: string,
  code: string,
): Promise<Buffer> {
  if (size > limit)
    throw new ApiError(
      413,
      `${relative} is ${size} bytes, over the ${limit}-byte read limit`,
      code,
      { size, limit, path: relative },
    );
  const buffer = Buffer.alloc(size);
  let offset = 0;
  while (offset < size) {
    const { bytesRead } = await handle.read(
      buffer,
      offset,
      Math.min(1024 * 1024, size - offset),
      offset,
    );
    if (!bytesRead) break;
    offset += bytesRead;
  }
  if (offset !== size)
    throw new ApiError(
      409,
      "File changed while it was read. Reload before retrying.",
      "FILE_CHANGED",
      { path: relative },
    );
  const extra = Buffer.alloc(1);
  const grown = await handle.read(extra, 0, 1, size);
  if (grown.bytesRead > 0)
    throw new ApiError(
      413,
      `${relative} grew past the ${limit}-byte read limit while it was read`,
      code,
      { size: size + grown.bytesRead, limit, path: relative },
    );
  return buffer;
}

/** Listing revision when full hashing is deferred; still changes with content. */
function deferredRevision(path: string, stat: Stats, sample: Buffer): string {
  return createHash("sha256")
    .update(path)
    .update("\0")
    .update(String(stat.size))
    .update("\0")
    .update(String(stat.mtimeMs))
    .update("\0")
    .update(String(stat.ctimeMs))
    .update("\0")
    .update(String(stat.ino))
    .update("\0")
    .update(sample)
    .digest("hex");
}

type CursorFrame = { dir: string; after: string };
type ListingCursor = { v: 2; stack: CursorFrame[] };
const MAX_CURSOR_FRAMES = 128;
const MAX_CURSOR_BYTES = 16 * 1024;

function validateCursorName(value: unknown, allowEmpty: boolean): string {
  if (typeof value !== "string" || (!allowEmpty && !value))
    throw new ApiError(400, "Invalid or stale listing cursor");
  if (
    value.length > 255 ||
    value.includes("/") ||
    value.includes("\\") ||
    value === "." ||
    value === ".." ||
    /[\x00-\x1f\x7f]/.test(value)
  )
    throw new ApiError(400, "Invalid or stale listing cursor");
  return value;
}

function validateCursorDir(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_PATH_LENGTH)
    throw new ApiError(400, "Invalid or stale listing cursor");
  if (value === "") return value;
  if (
    value.startsWith("/") ||
    value.includes("\\") ||
    /[\x00-\x1f\x7f]/.test(value)
  )
    throw new ApiError(400, "Invalid or stale listing cursor");
  if (
    value
      .split("/")
      .some(
        (part) =>
          !part ||
          part === "." ||
          part === ".." ||
          part.length > MAX_SEGMENT_LENGTH,
      )
  )
    throw new ApiError(400, "Invalid or stale listing cursor");
  return value;
}

function encodeCursor(stack: { dir: string; after: string }[]): string {
  if (stack.length > MAX_CURSOR_FRAMES)
    throw new ApiError(413, "Workspace path is too deep for a listing cursor");
  const cursor: ListingCursor = {
    v: 2,
    stack: stack.map(({ dir, after }) => ({ dir, after })),
  };
  const encoded = Buffer.from(JSON.stringify(cursor)).toString("base64url");
  if (encoded.length > MAX_CURSOR_BYTES)
    throw new ApiError(413, "Listing cursor exceeds the byte bound");
  return encoded;
}

function decodeCursor(value: unknown): CursorFrame[] | null {
  if (value === undefined || value === null || value === "") return null;
  if (
    typeof value !== "string" ||
    value.length > MAX_CURSOR_BYTES ||
    value.length < 2
  )
    throw new ApiError(400, "Invalid or stale listing cursor");
  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as { v?: unknown; stack?: unknown };
    if (
      parsed?.v !== 2 ||
      !Array.isArray(parsed.stack) ||
      parsed.stack.length < 1 ||
      parsed.stack.length > MAX_CURSOR_FRAMES
    )
      throw new Error("bad cursor");
    const rawStack = parsed.stack as unknown[];
    return rawStack.map((raw, index) => {
      if (!raw || typeof raw !== "object") throw new Error("bad frame");
      const frame = raw as { dir?: unknown; after?: unknown };
      const dir = validateCursorDir(frame.dir);
      const after = validateCursorName(frame.after, true);
      if (index === 0) {
        if (dir !== "") throw new Error("bad root frame");
      } else {
        const parent = rawStack[index - 1] as { dir?: unknown };
        const parentDir = validateCursorDir(parent?.dir);
        const name = dir.split("/").pop() ?? "";
        const expected = parentDir ? `${parentDir}/${name}` : name;
        if (dir !== expected) throw new Error("bad frame path");
      }
      return { dir, after };
    });
  } catch {
    throw new ApiError(400, "Invalid or stale listing cursor");
  }
}

type RegisterInput = {
  path?: unknown;
  name?: unknown;
  id?: unknown;
};

type StoredRegistry = {
  version: 1;
  workspaces: Workspace[];
};

export type WorkspaceRegistryOptions = {
  allowedRoots?: string[];
  /** Absolute protected state/history roots. Defaults to dataRoot state/history. */
  protectedPaths?: string[];
};

const WORKSPACE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;

function validateWorkspaceId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !WORKSPACE_ID.test(value) ||
    PROTOTYPE_KEYS.has(value)
  )
    throw new ApiError(400, "Invalid workspace id");
  return value;
}

/** Canonicalize existing ancestors so missing protected paths still compare. */
async function canonicalStoredRoot(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    const stat = await fs.lstat(absolute);
    if (stat.isSymbolicLink())
      throw new ApiError(400, "Workspace root cannot be a symlink");
    if (!stat.isDirectory())
      throw new ApiError(400, "Workspace root must be a directory");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return canonicalForCompare(absolute);
}

function slug(value: string): string {
  const result = value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 48);
  return result && WORKSPACE_ID.test(result) ? result : "workspace";
}

function copyWorkspace(workspace: Workspace): Workspace {
  return { ...workspace, excludes: [...workspace.excludes] };
}

/**
 * In-memory ownership registry persisted to app state. Paths stay on the host;
 * callers only receive IDs unless they are already authenticated.
 */
export class WorkspaceRegistry {
  private workspaces = new Map<string, Workspace>();
  private readonly dataRoot: string;
  private readonly allowedRoots: string[];
  private readonly protectedPaths: string[];

  constructor(dataRoot: string, options: WorkspaceRegistryOptions = {}) {
    this.dataRoot = resolve(dataRoot);
    this.allowedRoots = [this.dataRoot, ...(options.allowedRoots ?? [])].map(
      (root) => {
        if (!isAbsolute(root) || resolve(root) === sep || root.includes("\0"))
          throw new Error(
            "Workspace access roots must be absolute, non-root directories",
          );
        return resolve(root);
      },
    );
    // Always keep the default state/history protection; callers may add an
    // explicitly configured history store without dropping those roots.
    this.protectedPaths = [
      ...new Set(
        [
          join(this.dataRoot, "state"),
          defaultHistoryRoot(this.dataRoot),
          ...(options.protectedPaths ?? []),
        ].map((path) => resolve(path)),
      ),
    ];
  }

  /** Only server configuration grants access to a new host directory.
   * Check lexical membership before probing the filesystem and reject aliases. */
  async hostDirectory(input: unknown, label: string): Promise<string> {
    if (typeof input !== "string" || !isAbsolute(input) || input.includes("\0"))
      throw new ApiError(400, label + " must be an absolute host path");
    const absolute = resolve(input);
    if (absolute === sep)
      throw new ApiError(400, "The filesystem root is unavailable");
    for (const base of this.allowedRoots) {
      if (absolute !== base && !absolute.startsWith(base + sep)) continue;
      try {
        const path =
          absolute === base
            ? base
            : await resolveContained(
                base,
                absolute
                  .slice(base.length + 1)
                  .split(sep)
                  .join("/"),
              );
        if ((await fs.realpath(path)) !== path)
          throw new ApiError(400, label + " cannot contain symlinks");
        if (!(await fs.lstat(path)).isDirectory())
          throw new ApiError(400, label + " must be a directory");
        return path;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          throw new ApiError(400, label + " must exist");
        throw error;
      }
    }
    throw new ApiError(
      403,
      label + " is outside the configured workspace roots",
    );
  }

  private storageFile(): string {
    return join(this.dataRoot, "state", "workspaces.json");
  }

  private async assertProtected(root: string): Promise<void> {
    const candidate = await canonicalForCompare(root);
    assertNoGitMetadata(candidate.split(sep).join("/"));
    for (const protectedPath of this.protectedPaths) {
      const protectedRoot = await canonicalForCompare(protectedPath);
      if (pathOverlaps(candidate, protectedRoot))
        throw new ApiError(
          400,
          "Workspace root overlaps protected Agent OS state or history",
        );
    }
  }

  async init(defaultWorkspace: Workspace): Promise<void> {
    const defaultRoot = await canonicalStoredRoot(defaultWorkspace.root);
    await this.assertProtected(defaultRoot);
    const defaults = copyWorkspace({
      ...defaultWorkspace,
      root: defaultRoot,
    });
    this.workspaces.clear();
    this.workspaces.set(defaults.id, defaults);
    let raw: string;
    try {
      raw = await fs.readFile(this.storageFile(), "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    let stored: StoredRegistry;
    try {
      stored = JSON.parse(raw) as StoredRegistry;
    } catch {
      throw new ApiError(500, "Workspace registry data is invalid");
    }
    if (
      stored?.version !== 1 ||
      !Array.isArray(stored.workspaces) ||
      !stored.workspaces.every(
        (workspace) =>
          workspace &&
          typeof workspace.id === "string" &&
          typeof workspace.name === "string" &&
          typeof workspace.root === "string" &&
          isAbsolute(workspace.root) &&
          Array.isArray(workspace.excludes) &&
          workspace.excludes.every((item) => typeof item === "string") &&
          typeof workspace.dailyPattern === "string",
      )
    )
      throw new ApiError(500, "Workspace registry data is invalid");
    for (const workspace of stored.workspaces) {
      validateWorkspaceId(workspace.id);
      const storedRoot = await canonicalStoredRoot(workspace.root);
      await this.assertProtected(storedRoot);
      if (workspace.id === defaults.id) continue;
      if (this.workspaces.has(workspace.id))
        throw new ApiError(500, "Workspace registry has duplicate ids");
      for (const existing of this.workspaces.values())
        if (pathOverlaps(storedRoot, resolve(existing.root)))
          throw new ApiError(500, "Workspace registry has overlapping roots");
      this.workspaces.set(
        workspace.id,
        copyWorkspace({ ...workspace, root: storedRoot }),
      );
    }
  }

  list(): Workspace[] {
    return [...this.workspaces.values()].map(copyWorkspace);
  }

  get(id: string): Workspace {
    validateWorkspaceId(id);
    const workspace = this.workspaces.get(id);
    if (!workspace) throw new ApiError(404, "Workspace not found");
    return copyWorkspace(workspace);
  }

  async register(input: RegisterInput): Promise<Workspace> {
    let id: string | undefined;
    if (input.id !== undefined) {
      id = validateWorkspaceId(input.id);
      if (this.workspaces.has(id))
        throw new ApiError(409, "Workspace id already exists");
    }
    const root = await this.hostDirectory(input.path, "Workspace path");
    await this.assertProtected(root);

    for (const existing of this.workspaces.values())
      if (pathOverlaps(root, resolve(existing.root)))
        throw new ApiError(
          409,
          "Workspace roots cannot overlap an existing workspace",
        );

    const name =
      typeof input.name === "string" && input.name.trim()
        ? input.name.trim()
        : basename(root);
    if (name.length > 120)
      throw new ApiError(400, "Workspace name is too long");

    let workspaceId: string;
    if (id !== undefined) {
      workspaceId = id;
    } else {
      const base = slug(name);
      workspaceId = base;
      let suffix = 2;
      while (this.workspaces.has(workspaceId))
        workspaceId = `${base.slice(0, 56)}-${suffix++}`;
    }

    const workspace: Workspace = {
      id: workspaceId,
      name,
      root,
      excludes: [...INDEX_EXCLUDES],
      dailyPattern: DEFAULT_WORKSPACE.dailyPattern,
    };
    const next = new Map(this.workspaces);
    next.set(workspaceId, workspace);
    await this.persist(next);
    this.workspaces = next;
    return copyWorkspace(workspace);
  }

  private async persist(workspaces: Map<string, Workspace>): Promise<void> {
    const file = this.storageFile();
    await fs.mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    const body: StoredRegistry = {
      version: 1,
      workspaces: [...workspaces.values()].map(copyWorkspace),
    };
    try {
      await fs.writeFile(temp, JSON.stringify(body, null, 2) + "\n", {
        mode: 0o600,
      });
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
}

/**
 * General-file boundary over registered workspaces. Note APIs remain in Store;
 * this service only exposes safe reads and bounded listings.
 */
export class WorkspaceFiles {
  constructor(
    private readonly workspaces: WorkspaceRegistry,
    private readonly options: { policy?: RecoveryPolicyStore } = {},
  ) {}

  private async includes(workspaceId: string): Promise<string[]> {
    return this.options.policy
      ? await this.options.policy.includes(workspaceId)
      : [];
  }

  private async root(workspaceId: string): Promise<string> {
    const workspace = this.workspaces.get(workspaceId);
    const root = resolve(workspace.root);
    let stat;
    try {
      stat = await fs.lstat(root);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        throw new ApiError(404, "Workspace not found");
      throw e;
    }
    if (stat.isSymbolicLink())
      throw new ApiError(400, "Storage symlinks are not supported");
    if (!stat.isDirectory())
      throw new ApiError(400, "Workspace root is not a directory");
    if ((await fs.realpath(root)) !== root)
      throw new ApiError(400, "Workspace root contains a symlink");
    return root;
  }

  /**
   * Compatibility array listing. It is intentionally bounded: overflow,
   * unreadable entries or a stale limit are errors, never silent omissions.
   * New callers should use `page`.
   */
  async list(workspaceId: string): Promise<WorkspaceFile[]> {
    const files: WorkspaceFile[] = [];
    const warnings: WorkspaceFileWarning[] = [];
    let cursor: string | undefined;
    for (let pages = 0; ; pages++) {
      if (pages >= WORKSPACE_FILE_LIST_SCAN_PAGES)
        throw new ApiError(
          413,
          "Compatibility listing exceeded its traversal resource bound; use the files page endpoint",
        );
      const page = await this.page(workspaceId, {
        cursor,
        limit: WORKSPACE_FILE_LIST_MAX,
      });
      files.push(...page.files);
      warnings.push(...page.warnings);
      if (files.length > WORKSPACE_FILE_LIST_MAX)
        throw new ApiError(
          413,
          `Workspace listing exceeds the ${WORKSPACE_FILE_LIST_MAX}-file compatibility limit; use the files page endpoint`,
        );
      if (warnings.some((warning) => warning.reason === "unreadable"))
        throw new ApiError(
          422,
          "Workspace listing skipped unreadable entries; use the files page endpoint for warnings",
        );
      if (warnings.length)
        throw new ApiError(
          413,
          "Compatibility listing cannot provide full revision/classification within resource bounds; use the files page endpoint or open the file",
        );
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Bounded, cursor-based listing. The cursor is opaque and stateless; it is
   * the last visited path, so no server-side page session accumulates.
   */
  async page(
    workspaceId: string,
    options: WorkspaceFileListOptions = {},
  ): Promise<WorkspaceFilePage> {
    const root = await this.root(workspaceId);
    const limit = options.limit ?? WORKSPACE_FILE_PAGE_DEFAULT;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > WORKSPACE_FILE_PAGE_MAX
    )
      throw new ApiError(
        400,
        `limit must be between 1 and ${WORKSPACE_FILE_PAGE_MAX}`,
      );
    const cursor = decodeCursor(options.cursor);
    const includes = await this.includes(workspaceId);
    const files: WorkspaceFile[] = [];
    const warnings: WorkspaceFileWarning[] = [];
    let stopped = false;
    let visited = 0;
    let hashBudget = MAX_PAGE_HASH_BYTES;

    const processFile = async (path: string) => {
      let handle: FileHandle | null = null;
      try {
        handle = await openNoFollow(join(root, path));
        const stat = await handle.stat();
        if (!stat.isFile()) return;
        const sample = await readSample(handle, stat.size);
        const complete = stat.size <= sample.length;
        const kind = isTextBytes(sample, !complete) ? "text" : "binary";
        let revision: string;
        if (stat.size <= MAX_HASH_BYTES && hashBudget >= stat.size) {
          revision = await hashHandle(handle, stat.size);
          hashBudget -= stat.size;
          const final = await handle.stat();
          if (final.size !== stat.size || final.mtimeMs !== stat.mtimeMs) {
            revision = deferredRevision(path, final, sample);
            warnings.push({ path, reason: "unstable" });
          }
        } else {
          revision = deferredRevision(path, stat, sample);
          warnings.push({ path, reason: "revision-deferred" });
        }
        if (!complete)
          warnings.push({ path, reason: "classification-sampled" });
        files.push({
          path,
          revision,
          kind,
          mediaType: mediaTypeFor(path, kind),
          size: stat.size,
        });
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (
          code === "ENOENT" ||
          code === "ELOOP" ||
          code === "EACCES" ||
          code === "EPERM" ||
          code === "ENOTDIR"
        ) {
          warnings.push({ path, reason: "unreadable" });
          return;
        }
        throw e;
      } finally {
        if (handle) await handle.close().catch(() => {});
      }
    };

    const readDirectory = async (relative: string): Promise<Dirent[]> => {
      const directory = relative
        ? await resolveContained(root, relative)
        : root;
      const entries = await fs.readdir(directory, { withFileTypes: true });
      if (entries.length > MAX_DIRECTORY_ENTRIES)
        throw new ApiError(
          413,
          `Directory ${relative || "."} exceeds the listing entry bound`,
        );
      return entries.sort((a, b) => a.name.localeCompare(b.name));
    };

    type RuntimeFrame = {
      dir: string;
      entries: Dirent[];
      index: number;
      lastProcessed: string;
    };
    const stack: RuntimeFrame[] = [];

    if (!cursor) {
      stack.push({
        dir: "",
        entries: await readDirectory(""),
        index: 0,
        lastProcessed: "",
      });
    } else {
      for (let index = 0; index < cursor.length; index++) {
        const frame = cursor[index];
        const entries = await readDirectory(frame.dir);
        const afterIndex = frame.after
          ? entries.findIndex((entry) => entry.name === frame.after)
          : -1;
        if (frame.after && afterIndex < 0)
          throw new ApiError(400, "Invalid or stale listing cursor");
        if (index < cursor.length - 1) {
          const childName = basename(cursor[index + 1].dir);
          const childIndex = entries.findIndex(
            (entry) => entry.name === childName,
          );
          if (
            childIndex < 0 ||
            childIndex !== afterIndex + 1 ||
            !entries[childIndex].isDirectory() ||
            entries[childIndex].isSymbolicLink()
          )
            throw new ApiError(400, "Invalid or stale listing cursor");
          stack.push({
            dir: frame.dir,
            entries,
            index: childIndex + 1,
            lastProcessed: frame.after,
          });
        } else {
          stack.push({
            dir: frame.dir,
            entries,
            index: afterIndex + 1,
            lastProcessed: frame.after,
          });
        }
      }
    }

    while (stack.length && !stopped) {
      const frame = stack[stack.length - 1];
      if (frame.index >= frame.entries.length) {
        stack.pop();
        if (stack.length)
          stack[stack.length - 1].lastProcessed = basename(frame.dir);
        continue;
      }
      if (visited >= MAX_SCAN_ENTRIES) {
        stopped = true;
        break;
      }
      const entry = frame.entries[frame.index];
      frame.index += 1;
      const path = frame.dir ? `${frame.dir}/${entry.name}` : entry.name;
      visited += 1;
      if (entry.isSymbolicLink()) {
        frame.lastProcessed = entry.name;
        continue;
      }
      const gitExcluded = gitMetadataReason(path);
      const policyExcluded = recoveryExclusionReason(path, includes);
      if (gitExcluded || policyExcluded) {
        frame.lastProcessed = entry.name;
        if (
          !gitExcluded &&
          entry.isDirectory() &&
          includeMayMatchDescendant(path, includes)
        ) {
          let entries: Dirent[];
          try {
            entries = await readDirectory(path);
          } catch (e) {
            if (e instanceof ApiError && e.status === 413) throw e;
            warnings.push({ path, reason: "unreadable" });
            continue;
          }
          stack.push({ dir: path, entries, index: 0, lastProcessed: "" });
        }
        continue;
      }
      if (entry.isDirectory()) {
        let entries: Dirent[];
        try {
          entries = await readDirectory(path);
        } catch (e) {
          if (e instanceof ApiError && e.status === 413) throw e;
          warnings.push({ path, reason: "unreadable" });
          frame.lastProcessed = entry.name;
          continue;
        }
        stack.push({ dir: path, entries, index: 0, lastProcessed: "" });
        continue;
      }
      if (!entry.isFile()) {
        frame.lastProcessed = entry.name;
        continue;
      }
      await processFile(path);
      frame.lastProcessed = entry.name;
      if (files.length >= limit) {
        stopped = true;
        break;
      }
    }

    files.sort((a, b) => a.path.localeCompare(b.path));
    return {
      files,
      nextCursor: stopped
        ? encodeCursor(
            stack.map(({ dir, lastProcessed }) => ({
              dir,
              after: lastProcessed,
            })),
          )
        : null,
      warnings,
    };
  }

  async read(
    workspaceId: string,
    path: unknown,
    options: { maxBytes?: number } = {},
  ): Promise<{ file: WorkspaceFile; bytes: Buffer; readLimit: number }> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative, await this.includes(workspaceId));
    const limit = options.maxBytes ?? WORKSPACE_FILE_READ_MAX;
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > WORKSPACE_FILE_READ_MAX
    )
      throw new ApiError(
        400,
        `maxBytes must be between 1 and ${WORKSPACE_FILE_READ_MAX}`,
      );
    const absolute = await resolveContained(
      await this.root(workspaceId),
      relative,
    );
    let handle: FileHandle | null = null;
    try {
      handle = await openNoFollow(absolute);
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      const bytes = await readBoundedHandle(
        handle,
        stat.size,
        limit,
        relative,
        "FILE_TOO_LARGE",
      );
      return {
        file: {
          path: relative,
          revision: hashBytes(bytes),
          ...classifyFile(relative, bytes),
        },
        bytes,
        readLimit: limit,
      };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (e instanceof ApiError) throw e;
      if (code === "ENOENT") throw new ApiError(404, "File not found");
      if (code === "ELOOP")
        throw new ApiError(400, "Symlinks are not supported");
      if (code === "EACCES" || code === "EPERM")
        throw new ApiError(403, "File is not readable");
      throw e;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  /**
   * Metadata-only probe. It never returns bytes and defers the revision hash
   * above the metadata cap, so a caller can decide before buffering.
   */
  async metadata(
    workspaceId: string,
    path: unknown,
  ): Promise<WorkspaceFileMetadata> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative, await this.includes(workspaceId));
    const absolute = await resolveContained(
      await this.root(workspaceId),
      relative,
    );
    let handle: FileHandle | null = null;
    try {
      handle = await openNoFollow(absolute);
      const stat = await handle.stat();
      if (!stat.isFile()) throw new ApiError(400, "Not a file");
      const sample = await readSample(handle, stat.size);
      const kind = isTextBytes(sample, stat.size > sample.length)
        ? "text"
        : "binary";
      let revision: string | null = null;
      if (stat.size <= WORKSPACE_FILE_METADATA_HASH_MAX) {
        const hashed = await hashHandle(handle, stat.size);
        const extra = Buffer.alloc(1);
        const grown = await handle.read(extra, 0, 1, stat.size);
        const final = await handle.stat();
        if (
          grown.bytesRead === 0 &&
          final.size === stat.size &&
          final.mtimeMs === stat.mtimeMs
        )
          revision = hashed;
      }
      return {
        path: relative,
        kind,
        size: stat.size,
        mediaType: mediaTypeFor(relative, kind),
        revision,
        revisionDeferred: revision === null,
      };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT") throw new ApiError(404, "File not found");
      if (code === "ELOOP")
        throw new ApiError(400, "Symlinks are not supported");
      if (code === "EACCES" || code === "EPERM")
        throw new ApiError(403, "File is not readable");
      throw e;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  async resolveWritable(workspaceId: string, path: unknown): Promise<string> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative, await this.includes(workspaceId));
    const absolute = await resolveContained(
      await this.root(workspaceId),
      relative,
    );
    try {
      const stat = await fs.lstat(absolute);
      if (stat.isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      if (stat.isDirectory())
        throw new ApiError(400, "A directory cannot be written as a file");
      if (!stat.isFile()) throw new ApiError(400, "Not a regular file");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    return absolute;
  }

  /**
   * General text/binary file write used by protected workspace APIs. Note
   * endpoints keep their existing Store semantics; both share containment.
   * `expectedRevision` null means create-only.
   */
  async write(
    workspaceId: string,
    path: unknown,
    bytes: Buffer,
    expectedRevision: string | null,
    options: { beforePublish?: () => Promise<void> } = {},
  ): Promise<WorkspaceFile> {
    if (!Buffer.isBuffer(bytes))
      throw new ApiError(400, "bytes must be a Buffer");
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative, await this.includes(workspaceId));
    const target = await this.resolveWritable(workspaceId, relative);
    let existing: Stats | null = null;
    try {
      existing = await fs.lstat(target);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (existing && existing.isSymbolicLink())
      throw new ApiError(400, "Symlinks are not supported");
    if (existing && !existing.isFile())
      throw new ApiError(400, "Not a regular file");
    if (!existing && expectedRevision !== null)
      throw new ApiError(409, "File no longer exists. Reload before retrying.");
    if (existing && expectedRevision === null)
      throw new ApiError(409, "Path already exists");
    if (existing) {
      let handle: FileHandle | null = null;
      let current: Buffer;
      try {
        handle = await openNoFollow(target);
        current = await handle.readFile();
      } finally {
        if (handle) await handle.close().catch(() => {});
      }
      if (hashBytes(current) !== expectedRevision)
        throw new ApiError(409, "File changed. Reload before retrying.");
    }
    const directory = dirname(target);
    await fs.mkdir(directory, { recursive: true });
    const initialMode =
      existing && (existing.mode & 0o111) !== 0 ? 0o755 : 0o644;
    const temp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", initialMode);
      await handle.writeFile(bytes);
      await handle.chmod(initialMode);
      await handle.sync();
      await handle.close();
      handle = null;

      if (options.beforePublish) await options.beforePublish();

      // Final practical prepublication checks after all awaited IO. The
      // residual pre-rename race is documented; create-only publication below
      // is no-replace and cannot overwrite a concurrent target.
      if (expectedRevision === null) {
        await this.publishNoReplace(temp, target, bytes, initialMode);
      } else {
        let final: Stats;
        try {
          final = await fs.lstat(target);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT")
            throw new ApiError(
              409,
              "File no longer exists. Reload before retrying.",
            );
          throw error;
        }
        if (final.isSymbolicLink())
          throw new ApiError(400, "Symlinks are not supported");
        if (!final.isFile()) throw new ApiError(409, "Not a regular file");
        let currentHandle: FileHandle | null = null;
        let current: Buffer;
        try {
          currentHandle = await openNoFollow(target);
          current = await currentHandle.readFile();
        } finally {
          if (currentHandle) await currentHandle.close().catch(() => {});
        }
        if (hashBytes(current) !== expectedRevision)
          throw new ApiError(409, "File changed. Reload before retrying.");
        const finalMode = (final.mode & 0o111) !== 0 ? 0o755 : 0o644;
        await fs.chmod(temp, finalMode);
        await fs.rename(temp, target);
      }
      await this.fsyncDirectory(directory);
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
    // Bytes published outside Store: drop the cached revision for this path.
    invalidateWorkspaceNotes(await this.root(workspaceId), relative);
    return {
      path: relative,
      revision: hashBytes(bytes),
      ...classifyFile(relative, bytes),
    };
  }

  /** Exclusive publication; never replaces a target that appeared mid-write. */
  private async publishNoReplace(
    temp: string,
    target: string,
    bytes: Buffer,
    mode: number,
  ): Promise<void> {
    try {
      await fs.link(temp, target);
      await fs.rm(temp, { force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw new ApiError(409, "Path already exists");
      if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EXDEV")
        throw error;
    }
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(target, "wx", mode);
      await handle.writeFile(bytes);
      await handle.chmod(mode);
      await handle.sync();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        throw new ApiError(409, "Path already exists");
      throw error;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
    await fs.rm(temp, { force: true });
  }

  private async fsyncDirectory(directory: string): Promise<void> {
    const handle = await fs.open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
}
