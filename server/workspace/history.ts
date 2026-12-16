import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import type { BigIntStats, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { Snapshot, SnapshotFileMetadata } from "../../shared/types.js";
import {
  WorkspaceRegistry,
  assertNoGitMetadata,
  classifyFile,
  hashBytes,
  kindForMetadata,
  mediaTypeFor,
  validateWorkspacePath,
} from "./files.js";
import {
  GitCommandError,
  HistoryGit,
  SourceReadFailure,
  type GitTreeEntry,
} from "./history-git.js";
import {
  RECOVERY_OBSERVATION_LIMITATIONS,
  RECOVERY_POLICY_EXCLUSIONS,
  canonicalForCompare,
  defaultHistoryRoot,
  includeMayMatchDescendant,
  pathOverlaps,
  recoveryExclusionReason,
} from "./workspace.js";
import type { RecoveryPolicyStore } from "./recovery-policy.js";
import { RecoveryPolicyError } from "./recovery-policy.js";

const STORE_APPLICATION = "agent-os-history";
const STORE_VERSION = 1;
const MANIFEST_VERSION = 1;
const ZERO_SHA = "0".repeat(40);
const SNAPSHOT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const WORKSPACE_ID = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const MAX_DEPTH = 128;
const DEFAULT_MAX_ENTRIES = 100_000;
const DEFAULT_READ_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 25;
const DEFAULT_DEBOUNCE_MS = 750;
const DEFAULT_SCAN_INTERVAL_MS = 30_000;
const READ_CHUNK_BYTES = 64 * 1024;
/** Hard ceiling for reading one snapshot blob through the byte route. */
export const SNAPSHOT_FILE_READ_MAX = 64 * 1024 * 1024;
/** Full SHA-256 metadata is deferred above this blob size. */
const SNAPSHOT_METADATA_HASH_MAX = 4 * 1024 * 1024;
/** Snapshot blobs up to this size are classified from bytes, not extension. */
const SNAPSHOT_CLASSIFY_BYTES = 64 * 1024;

export type HistoryManifest = {
  version: 1;
  snapshotId: string;
  workspaceId: string;
  parentId: string | null;
  commit: string;
  tree: string;
  createdAt: string;
  cause: string;
  label: string | null;
  actor: string;
  signature: string;
  files: {
    path: string;
    oid: string;
    size: number;
    mode: "100644" | "100755";
  }[];
  directories: string[];
  emptyDirectories: string[];
  exclusions: { path: string; reason: string }[];
  omissions: { path: string; reason: string }[];
};

export type HistoryOptions = {
  /** Absolute app-private bare Git store; defaults to `<dataRoot>/history`. */
  storeRoot?: string;
  /** Advanced/test override; must use the same storeRoot. */
  git?: HistoryGit;
  debounceMs?: number;
  /** Zero disables the periodic fallback scan. */
  scanIntervalMs?: number;
  readAttempts?: number;
  retryDelayMs?: number;
  maxEntries?: number;
  /** Persisted deliberate include overrides; capture reads them per checkpoint. */
  policy?: RecoveryPolicyStore;
  now?: () => Date;
  /** Observation hook used by tests/telemetry; cannot alter captured bytes. */
  onReadAttempt?: (path: string, attempt: number) => void | Promise<void>;
  /** Called after each source chunk is read, before it is streamed to Git. */
  onReadChunk?: (
    path: string,
    chunk: number,
    bytesRead: number,
  ) => void | Promise<void>;
};

export type HistoryHealth = {
  ok: boolean;
  detail: string;
  version: 1;
  exclusions: string[];
  limitations: string[];
  lastScanAt: string | null;
  lastError: string | null;
};

export type CheckpointInput = {
  cause: string;
  label?: string | null;
  actor: string;
};

export class HistoryError extends Error {
  constructor(
    public code: string,
    message: string,
    options?: ErrorOptions,
    /** Bounded non-secret details such as `{ size, limit }`. */
    public details?: Record<string, unknown>,
  ) {
    super(message, options);
    this.name = "HistoryError";
  }
}

type FileRecord = HistoryManifest["files"][number];
type ExclusionRecord = HistoryManifest["exclusions"][number];
type OmissionRecord = HistoryManifest["omissions"][number];

type PolicyCapture = {
  reviewed: boolean;
  signature: string;
  includes: string[];
};

type Capture = {
  tree: string;
  files: FileRecord[];
  directories: string[];
  emptyDirectories: string[];
  exclusions: ExclusionRecord[];
  omissions: OmissionRecord[];
  signature: string;
};

type CaptureState = {
  files: FileRecord[];
  directories: string[];
  emptyDirectories: string[];
  exclusions: ExclusionRecord[];
  omissions: OmissionRecord[];
  entries: number;
};

type CommitInfo = {
  commit: string;
  tree: string;
  parents: string[];
  manifest: HistoryManifest;
};

const SLASH = Buffer.from("/");
const NAME_DECODER = new TextDecoder("utf-8", { fatal: true });

function joinBytes(directory: Buffer, name: Buffer): Buffer {
  return Buffer.concat([directory, SLASH, name]);
}

function errorDetail(error: unknown): string {
  if (error instanceof HistoryError) return `${error.code}: ${error.message}`;
  if (error instanceof GitCommandError) {
    const detail = error.detail ? ` ${error.detail}` : "";
    return `${error.code}: ${error.message}${detail}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function sameStat(a: BigIntStats, b: BigIntStats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.mode === b.mode &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

function gitBlobHash(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

function boundedText(
  value: unknown,
  field: string,
  max: number,
  required: boolean,
): string {
  if (value === undefined || value === null) {
    if (required)
      throw new HistoryError("INVALID_INPUT", `${field} is required`);
    return "";
  }
  if (typeof value !== "string" || /[\x00-\x1f\x7f]/.test(value))
    throw new HistoryError("INVALID_INPUT", `${field} is invalid`);
  const trimmed = value.trim();
  if (!trimmed && required)
    throw new HistoryError("INVALID_INPUT", `${field} is required`);
  if (trimmed.length > max)
    throw new HistoryError("INVALID_INPUT", `${field} is too long`);
  return trimmed;
}

function validateSnapshotId(value: unknown): string {
  if (typeof value !== "string" || !SNAPSHOT_ID.test(value))
    throw new HistoryError("INVALID_SNAPSHOT_ID", "Invalid snapshot id");
  return value;
}

function validateWorkspaceId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !WORKSPACE_ID.test(value) ||
    value === "__proto__" ||
    value === "constructor" ||
    value === "prototype"
  )
    throw new HistoryError("INVALID_WORKSPACE_ID", "Invalid workspace id");
  return value;
}

function manifestError(): HistoryError {
  return new HistoryError(
    "STORE_INCONSISTENT",
    "History manifest is missing or invalid",
  );
}

function validateManifest(raw: unknown, workspaceId: string): HistoryManifest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw manifestError();
  const value = raw as Record<string, unknown>;
  if (
    value.version !== MANIFEST_VERSION ||
    value.workspaceId !== workspaceId ||
    typeof value.snapshotId !== "string" ||
    !SNAPSHOT_ID.test(value.snapshotId) ||
    (value.parentId !== null && typeof value.parentId !== "string") ||
    typeof value.commit !== "string" ||
    !/^[0-9a-f]{40}$/.test(value.commit) ||
    typeof value.tree !== "string" ||
    !/^[0-9a-f]{40}$/.test(value.tree) ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.cause !== "string" ||
    typeof value.actor !== "string" ||
    (value.label !== null && typeof value.label !== "string") ||
    typeof value.signature !== "string" ||
    !Array.isArray(value.files) ||
    !Array.isArray(value.directories) ||
    !Array.isArray(value.emptyDirectories) ||
    !Array.isArray(value.exclusions) ||
    !Array.isArray(value.omissions)
  )
    throw manifestError();

  for (const file of value.files as unknown[]) {
    if (!file || typeof file !== "object") throw manifestError();
    const record = file as Record<string, unknown>;
    if (
      typeof record.path !== "string" ||
      typeof record.oid !== "string" ||
      !/^[0-9a-f]{40}$/.test(record.oid) ||
      typeof record.size !== "number" ||
      !Number.isSafeInteger(record.size) ||
      record.size < 0 ||
      (record.mode !== "100644" && record.mode !== "100755")
    )
      throw manifestError();
  }
  for (const list of [value.directories, value.emptyDirectories] as unknown[][])
    if (list.some((entry) => typeof entry !== "string")) throw manifestError();
  for (const list of [value.exclusions, value.omissions] as unknown[][])
    for (const entry of list) {
      if (!entry || typeof entry !== "object") throw manifestError();
      const record = entry as Record<string, unknown>;
      if (typeof record.path !== "string" || typeof record.reason !== "string")
        throw manifestError();
    }
  return value as unknown as HistoryManifest;
}

export class History {
  private readonly dataRoot: string;
  private readonly workspaces: WorkspaceRegistry;
  private readonly storeRoot: string;
  private readonly git: HistoryGit;
  private readonly debounceMs: number;
  private readonly scanIntervalMs: number;
  private readonly readAttempts: number;
  private readonly retryDelayMs: number;
  private readonly maxEntries: number;
  private readonly policy?: RecoveryPolicyStore;
  private readonly now: () => Date;
  private readonly onReadAttempt?: HistoryOptions["onReadAttempt"];
  private readonly onReadChunk?: HistoryOptions["onReadChunk"];

  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private initError: HistoryError | null = null;
  private started = false;
  private stopped = false;
  private startupTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();
  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly observationPaused = new Set<string>();
  private reconcilePromise: Promise<void> | null = null;
  private lastScanAt: string | null = null;
  private lastError: string | null = null;

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    options: HistoryOptions = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    if (
      options.storeRoot !== undefined &&
      (!isAbsolute(options.storeRoot) || options.storeRoot.includes("\0"))
    )
      throw new HistoryError(
        "UNSAFE_STORE",
        "History store must be an absolute host path",
      );
    this.storeRoot = resolve(
      options.storeRoot ?? defaultHistoryRoot(this.dataRoot),
    );
    if (options.git) {
      if (resolve(options.git.storeRoot) !== this.storeRoot)
        throw new HistoryError(
          "UNSAFE_STORE",
          "History Git boundary must use the configured store root",
        );
      this.git = options.git;
    } else {
      this.git = new HistoryGit(this.storeRoot);
    }
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.scanIntervalMs = options.scanIntervalMs ?? DEFAULT_SCAN_INTERVAL_MS;
    this.readAttempts = Math.max(
      1,
      Math.floor(options.readAttempts ?? DEFAULT_READ_ATTEMPTS),
    );
    this.retryDelayMs = Math.max(
      0,
      Math.floor(options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS),
    );
    this.maxEntries = Math.max(
      1,
      Math.floor(options.maxEntries ?? DEFAULT_MAX_ENTRIES),
    );
    this.now = options.now ?? (() => new Date());
    this.policy = options.policy;
    this.onReadAttempt = options.onReadAttempt;
    this.onReadChunk = options.onReadChunk;
  }

  private markerPath(): string {
    return join(this.storeRoot, "agent-os-history.json");
  }

  private manifestsRoot(): string {
    return join(this.storeRoot, "manifests");
  }

  private manifestPath(workspaceId: string, snapshotId: string): string {
    const workspace = validateWorkspaceId(workspaceId);
    const snapshot = validateSnapshotId(snapshotId);
    return join(this.manifestsRoot(), workspace, `${snapshot}.json`);
  }

  private refFor(workspaceId: string): string {
    return `refs/agent-os/workspaces/${validateWorkspaceId(workspaceId)}`;
  }

  private mapGitError(error: unknown, write: boolean): HistoryError {
    if (error instanceof HistoryError) return error;
    if (error instanceof GitCommandError) {
      if (error.code === "UNSAFE_STORE")
        return new HistoryError("UNSAFE_STORE", error.message, {
          cause: error,
        });
      if (error.code === "READ_LIMIT" || error.code === "OUTPUT_LIMIT")
        return new HistoryError("READ_LIMIT", error.message, { cause: error });
      if (
        error.code === "OBJECT_MISSING" ||
        error.code === "OBJECT_TYPE" ||
        error.code === "OBJECT_ID_INVALID" ||
        error.code === "OBJECT_CHECK_FAILED"
      )
        return new HistoryError("STORE_INCONSISTENT", error.message, {
          cause: error,
        });
      return new HistoryError(
        write ? "STORE_WRITE_FAILED" : "STORE_INCONSISTENT",
        error.message,
        { cause: error },
      );
    }
    return new HistoryError(
      write ? "STORE_WRITE_FAILED" : "STORE_CORRUPT",
      error instanceof Error ? error.message : "History store operation failed",
      error instanceof Error ? { cause: error } : undefined,
    );
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      try {
        await this.assertStoreOutsideWorkspaces();
        await this.prepareStore();
        await this.git.assertBare();
      } catch (error) {
        const mapped = this.mapGitError(error, true);
        this.initError = mapped;
        throw mapped;
      }
      this.initialized = true;
      this.initError = null;
    })();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async prepareStore(): Promise<void> {
    let stat: Stats | null = null;
    try {
      stat = await fs.lstat(this.storeRoot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (!stat) {
      // Ownership marker is durable before any Git initialization, so a crash
      // leaves a resumable app-owned store rather than an unmarked one.
      await this.writeMarker();
      await this.git.initBare();
      return;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new HistoryError(
        "UNSAFE_STORE",
        "History store must be a real directory",
      );

    let markerStat: Stats | null = null;
    try {
      markerStat = await fs.lstat(this.markerPath());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EACCES" || code === "EPERM")
        throw new HistoryError(
          "STORE_CORRUPT",
          "History store marker is unreadable",
        );
      if (code !== "ENOENT") throw error;
    }
    if (markerStat) {
      if (markerStat.isSymbolicLink() || !markerStat.isFile())
        throw new HistoryError(
          "UNSAFE_STORE",
          "History store marker must be a real file",
        );
      let raw: string;
      try {
        raw = await fs.readFile(this.markerPath(), "utf8");
      } catch {
        throw new HistoryError(
          "STORE_CORRUPT",
          "History store marker is unreadable",
        );
      }
      let marker: { application?: unknown; version?: unknown } | null = null;
      try {
        marker = JSON.parse(raw) as {
          application?: unknown;
          version?: unknown;
        };
      } catch {
        throw new HistoryError(
          "STORE_CORRUPT",
          "History store marker is not valid JSON",
        );
      }
      if (!marker || typeof marker !== "object" || Array.isArray(marker))
        throw new HistoryError(
          "STORE_CORRUPT",
          "History store marker has an invalid shape",
        );
      if (
        typeof marker.application !== "string" ||
        typeof marker.version !== "number"
      )
        throw new HistoryError(
          "STORE_CORRUPT",
          "History store marker has an invalid shape",
        );
      if (marker.application !== STORE_APPLICATION)
        throw new HistoryError(
          "UNSAFE_STORE",
          "Directory marker does not identify an Agent OS history store",
        );
      if (marker.version !== STORE_VERSION)
        throw new HistoryError(
          "STORE_VERSION_UNSUPPORTED",
          `History store version ${String(marker.version)} is not supported`,
        );

      await this.git.ensureHome();
      if (await this.hasBareLayout()) {
        await this.git.assertBare();
      } else {
        // Resume an app-owned bootstrap interrupted after the marker write.
        await this.git.initBare();
        await this.git.assertBare();
      }
      return;
    }

    const entries = await fs.readdir(this.storeRoot, { withFileTypes: true });
    const markerTempPrefix = `${basename(this.markerPath())}.`;
    const onlyMarkerTemps = entries.every(
      (entry) =>
        entry.isFile() &&
        entry.name.startsWith(markerTempPrefix) &&
        entry.name.endsWith(".tmp"),
    );
    if (entries.length > 0 && !onlyMarkerTemps)
      throw new HistoryError(
        "UNSAFE_STORE",
        "Refusing to adopt a non-empty directory that is not an Agent OS history store",
      );
    await this.writeMarker();
    await this.git.initBare();
  }

  private async hasBareLayout(): Promise<boolean> {
    const checks: [string, "file" | "directory"][] = [
      ["HEAD", "file"],
      ["objects", "directory"],
      ["refs", "directory"],
    ];
    for (const [name, kind] of checks) {
      try {
        const stat = await fs.lstat(join(this.storeRoot, name));
        if (
          stat.isSymbolicLink() ||
          (kind === "file" ? !stat.isFile() : !stat.isDirectory())
        )
          throw new HistoryError(
            "STORE_CORRUPT",
            `History store ${name} has an invalid shape`,
          );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
      }
    }
    return true;
  }

  private async writeAtomicFile(
    file: string,
    body: string,
    mode: number,
  ): Promise<void> {
    const directory = dirname(file);
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(temp, "w", mode);
      await handle.writeFile(body);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temp, file);
      const directoryHandle = await fs.open(directory, "r");
      try {
        // A durable checkpoint/manifest is a protected-write prerequisite. A
        // directory fsync failure must fail closed: callers refuse the
        // mutation rather than acknowledging an unverified capture.
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
  }

  private async writeMarker(): Promise<void> {
    await this.writeAtomicFile(
      this.markerPath(),
      JSON.stringify(
        { application: STORE_APPLICATION, version: STORE_VERSION },
        null,
        2,
      ) + "\n",
      0o600,
    );
  }

  private async assertStoreOutsideWorkspaces(): Promise<void> {
    const store = await canonicalForCompare(this.storeRoot);
    if (store === sep)
      throw new HistoryError(
        "UNSAFE_STORE",
        "The filesystem root cannot be a history store",
      );
    const state = await canonicalForCompare(join(this.dataRoot, "state"));
    if (pathOverlaps(store, state))
      throw new HistoryError(
        "UNSAFE_STORE",
        "History store must not overlap Agent OS state",
      );
    for (const workspace of this.workspaces.list()) {
      const root = await canonicalForCompare(workspace.root);
      if (pathOverlaps(store, root))
        throw new HistoryError(
          "UNSAFE_STORE",
          "History store must be outside every registered workspace root",
        );
    }
  }

  private validateInput(input: CheckpointInput): {
    cause: string;
    label: string | null;
    actor: string;
  } {
    if (!input || typeof input !== "object")
      throw new HistoryError(
        "INVALID_INPUT",
        "Checkpoint metadata is required",
      );
    const cause = boundedText(input.cause, "cause", 120, true);
    const actor = boundedText(input.actor, "actor", 200, true);
    const label = boundedText(input.label, "label", 200, false) || null;
    return { cause, label, actor };
  }

  private withLock<T>(workspaceId: string, task: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(workspaceId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(task);
    this.chains.set(workspaceId, next);
    void next
      .finally(() => {
        if (this.chains.get(workspaceId) === next)
          this.chains.delete(workspaceId);
      })
      .catch(() => {});
    return next;
  }

  /**
   * Coordinate external observation with a protected mutation. The returned
   * release function is idempotent; explicit checkpoints still run while
   * observation is paused, but debounced/periodic scans do not capture a
   * half-applied mutation.
   */
  async pauseObservation(workspaceId: string): Promise<() => void> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    await this.withLock(workspace, async () => {
      const timer = this.debounceTimers.get(workspace);
      if (timer) clearTimeout(timer);
      this.debounceTimers.delete(workspace);
      this.observationPaused.add(workspace);
    });
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.observationPaused.delete(workspace);
    };
  }

  async checkpoint(
    workspaceId: string,
    input: CheckpointInput,
    options: { reuseIfUnchanged?: boolean } = {},
  ): Promise<Snapshot> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    if (this.initError) throw this.initError;
    const metadata = this.validateInput(input);
    try {
      return await this.withLock(workspace, async () => {
        const latest = await this.latest(workspace);
        const snapshot = await this.captureCheckpoint(
          workspace,
          metadata,
          latest,
          options.reuseIfUnchanged ? "reuse" : "capture",
        );
        if (!snapshot)
          throw new HistoryError(
            "STORE_WRITE_FAILED",
            "Checkpoint was not created",
          );
        return snapshot;
      });
    } catch (error) {
      throw this.mapGitError(error, true);
    }
  }

  async list(workspaceId: string, path?: string): Promise<Snapshot[]> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    const filter =
      path === undefined
        ? null
        : validateWorkspacePath(path, { allowDotfiles: true });
    if (filter) assertNoGitMetadata(filter);
    try {
      const head = await this.git.resolveRef(this.refFor(workspace));
      if (!head) return [];
      const commits = await this.git.revList(head);
      const infos: CommitInfo[] = [];
      for (const commit of [...commits].reverse())
        infos.push(await this.commitInfo(workspace, commit));

      for (let index = 0; index < infos.length; index++) {
        const info = infos[index];
        const expectedParent =
          index === 0 ? null : infos[index - 1].manifest.snapshotId;
        if (info.manifest.parentId !== expectedParent)
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "Snapshot parent chain is not linear",
          );
        if (index > 0 && info.parents[0] !== infos[index - 1].commit)
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "Git parent chain does not match snapshot metadata",
          );
        if (index === 0 && info.parents.length !== 0)
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "The first checkpoint unexpectedly has a parent",
          );
      }

      let previousPresent = false;
      const selected: HistoryManifest[] = [];
      for (const info of infos) {
        const present = filter
          ? info.manifest.files.some((file) => file.path === filter)
          : true;
        if (!filter || present || previousPresent) selected.push(info.manifest);
        if (filter) previousPresent = present;
      }
      return selected.reverse().map((manifest) => this.toSnapshot(manifest));
    } catch (error) {
      throw this.mapGitError(error, false);
    }
  }

  async readFile(
    workspaceId: string,
    snapshotId: string,
    path: string,
    options: { maxBytes?: number } = {},
  ): Promise<Buffer | null> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    const snapshot = validateSnapshotId(snapshotId);
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    const limit = options.maxBytes;
    if (
      limit !== undefined &&
      (!Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > SNAPSHOT_FILE_READ_MAX)
    )
      throw new HistoryError(
        "INVALID_INPUT",
        `maxBytes must be between 1 and ${SNAPSHOT_FILE_READ_MAX}`,
      );
    try {
      const manifest = await this.readManifestFile(workspace, snapshot);
      if (!manifest)
        throw new HistoryError(
          "SNAPSHOT_NOT_FOUND",
          "Snapshot manifest was not found",
        );
      const file = manifest.files.find((entry) => entry.path === relative);
      if (!file) return null;
      const checked = await this.git.batchCheck([file.oid]);
      const info = checked.get(file.oid);
      if (!info || info.type !== "blob")
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Snapshot blob object is missing or is not a blob",
        );
      if (info.size !== file.size)
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Snapshot manifest size does not match the stored blob",
        );
      if (limit !== undefined && info.size > limit)
        throw new HistoryError(
          "READ_LIMIT",
          `${relative} is ${info.size} bytes, over the ${limit}-byte snapshot read limit`,
          undefined,
          { size: info.size, limit, path: relative, snapshotId: snapshot },
        );
      const bytes = await this.git.readBlob(
        file.oid,
        limit === undefined ? info.size : limit,
      );
      if (bytes.length !== file.size || gitBlobHash(bytes) !== file.oid)
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Snapshot blob bytes do not match the recorded object id",
        );
      return bytes;
    } catch (error) {
      throw this.mapGitError(error, false);
    }
  }

  /**
   * Snapshot metadata without reading an oversized blob. Small blobs are
   * classified from their bytes; larger ones use the extension guess.
   */
  async fileMetadata(
    workspaceId: string,
    snapshotId: string,
    path: string,
  ): Promise<SnapshotFileMetadata | null> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    const snapshot = validateSnapshotId(snapshotId);
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    try {
      const manifest = await this.readManifestFile(workspace, snapshot);
      if (!manifest)
        throw new HistoryError(
          "SNAPSHOT_NOT_FOUND",
          "Snapshot manifest was not found",
        );
      const file = manifest.files.find((entry) => entry.path === relative);
      if (!file) return null;
      const checked = await this.git.batchCheck([file.oid]);
      const info = checked.get(file.oid);
      if (!info || info.type !== "blob")
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Snapshot blob object is missing or is not a blob",
        );
      if (info.size !== file.size)
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Snapshot manifest size does not match the stored blob",
        );
      let kind: "text" | "binary" = kindForMetadata(relative);
      let revision: string | null = null;
      let revisionDeferred = true;
      if (info.size <= SNAPSHOT_METADATA_HASH_MAX) {
        const bytes = await this.git.readBlob(file.oid, info.size);
        if (bytes.length !== file.size || gitBlobHash(bytes) !== file.oid)
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "Snapshot blob bytes do not match the recorded object id",
          );
        if (bytes.length <= SNAPSHOT_CLASSIFY_BYTES)
          kind = classifyFile(relative, bytes).kind;
        revision = hashBytes(bytes);
        revisionDeferred = false;
      }
      return {
        snapshotId: snapshot,
        path: relative,
        kind,
        size: info.size,
        mediaType: mediaTypeFor(relative, kind),
        revision,
        revisionDeferred,
      };
    } catch (error) {
      throw this.mapGitError(error, false);
    }
  }

  private async capturePolicy(workspaceId: string): Promise<PolicyCapture> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    if (!this.policy) return { reviewed: true, signature: "", includes: [] };
    try {
      return await this.policy.captureSnapshot(workspace);
    } catch (error) {
      if (error instanceof RecoveryPolicyError)
        throw new HistoryError("POLICY_UNAVAILABLE", error.message);
      throw error;
    }
  }

  /** Capture gate state; only an exact saved reviewed policy admits capture. */
  async policyReview(
    workspaceId: string,
  ): Promise<{ reviewed: boolean; signature: string }> {
    const snapshot = await this.capturePolicy(workspaceId);
    return { reviewed: snapshot.reviewed, signature: snapshot.signature };
  }

  async assertPolicyReviewed(workspaceId: string): Promise<void> {
    const snapshot = await this.capturePolicy(workspaceId);
    if (!snapshot.reviewed)
      throw new HistoryError(
        "POLICY_REVIEW_REQUIRED",
        "Recovery policy review is required before any checkpoint or protected write.",
      );
  }

  /** Current deliberate include overrides, used by preview binding. */
  async policyIncludes(workspaceId: string): Promise<string[]> {
    return (await this.capturePolicy(workspaceId)).includes;
  }

  async usage(
    workspaceId: string,
  ): Promise<{ bytes: number; snapshots: number }> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    try {
      let bytes = 0;
      let snapshots = 0;
      const head = await this.git.resolveRef(this.refFor(workspace));
      if (head) {
        snapshots = (await this.git.revList(head)).length;
        const objects = await this.git.revListObjects(head);
        for (let offset = 0; offset < objects.length; offset += 2000) {
          const chunk = objects.slice(offset, offset + 2000);
          const checked = await this.git.batchCheck(chunk);
          if (checked.size !== new Set(chunk).size)
            throw new HistoryError(
              "STORE_INCONSISTENT",
              "A reachable history object is missing",
            );
          for (const info of checked.values()) bytes += info.size;
        }
      }
      const directory = join(this.manifestsRoot(), workspace);
      let entries: import("node:fs").Dirent[] = [];
      try {
        entries = await fs.readdir(directory, { withFileTypes: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
        const stat = await fs.stat(join(directory, entry.name));
        bytes += stat.size;
      }
      return { bytes, snapshots };
    } catch (error) {
      throw this.mapGitError(error, false);
    }
  }

  async manifest(
    workspaceId: string,
    snapshotId: string,
  ): Promise<HistoryManifest | null> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    return this.readManifestFile(workspace, validateSnapshotId(snapshotId));
  }

  /**
   * Read trust for restore: a manifest is only usable when its named commit
   * agrees with the commit message, parent chain and the actual stored tree.
   * This prevents an orphaned/forged manifest file from authorising bytes.
   */
  async verifySnapshot(
    workspaceId: string,
    snapshotId: string,
  ): Promise<HistoryManifest> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    const snapshot = validateSnapshotId(snapshotId);
    try {
      const manifest = await this.readManifestFile(workspace, snapshot);
      if (!manifest)
        throw new HistoryError(
          "SNAPSHOT_NOT_FOUND",
          "Snapshot manifest was not found",
        );
      const text = await this.git.readCommit(manifest.commit);
      const tree = /^tree ([0-9a-f]{40})$/m.exec(text)?.[1];
      const parents = [...text.matchAll(/^parent ([0-9a-f]{40})$/gm)].map(
        (match) => match[1],
      );
      const messageSnapshot = /^Agent-OS-Snapshot: ([0-9a-f-]{36})$/m.exec(
        text,
      )?.[1];
      const messageWorkspace = /^Agent-OS-Workspace: ([^\n]+)$/m.exec(
        text,
      )?.[1];
      if (
        !tree ||
        !messageSnapshot ||
        messageSnapshot !== snapshot ||
        messageWorkspace !== workspace ||
        tree !== manifest.tree ||
        parents.length > 1 ||
        (parents.length === 0 && manifest.parentId !== null) ||
        (parents.length === 1 && manifest.parentId === null)
      )
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Commit and manifest metadata disagree",
        );
      if (manifest.parentId) {
        const parent = await this.readManifestFile(
          workspace,
          validateSnapshotId(manifest.parentId),
        );
        if (!parent || parent.commit !== parents[0])
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "Snapshot parent metadata does not match the stored commit",
          );
      }

      const treeEntries = await this.git.listTreeFiles(manifest.tree);
      if (treeEntries.length !== manifest.files.length)
        throw new HistoryError(
          "STORE_INCONSISTENT",
          "Stored tree does not match the snapshot manifest",
        );
      const expected = new Map(
        manifest.files.map((file) => [file.path, file] as const),
      );
      for (const entry of treeEntries) {
        const file = expected.get(entry.path);
        if (
          !file ||
          entry.type !== "blob" ||
          entry.oid !== file.oid ||
          entry.mode !== file.mode
        )
          throw new HistoryError(
            "STORE_INCONSISTENT",
            "Stored tree does not match the snapshot manifest",
          );
      }
      await this.git.assertObjects([
        { oid: manifest.commit, type: "commit" },
        { oid: manifest.tree, type: "tree" },
        ...manifest.files.map((file) => ({
          oid: file.oid,
          type: "blob" as const,
        })),
      ]);
      return manifest;
    } catch (error) {
      throw this.mapGitError(error, false);
    }
  }

  /**
   * Explicit destructive purge. It removes the workspace ref and manifests so
   * no snapshot is reachable; object bytes may remain until store maintenance.
   * Never claimed as secure erasure and never run automatically.
   */
  async purge(
    workspaceId: string,
    expectedHead?: string | null,
  ): Promise<{
    snapshots: number;
    bytes: number;
    unreachableObjects: boolean;
  }> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    if (this.initError) throw this.initError;
    try {
      return await this.withLock(workspace, async () => {
        const head = await this.git.resolveRef(this.refFor(workspace));
        const currentHead = head
          ? (await this.commitInfo(workspace, head)).manifest.snapshotId
          : null;
        if (expectedHead !== undefined && currentHead !== expectedHead)
          throw new HistoryError(
            "STALE_PURGE",
            "History changed since this purge preview; review the current snapshots again.",
          );
        let snapshots = 0;
        let bytes = 0;
        if (head) {
          snapshots = (await this.git.revList(head)).length;
          bytes = (await this.usage(workspace)).bytes;
          await this.git.deleteRef(this.refFor(workspace), head);
        }
        const manifests = join(this.manifestsRoot(), workspace);
        await fs.rm(manifests, { recursive: true, force: true });
        const remaining = await this.git.resolveRef(this.refFor(workspace));
        if (remaining)
          throw new HistoryError(
            "STORE_WRITE_FAILED",
            "History purge could not remove the workspace ref",
          );
        return { snapshots, bytes, unreachableObjects: true };
      });
    } catch (error) {
      throw this.mapGitError(error, true);
    }
  }

  policyExclusions(): string[] {
    return [...RECOVERY_POLICY_EXCLUSIONS];
  }

  async health(): Promise<HistoryHealth> {
    if (this.initError)
      return {
        ok: false,
        detail: this.initError.message,
        version: STORE_VERSION as 1,
        exclusions: this.policyExclusions(),
        limitations: [...RECOVERY_OBSERVATION_LIMITATIONS],
        lastScanAt: this.lastScanAt,
        lastError: this.lastError,
      };
    let ok = true;
    let detail = "History store is writable";
    try {
      await this.git.assertBare();
      for (const path of [
        this.storeRoot,
        join(this.storeRoot, "objects"),
        join(this.storeRoot, "refs"),
      ]) {
        const stat = await fs.stat(path);
        if (!stat.isDirectory())
          throw new Error("History store component is not a directory");
      }
      await fs.access(join(this.storeRoot, "objects"), constants.W_OK);
    } catch {
      ok = false;
      detail = "History store is not writable or is corrupt";
    }
    return {
      ok,
      detail,
      version: STORE_VERSION as 1,
      exclusions: this.policyExclusions(),
      limitations: [...RECOVERY_OBSERVATION_LIMITATIONS],
      lastScanAt: this.lastScanAt,
      lastError: this.lastError,
    };
  }

  async reconcile(): Promise<void> {
    if (this.reconcilePromise) return this.reconcilePromise;
    this.reconcilePromise = (async () => {
      this.lastError = null;
      for (const workspace of this.workspaces.list()) {
        try {
          await this.observeNow(workspace.id);
        } catch (error) {
          this.lastError = errorDetail(error).slice(0, 500);
        }
      }
      this.lastScanAt = this.now().toISOString();
    })().finally(() => {
      this.reconcilePromise = null;
    });
    return this.reconcilePromise;
  }

  observe(workspaceId: string): void {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    if (this.stopped) return;
    const existing = this.debounceTimers.get(workspace);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(workspace);
      void this.observeNow(workspace).catch((error) => {
        this.lastError = errorDetail(error).slice(0, 500);
      });
    }, this.debounceMs);
    timer.unref();
    this.debounceTimers.set(workspace, timer);
  }

  async observeNow(workspaceId: string): Promise<Snapshot | null> {
    const workspace = validateWorkspaceId(workspaceId);
    this.workspaces.get(workspace);
    if (this.stopped) return null;
    if (this.observationPaused.has(workspace)) return null;
    if (this.initError) throw this.initError;
    try {
      const policy = await this.capturePolicy(workspace);
      if (!policy.reviewed) return null;
      return await this.withLock(workspace, async () => {
        if (this.observationPaused.has(workspace)) return null;
        const latest = await this.latest(workspace);
        return this.captureCheckpoint(
          workspace,
          { cause: "observation", label: null, actor: "agent-os" },
          latest,
          "skip",
          policy,
        );
      });
    } catch (error) {
      throw this.mapGitError(error, true);
    }
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    const startup = setTimeout(() => {
      this.startupTimer = null;
      void this.init()
        .then(() => this.reconcile())
        .catch((error) => {
          this.lastError = errorDetail(error).slice(0, 500);
        });
    }, 0);
    startup.unref();
    this.startupTimer = startup;
    if (this.scanIntervalMs > 0) {
      this.intervalTimer = setInterval(() => {
        void this.init()
          .then(() => this.reconcile())
          .catch((error) => {
            this.lastError = errorDetail(error).slice(0, 500);
          });
      }, this.scanIntervalMs);
      this.intervalTimer.unref();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.started = false;
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.startupTimer = null;
    this.intervalTimer = null;
    for (const timer of this.debounceTimers.values()) clearTimeout(timer);
    this.debounceTimers.clear();
    const pending: Promise<unknown>[] = [...this.chains.values()];
    if (this.initPromise) pending.push(this.initPromise.catch(() => {}));
    if (this.reconcilePromise) pending.push(this.reconcilePromise);
    await Promise.allSettled(pending);
  }

  private async latest(workspaceId: string): Promise<HistoryManifest | null> {
    const commit = await this.git.resolveRef(this.refFor(workspaceId));
    if (!commit) return null;
    const info = await this.commitInfo(workspaceId, commit);
    return info.manifest;
  }

  private async commitInfo(
    workspaceId: string,
    commit: string,
  ): Promise<CommitInfo> {
    const text = await this.git.readCommit(commit);
    const tree = /^tree ([0-9a-f]{40})$/m.exec(text)?.[1];
    const parents = [...text.matchAll(/^parent ([0-9a-f]{40})$/gm)].map(
      (match) => match[1],
    );
    const snapshotId = /^Agent-OS-Snapshot: ([0-9a-f-]{36})$/m.exec(text)?.[1];
    if (!tree || !snapshotId || parents.length > 1) throw manifestError();
    const manifest = await this.readManifestFile(workspaceId, snapshotId);
    if (!manifest) throw manifestError();
    if (
      manifest.commit !== commit ||
      manifest.tree !== tree ||
      (parents.length === 0 && manifest.parentId !== null) ||
      (parents.length === 1 && manifest.parentId === null)
    )
      throw new HistoryError(
        "STORE_INCONSISTENT",
        "Commit and manifest metadata disagree",
      );
    return { commit, tree, parents, manifest };
  }

  private async readManifestFile(
    workspaceId: string,
    snapshotId: string,
  ): Promise<HistoryManifest | null> {
    const file = this.manifestPath(workspaceId, snapshotId);
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw manifestError();
    }
    return validateManifest(parsed, workspaceId);
  }

  private async writeManifest(manifest: HistoryManifest): Promise<void> {
    const file = this.manifestPath(manifest.workspaceId, manifest.snapshotId);
    await this.writeAtomicFile(
      file,
      JSON.stringify(manifest, null, 2) + "\n",
      0o600,
    );
  }

  private async captureCheckpoint(
    workspaceId: string,
    metadata: { cause: string; label: string | null; actor: string },
    latest: HistoryManifest | null,
    /**
     * `capture` always writes a commit (an explicit checkpoint). `skip`
     * returns null when the workspace is unchanged since the latest snapshot
     * (periodic observation). `reuse` returns that snapshot instead: it *is*
     * the pre-change state, so a save does not need a commit pair to undo the
     * change that follows it.
     */
    whenUnchanged: "capture" | "skip" | "reuse",
    policy?: PolicyCapture,
  ): Promise<Snapshot | null> {
    const admitted = policy ?? (await this.capturePolicy(workspaceId));
    if (!admitted.reviewed)
      throw new HistoryError(
        "POLICY_REVIEW_REQUIRED",
        "Recovery policy review is required before any checkpoint or protected write.",
      );
    const capture = await this.captureWorkspace(workspaceId, admitted.includes);
    if (
      whenUnchanged !== "capture" &&
      latest &&
      capture.signature === latest.signature
    )
      return whenUnchanged === "reuse" ? this.toSnapshot(latest) : null;

    const snapshotId = randomUUID();
    const createdAt = this.now().toISOString();
    const message = [
      "Agent OS checkpoint",
      "",
      `Agent-OS-Snapshot: ${snapshotId}`,
      `Agent-OS-Workspace: ${workspaceId}`,
      "",
    ].join("\n");
    const commit = await this.git.commitTree({
      tree: capture.tree,
      parent: latest?.commit ?? null,
      message,
      createdAt,
    });
    await this.git.assertObjects([
      { oid: commit, type: "commit" },
      { oid: capture.tree, type: "tree" },
      ...capture.files.map((file) => ({
        oid: file.oid,
        type: "blob" as const,
      })),
    ]);

    const manifest: HistoryManifest = {
      version: MANIFEST_VERSION,
      snapshotId,
      workspaceId,
      parentId: latest?.snapshotId ?? null,
      commit,
      tree: capture.tree,
      createdAt,
      cause: metadata.cause,
      label: metadata.label,
      actor: metadata.actor,
      signature: capture.signature,
      files: capture.files,
      directories: capture.directories,
      emptyDirectories: capture.emptyDirectories,
      exclusions: capture.exclusions,
      omissions: capture.omissions,
    };
    await this.writeManifest(manifest);
    const verified = await this.readManifestFile(workspaceId, snapshotId);
    if (!verified || verified.signature !== capture.signature)
      throw new HistoryError(
        "STORE_WRITE_FAILED",
        "Checkpoint manifest could not be verified",
      );

    await this.git.updateRef(
      this.refFor(workspaceId),
      commit,
      latest?.commit ?? ZERO_SHA,
    );
    const resolved = await this.git.resolveRef(this.refFor(workspaceId));
    if (resolved !== commit)
      throw new HistoryError(
        "STORE_WRITE_FAILED",
        "Checkpoint ref could not be verified",
      );
    return this.toSnapshot(manifest);
  }

  private toSnapshot(manifest: HistoryManifest): Snapshot {
    return {
      id: manifest.snapshotId,
      workspaceId: manifest.workspaceId,
      parentId: manifest.parentId,
      createdAt: manifest.createdAt,
      cause: manifest.cause,
      label: manifest.label,
    };
  }

  private async captureWorkspace(
    workspaceId: string,
    includes: string[],
  ): Promise<Capture> {
    const workspace = this.workspaces.get(workspaceId);
    const root = resolve(workspace.root);
    let stat: Stats;
    try {
      stat = await fs.lstat(root);
    } catch {
      throw new HistoryError(
        "UNREADABLE_SOURCE",
        "Workspace root is not readable",
      );
    }
    if (stat.isSymbolicLink() || !stat.isDirectory())
      throw new HistoryError(
        "UNREADABLE_SOURCE",
        "Workspace root is not a real directory",
      );
    const state: CaptureState = {
      files: [],
      directories: [],
      emptyDirectories: [],
      exclusions: [],
      omissions: [],
      entries: 0,
    };
    const tree = await this.captureDirectory(
      Buffer.from(root, "utf8"),
      [],
      0,
      state,
      includes,
    );
    state.files.sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    );
    state.directories.sort();
    state.emptyDirectories.sort();
    state.exclusions.sort((a, b) => (a.path < b.path ? -1 : 1));
    state.omissions.sort((a, b) => (a.path < b.path ? -1 : 1));
    return {
      tree: tree.oid,
      files: state.files,
      directories: state.directories,
      emptyDirectories: state.emptyDirectories,
      exclusions: state.exclusions,
      omissions: state.omissions,
      signature: this.captureSignature(state),
    };
  }

  private captureSignature(state: CaptureState): string {
    const hash = createHash("sha256");
    for (const file of state.files)
      hash.update(`F\0${file.path}\0${file.mode}\0${file.oid}\0${file.size}\n`);
    for (const directory of state.directories) hash.update(`D\0${directory}\n`);
    for (const directory of state.emptyDirectories)
      hash.update(`E\0${directory}\n`);
    for (const exclusion of state.exclusions)
      hash.update(`X\0${exclusion.path}\0${exclusion.reason}\n`);
    for (const omission of state.omissions)
      hash.update(`O\0${omission.path}\0${omission.reason}\n`);
    return hash.digest("hex");
  }

  private async captureDirectory(
    directory: Buffer,
    segments: string[],
    depth: number,
    state: CaptureState,
    includes: string[],
  ): Promise<{ oid: string; rawCount: number }> {
    if (depth > MAX_DEPTH)
      throw new HistoryError(
        "CAPTURE_LIMIT",
        `Workspace directory depth exceeds the ${MAX_DEPTH}-level limit at ${segments.join("/") || "../index"}`,
      );
    let names: Buffer[];
    try {
      names = await fs.readdir(directory, { encoding: "buffer" });
    } catch {
      throw new HistoryError(
        "UNREADABLE_SOURCE",
        "A workspace directory is not readable",
      );
    }
    names.sort(Buffer.compare);
    if (names.length > this.maxEntries)
      throw new HistoryError(
        "CAPTURE_LIMIT",
        `Workspace directory ${segments.join("/") || "../index"} exceeds the ${this.maxEntries}-entry capture limit`,
      );
    const entries: GitTreeEntry[] = [];
    for (const name of names) {
      let text: string;
      try {
        text = NAME_DECODER.decode(name);
      } catch {
        throw new HistoryError(
          "UNSUPPORTED_FILENAME",
          "A workspace filename is not valid UTF-8 and cannot be captured safely",
        );
      }
      const path = [...segments, text].join("/");
      state.entries += 1;
      if (state.entries > this.maxEntries)
        throw new HistoryError(
          "CAPTURE_LIMIT",
          `Workspace entry ${path} exceeds the ${this.maxEntries}-entry checkpoint limit`,
        );
      const exclusion = recoveryExclusionReason(path, includes);
      const absolute = joinBytes(directory, name);
      let stat: Stats;
      try {
        stat = await fs.lstat(absolute);
      } catch {
        throw new HistoryError(
          "UNREADABLE_SOURCE",
          `A workspace entry could not be read: ${path}`,
        );
      }
      if (exclusion) {
        state.exclusions.push({ path, reason: exclusion });
        // An ordinary excluded ancestor may still contain an explicitly
        // included descendant. Descend without admitting unrelated siblings,
        // and never cross Git metadata, app state or symlinks.
        if (
          stat.isDirectory() &&
          !stat.isSymbolicLink() &&
          includeMayMatchDescendant(path, includes)
        ) {
          state.directories.push(path);
          const child = await this.captureDirectory(
            absolute,
            [...segments, text],
            depth + 1,
            state,
            includes,
          );
          if (child.rawCount === 0) state.emptyDirectories.push(path);
          entries.push({
            mode: "40000",
            type: "tree",
            oid: child.oid,
            name,
          });
        }
        continue;
      }
      if (stat.isSymbolicLink()) {
        state.omissions.push({
          path,
          reason: "Symlinks are not followed",
        });
        continue;
      }
      if (stat.isDirectory()) {
        state.directories.push(path);
        const child = await this.captureDirectory(
          absolute,
          [...segments, text],
          depth + 1,
          state,
          includes,
        );
        if (child.rawCount === 0) state.emptyDirectories.push(path);
        entries.push({
          mode: "40000",
          type: "tree",
          oid: child.oid,
          name,
        });
        continue;
      }
      if (stat.isFile()) {
        const read = await this.readStable(absolute, path);
        state.files.push({
          path,
          oid: read.oid,
          size: read.size,
          mode: read.mode,
        });
        entries.push({
          mode: read.mode,
          type: "blob",
          oid: read.oid,
          name,
        });
        continue;
      }
      state.omissions.push({
        path,
        reason: "Not a regular file or directory",
      });
    }
    const oid = await this.git.writeTree(entries);
    return { oid, rawCount: names.length };
  }

  private async readStable(
    absolute: Buffer,
    relative: string,
  ): Promise<{ oid: string; size: number; mode: "100644" | "100755" }> {
    let lastReason = "file changed while being read";
    for (let attempt = 1; attempt <= this.readAttempts; attempt++) {
      let handle: FileHandle | null = null;
      try {
        const before = await fs.lstat(absolute, { bigint: true });
        if (before.isSymbolicLink())
          throw new HistoryError(
            "UNSTABLE_READ",
            `A workspace file became a symlink: ${relative}`,
          );
        if (!before.isFile())
          throw new HistoryError(
            "UNREADABLE_SOURCE",
            `A workspace entry is not a regular file: ${relative}`,
          );
        handle = await fs.open(absolute, constants.O_RDONLY | NOFOLLOW);
        const pre = await handle.stat({ bigint: true });
        const counter = { bytes: 0 };
        const oid = await this.git.hashObjectStream(
          this.readChunks(handle, relative, counter),
        );
        if (this.onReadAttempt) await this.onReadAttempt(relative, attempt);
        const post = await handle.stat({ bigint: true });
        const after = await fs
          .lstat(absolute, { bigint: true })
          .catch(() => null);
        if (
          sameStat(before, pre) &&
          sameStat(pre, post) &&
          after !== null &&
          sameStat(pre, after) &&
          BigInt(counter.bytes) === post.size
        )
          return {
            oid,
            size: Number(post.size),
            mode: (Number(pre.mode) & 0o111) === 0 ? "100644" : "100755",
          };
        lastReason = "file changed while being read";
      } catch (error) {
        if (error instanceof HistoryError) throw error;
        if (error instanceof GitCommandError) throw error;
        if (error instanceof SourceReadFailure) {
          const original = error.original as NodeJS.ErrnoException;
          if (typeof original?.code !== "string")
            throw original instanceof Error ? original : error;
          lastReason =
            original.code === "ELOOP"
              ? "a symlink was encountered"
              : "file was unreadable";
        } else {
          const code = (error as NodeJS.ErrnoException).code;
          if (typeof code !== "string") throw error;
          lastReason =
            code === "ELOOP"
              ? "a symlink was encountered"
              : "file was unreadable";
        }
      } finally {
        if (handle) await handle.close().catch(() => {});
      }
      if (attempt < this.readAttempts)
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
    }
    throw new HistoryError(
      "UNSTABLE_READ",
      `Could not capture stable bytes for ${relative}: ${lastReason}`,
    );
  }

  private async *readChunks(
    handle: FileHandle,
    relative: string,
    counter: { bytes: number },
  ): AsyncGenerator<Buffer> {
    let chunk = 0;
    try {
      while (true) {
        const buffer = Buffer.allocUnsafe(READ_CHUNK_BYTES);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (!bytesRead) return;
        counter.bytes += bytesRead;
        chunk += 1;
        if (this.onReadChunk)
          await this.onReadChunk(relative, chunk, counter.bytes);
        yield buffer.subarray(0, bytesRead);
      }
    } catch (error) {
      if (error instanceof SourceReadFailure) throw error;
      throw new SourceReadFailure(error);
    }
  }
}
