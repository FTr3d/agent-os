import { promises as fs } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { Workspace, WorkspaceFile } from "../shared/types.js";
import { DEFAULT_WORKSPACE, isExcluded } from "./workspace.js";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const MAX_PATH_LENGTH = 1024;
const MAX_SEGMENT_LENGTH = 255;
const PROTOTYPE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const CACHE_SEGMENTS = new Set([
  "node_modules",
  ".venv",
  "venv",
  "dist",
  "build",
  ".cache",
  "target",
  "coverage",
  ".next",
  ".nuxt",
  ".turbo",
  ".parcel-cache",
]);
const APP_STATE_SEGMENTS = new Set([".agent-os", ".agent-os-history"]);
const PRIVATE_KEY = /^(id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key))$/i;

/** The index keeps its historical Markdown-only, hidden-file exclusion. */
export const INDEX_EXCLUDES = [
  ".obsidian/**",
  ".trash/**",
  ".stversions/**",
  "node_modules/**",
];

/** Recovery is intentionally separate from search/index exclusions. */
// `.env.example` is the one deliberate exception; see recoveryExclusionReason.
export const RECOVERY_EXCLUDES = [
  "**/.git",
  "**/.git/**",
  "**/node_modules",
  "**/node_modules/**",
  "**/.venv",
  "**/.venv/**",
  "**/venv",
  "**/venv/**",
  "**/dist",
  "**/dist/**",
  "**/build",
  "**/build/**",
  "**/.cache",
  "**/.cache/**",
  "**/target",
  "**/target/**",
  "**/coverage",
  "**/coverage/**",
  "**/.next",
  "**/.next/**",
  "**/.nuxt",
  "**/.nuxt/**",
  "**/.turbo",
  "**/.turbo/**",
  "**/.parcel-cache",
  "**/.parcel-cache/**",
  "**/.env",
  "**/.env.*",
  "**/id_rsa",
  "**/id_dsa",
  "**/id_ecdsa",
  "**/id_ed25519",
  "**/*.pem",
  "**/*.key",
];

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

/**
 * These are defaults, not a claim that every secret is detectable. Git metadata
 * is a hard block; the rest is an explicit recovery policy that later callers
 * may deliberately override for ordinary excluded files.
 */
export function recoveryExclusionReason(path: string): string | null {
  const segments = path.split("/");
  const name = segments[segments.length - 1] ?? "";
  for (const segment of segments) {
    if (segment.toLowerCase() === ".git") return "Git metadata";
    if (CACHE_SEGMENTS.has(segment)) return "Dependency or build cache";
    if (APP_STATE_SEGMENTS.has(segment)) return "Agent OS application state";
  }
  if (name === ".env" || (name.startsWith(".env.") && name !== ".env.example"))
    return "Environment secret";
  if (PRIVATE_KEY.test(name)) return "Private key";
  return null;
}

/** Index exclusions and recovery exclusions have deliberately separate intent. */
export function policyExclusion(
  path: string,
  policy: "index" | "recovery",
  workspaceExcludes: string[] = [],
): string | null {
  if (policy === "index") {
    if (path.split("/").some((part) => part.startsWith(".")))
      return "Hidden index path";
    return isExcluded(path, [...INDEX_EXCLUDES, ...workspaceExcludes])
      ? "Index exclusion"
      : null;
  }
  return recoveryExclusionReason(path);
}

export function assertRecoveryAllowed(path: string): void {
  const reason = recoveryExclusionReason(path);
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

  if (path.split("/").some((part) => !part || part === "." || part === ".."))
    throw new ApiError(400, "Use a relative path without traversal segments");
  let current = absoluteRoot;
  const segments = path.split("/");
  let missing = false;
  for (let index = 0; index < segments.length; index++) {
    const part = segments[index];
    current = join(current, part);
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

/** UTF-8 decoding is only classification; callers still receive raw bytes. */
export function isTextBytes(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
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

type RegisterInput = {
  path?: unknown;
  name?: unknown;
  id?: unknown;
};

type StoredRegistry = {
  version: 1;
  workspaces: Workspace[];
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

async function canonicalDirectory(input: unknown): Promise<string> {
  if (
    typeof input !== "string" ||
    !input.trim() ||
    !isAbsolute(input) ||
    input.includes("\0")
  )
    throw new ApiError(400, "Workspace path must be an absolute host path");
  const absolute = resolve(input);
  let stat;
  try {
    stat = await fs.lstat(absolute);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new ApiError(400, "Workspace path must exist");
    throw e;
  }
  if (stat.isSymbolicLink())
    throw new ApiError(400, "Workspace root cannot be a symlink");
  if (!stat.isDirectory())
    throw new ApiError(400, "Workspace root must be a directory");
  const canonical = await fs.realpath(absolute);
  if (canonical === sep)
    throw new ApiError(400, "The filesystem root cannot be a workspace");
  return canonical;
}

function overlaps(a: string, b: string): boolean {
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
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

  constructor(dataRoot: string) {
    this.dataRoot = resolve(dataRoot);
  }

  private storageFile(): string {
    return join(this.dataRoot, "state", "workspaces.json");
  }

  async init(defaultWorkspace: Workspace): Promise<void> {
    const defaults = copyWorkspace({
      ...defaultWorkspace,
      root: resolve(defaultWorkspace.root),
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
      if (workspace.id === defaults.id) continue;
      if (this.workspaces.has(workspace.id))
        throw new ApiError(500, "Workspace registry has duplicate ids");
      for (const existing of this.workspaces.values())
        if (overlaps(resolve(workspace.root), resolve(existing.root)))
          throw new ApiError(500, "Workspace registry has overlapping roots");
      this.workspaces.set(workspace.id, copyWorkspace(workspace));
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
    const root = await canonicalDirectory(input.path);
    const dataRoot = resolve(this.dataRoot);
    if (root === dataRoot || dataRoot.startsWith(root + sep))
      throw new ApiError(
        400,
        "A workspace root cannot contain Agent OS application data",
      );

    for (const existing of this.workspaces.values())
      if (overlaps(root, resolve(existing.root)))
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
      excludes: [...DEFAULT_WORKSPACE.excludes],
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
    await fs.writeFile(temp, JSON.stringify(body, null, 2) + "\n", {
      mode: 0o600,
    });
    try {
      await fs.rename(temp, file);
    } finally {
      await fs.rm(temp, { force: true });
    }
  }
}

/**
 * General-file boundary over registered workspaces. Note APIs remain in Store;
 * this service only exposes safe reads and writable path resolution.
 */
export class WorkspaceFiles {
  constructor(private readonly workspaces: WorkspaceRegistry) {}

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
    return root;
  }

  async list(workspaceId: string): Promise<WorkspaceFile[]> {
    const root = await this.root(workspaceId);
    const files: WorkspaceFile[] = [];
    const walk = async (relative: string) => {
      const directory = relative ? join(root, relative) : root;
      for (const entry of await fs.readdir(directory, {
        withFileTypes: true,
      })) {
        const path = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isSymbolicLink()) continue;
        if (gitMetadataReason(path) || recoveryExclusionReason(path)) continue;
        if (entry.isDirectory()) {
          await walk(path);
          continue;
        }
        if (!entry.isFile()) continue;
        const bytes = await fs.readFile(join(root, path));
        files.push({
          path,
          revision: hashBytes(bytes),
          ...classifyFile(path, bytes),
        });
      }
    };
    await walk("");
    return files.sort((a, b) => a.path.localeCompare(b.path));
  }

  async read(
    workspaceId: string,
    path: unknown,
  ): Promise<{ file: WorkspaceFile; bytes: Buffer }> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative);
    const absolute = await resolveContained(
      await this.root(workspaceId),
      relative,
    );
    let stat;
    try {
      stat = await fs.lstat(absolute);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT")
        throw new ApiError(404, "File not found");
      throw e;
    }
    if (stat.isSymbolicLink())
      throw new ApiError(400, "Symlinks are not supported");
    if (!stat.isFile()) throw new ApiError(400, "Not a file");
    const bytes = await fs.readFile(absolute);
    return {
      file: {
        path: relative,
        revision: hashBytes(bytes),
        ...classifyFile(relative, bytes),
      },
      bytes,
    };
  }

  async resolveWritable(workspaceId: string, path: unknown): Promise<string> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    assertRecoveryAllowed(relative);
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
}
