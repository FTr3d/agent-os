import { constants, promises as fs } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type {
  HistoryPurgePreview,
  HistoryPurgeResult,
  RecoveryHealth,
  RestoreChange,
  RestorePreview,
  Snapshot,
  WorkspaceFile,
} from "../shared/types.js";
import {
  ApiError,
  WorkspaceFiles,
  WorkspaceRegistry,
  assertNoGitMetadata,
  classifyFile,
  hashBytes,
  isTextBytes,
  resolveContained,
  validateWorkspacePath,
} from "./files.js";
import { History, HistoryError, type HistoryManifest } from "./history.js";
import { recoveryExclusionReason } from "./workspace.js";

const JOURNAL_VERSION = 1;
const JOURNAL_DIR = "recovery";
const PREVIEW_TTL_MS = 5 * 60_000;
const MAX_SCAN_DEPTH = 128;
const MAX_SCAN_ENTRIES = 100_000;
const MAX_DIFF_LINES = 4000;
const MAX_DIFF_BYTES = 64 * 1024;
const MAX_REFERENCE_FILES = 5000;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

export type RecoveryIntent = {
  cause: string;
  actor?: string;
  label?: string | null;
};

export type RecoveryOptions = {
  previewTtlMs?: number;
  /** Test/telemetry hook after a restore file and its journal progress commit. */
  afterRestoreFile?: (path: string, applied: number) => Promise<void>;
  now?: () => Date;
};

type CurrentFile = {
  path: string;
  revision: string;
  kind: "text" | "binary";
  mode: "100644" | "100755";
  bytes: Buffer;
};

type CurrentScan = {
  files: Map<string, CurrentFile>;
  /** Workspace-relative repo roots; "" means the workspace root itself. */
  repositories: Set<string>;
};

type PlanChange = RestoreChange & {
  /** Stored blob object id, used to verify bytes before writing. */
  targetOid: string;
  /** Tree mode; restore preserves executable bit. */
  mode: "100644" | "100755";
};

type PreviewRecord = {
  preview: RestorePreview;
  whole: boolean;
  snapshotId: string;
  path: string | null;
  changes: PlanChange[];
  expected: Map<string, string | null>;
  policy: string;
  expiresAtMs: number;
};

type PurgeRecord = {
  preview: HistoryPurgePreview;
  expiresAtMs: number;
};

type JournalChange = {
  path: string;
  action: "add" | "change" | "remove";
  kind: "text" | "binary";
  beforeRevision: string | null;
  targetRevision: string | null;
  targetOid: string | null;
  mode: "100644" | "100755" | null;
};

type Journal = {
  version: 1;
  id: string;
  workspaceId: string;
  kind: "mutation" | "restore";
  phase:
    | "prepared"
    | "mutating"
    | "applying"
    | "post-checkpoint"
    | "recovery-required"
    | "complete";
  intent: { cause: string; actor: string; label: string | null };
  createdAt: string;
  updatedAt: string;
  preSnapshotId: string | null;
  postSnapshotId: string | null;
  error: string | null;
  restore: {
    snapshotId: string;
    path: string | null;
    confirmWorkspace: boolean;
    changes: JournalChange[];
    applied: string[];
  } | null;
};

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function detail(error: unknown): string {
  if (error instanceof HistoryError) return `${error.code}: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

function nowIso(now: () => Date): string {
  return now().toISOString();
}

function revisionOf(file: CurrentFile | null): string | null {
  return file?.revision ?? null;
}

function modeOf(stat: Stats): "100644" | "100755" {
  return (stat.mode & 0o111) === 0 ? "100644" : "100755";
}

function sameStat(a: Stats, b: Stats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeMs === b.mtimeMs &&
    a.ctimeMs === b.ctimeMs &&
    a.mode === b.mode
  );
}

/** Bounded line diff; null means no text diff is available. */
function textDiff(
  path: string,
  before: Buffer,
  after: Buffer,
): { diff: string | null; warning: string | null } {
  if (!isTextBytes(before, true) || !isTextBytes(after, true))
    return {
      diff: null,
      warning: `${path} changes binary or mixed bytes; no text diff is available.`,
    };
  const oldLines = before.toString("utf8").split(/\r?\n/);
  const newLines = after.toString("utf8").split(/\r?\n/);
  if (oldLines.length + newLines.length > MAX_DIFF_LINES)
    return {
      diff: null,
      warning: `${path} exceeds the ${MAX_DIFF_LINES}-line preview diff bound; restore still applies the exact bytes.`,
    };
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  )
    start++;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd--;
    newEnd--;
  }
  const context = 3;
  const from = Math.max(0, start - context);
  const toOld = Math.min(oldLines.length, oldEnd + context);
  const toNew = Math.min(newLines.length, newEnd + context);
  const lines = [
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -${from + 1},${toOld - from} +${from + 1},${toNew - from} @@`,
  ];
  for (let index = from; index < start; index++) lines.push(` ${oldLines[index]}`);
  for (let index = start; index < oldEnd; index++) lines.push(`-${oldLines[index]}`);
  for (let index = start; index < newEnd; index++) lines.push(`+${newLines[index]}`);
  for (let index = oldEnd; index < toOld; index++)
    lines.push(` ${oldLines[index]}`);
  let diff = lines.join("\n") + "\n";
  let warning: string | null = null;
  if (Buffer.byteLength(diff) > MAX_DIFF_BYTES) {
    diff = diff.slice(0, MAX_DIFF_BYTES);
    warning = `${path} diff was truncated at ${MAX_DIFF_BYTES} bytes; restore still applies the exact bytes.`;
  }
  return { diff, warning };
}

export class Recovery {
  private readonly dataRoot: string;
  private readonly workspaces: WorkspaceRegistry;
  private readonly files: WorkspaceFiles;
  private readonly history: History;
  private readonly journalRoot: string;
  private readonly now: () => Date;
  private readonly previewTtlMs: number;
  private readonly afterRestoreFile?: RecoveryOptions["afterRestoreFile"];

  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly previews = new Map<string, PreviewRecord>();
  private readonly purges = new Map<string, PurgeRecord>();
  private readonly blocked = new Set<string>();
  private readonly pending = new Map<string, number>();
  private globalJournalUnsafe: string | null = null;
  private initialized = false;

  constructor(
    dataRoot: string,
    workspaces: WorkspaceRegistry,
    files: WorkspaceFiles,
    history: History,
    options: RecoveryOptions = {},
  ) {
    this.dataRoot = resolve(dataRoot);
    this.workspaces = workspaces;
    this.files = files;
    this.history = history;
    this.journalRoot = join(this.dataRoot, "state", JOURNAL_DIR);
    this.now = options.now ?? (() => new Date());
    const ttl = options.previewTtlMs ?? PREVIEW_TTL_MS;
    if (!Number.isSafeInteger(ttl) || ttl <= 0)
      throw new ApiError(400, "previewTtlMs must be a positive integer");
    this.previewTtlMs = ttl;
    this.afterRestoreFile = options.afterRestoreFile;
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

  private bump(workspaceId: string, by: number): void {
    const next = Math.max(0, (this.pending.get(workspaceId) ?? 0) + by);
    if (next === 0) this.pending.delete(workspaceId);
    else this.pending.set(workspaceId, next);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await fs.mkdir(this.journalRoot, { recursive: true, mode: 0o700 });
    let entries: Dirent[];
    try {
      entries = await fs.readdir(this.journalRoot, { withFileTypes: true });
    } catch (error) {
      this.globalJournalUnsafe = `Recovery journal directory is unreadable: ${detail(error)}`;
      return;
    }
    const journals: Journal[] = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const file = join(this.journalRoot, entry.name);
      try {
        const raw = await fs.readFile(file, "utf8");
        journals.push(this.validateJournal(JSON.parse(raw)));
      } catch (error) {
        this.globalJournalUnsafe = `Recovery journal ${entry.name} is unreadable or invalid: ${detail(error)}`;
        return;
      }
    }
    for (const journal of journals) this.bump(journal.workspaceId, 1);
    for (const journal of journals) {
      try {
        await this.withLock(journal.workspaceId, () =>
          this.resolveJournal(journal),
        );
      } catch (error) {
        this.blocked.add(journal.workspaceId);
        journal.phase = "recovery-required";
        journal.error = detail(error);
        journal.updatedAt = nowIso(this.now);
        await this.writeJournal(journal).catch(() => {});
      }
    }
  }

  private validateJournal(raw: unknown): Journal {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new Error("journal must be an object");
    const value = raw as Partial<Journal>;
    if (
      value.version !== JOURNAL_VERSION ||
      typeof value.id !== "string" ||
      typeof value.workspaceId !== "string" ||
      (value.kind !== "mutation" && value.kind !== "restore") ||
      typeof value.phase !== "string" ||
      !value.intent ||
      typeof value.intent.cause !== "string" ||
      typeof value.intent.actor !== "string" ||
      typeof value.createdAt !== "string" ||
      typeof value.updatedAt !== "string"
    )
      throw new Error("journal shape is invalid");
    this.workspaces.get(value.workspaceId);
    if (value.kind === "restore") {
      const restore = value.restore;
      if (
        !restore ||
        typeof restore.snapshotId !== "string" ||
        !Array.isArray(restore.changes) ||
        !Array.isArray(restore.applied)
      )
        throw new Error("restore journal is invalid");
      for (const change of restore.changes) {
        if (
          !change ||
          typeof change.path !== "string" ||
          typeof change.action !== "string" ||
          typeof change.kind !== "string"
        )
          throw new Error("restore journal change is invalid");
      }
    }
    return value as Journal;
  }

  private journalPath(id: string): string {
    return join(this.journalRoot, `journal-${id}.json`);
  }

  private async writeJournal(journal: Journal): Promise<void> {
    journal.updatedAt = nowIso(this.now);
    await fs.mkdir(this.journalRoot, { recursive: true, mode: 0o700 });
    const file = this.journalPath(journal.id);
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", 0o600);
      await handle.writeFile(JSON.stringify(journal, null, 2) + "\n");
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temp, file);
      const directoryHandle = await fs.open(this.journalRoot, "r");
      try {
        // Journal durability is a prerequisite for every side effect. A
        // directory fsync failure must refuse the write, not warn.
        await directoryHandle.sync();
      } finally {
        await directoryHandle.close();
      }
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
  }

  private async removeJournal(journal: Journal): Promise<void> {
    await fs.rm(this.journalPath(journal.id), { force: true });
    this.bump(journal.workspaceId, -1);
  }

  async status(workspaceId: string): Promise<RecoveryHealth> {
    const workspace = this.workspaces.get(workspaceId);
    if (this.globalJournalUnsafe)
      return {
        workspaceId: workspace.id,
        ok: false,
        recoveryRequired: true,
        pending: this.pending.get(workspace.id) ?? 0,
        detail: this.globalJournalUnsafe,
      };
    const health = await this.history.health();
    const pending = this.pending.get(workspace.id) ?? 0;
    const recoveryRequired = pending > 0 || this.blocked.has(workspace.id);
    return {
      workspaceId: workspace.id,
      ok: health.ok && !recoveryRequired,
      recoveryRequired,
      pending,
      detail: recoveryRequired
        ? "A recovery journal is pending; protected writes are blocked."
        : health.detail,
    };
  }

  private async assertProtectedWritesAllowed(workspaceId: string): Promise<void> {
    this.workspaces.get(workspaceId);
    if (this.globalJournalUnsafe)
      throw new ApiError(503, this.globalJournalUnsafe);
    if ((this.pending.get(workspaceId) ?? 0) > 0 || this.blocked.has(workspaceId))
      throw new ApiError(
        503,
        "Recovery is required before this workspace can accept protected writes.",
      );
    const health = await this.history.health();
    if (!health.ok)
      throw new ApiError(
        503,
        `History store is unavailable; protected writes are blocked: ${health.detail}`,
      );
  }

  private async pauseObservation(workspaceId: string): Promise<() => void> {
    return this.history.pauseObservation(workspaceId);
  }

  private newJournal(
    workspaceId: string,
    intent: RecoveryIntent,
    kind: "mutation" | "restore",
  ): Journal {
    const cause = typeof intent.cause === "string" ? intent.cause.trim() : "";
    if (!cause || cause.length > 120 || /[\x00-\x1f\x7f]/.test(cause))
      throw new ApiError(400, "A short mutation cause is required");
    const actor = (intent.actor ?? "user").trim();
    if (!actor || actor.length > 200 || /[\x00-\x1f\x7f]/.test(actor))
      throw new ApiError(400, "A short mutation actor is required");
    const label = intent.label ?? null;
    if (label !== null && (typeof label !== "string" || label.length > 200))
      throw new ApiError(400, "Label is too long");
    return {
      version: JOURNAL_VERSION,
      id: randomUUID(),
      workspaceId,
      kind,
      phase: "prepared",
      intent: { cause, actor, label },
      createdAt: nowIso(this.now),
      updatedAt: nowIso(this.now),
      preSnapshotId: null,
      postSnapshotId: null,
      error: null,
      restore: null,
    };
  }

  async mutate<T>(
    workspaceId: string,
    intent: RecoveryIntent,
    operation: () => Promise<T>,
  ): Promise<T> {
    const workspace = this.workspaces.get(workspaceId);
    return this.withLock(workspace.id, async () => {
      await this.assertProtectedWritesAllowed(workspace.id);
      const journal = this.newJournal(workspace.id, intent, "mutation");
      try {
        await this.writeJournal(journal);
      } catch (error) {
        this.blocked.add(workspace.id);
        throw new ApiError(
          503,
          `Protected write refused: recovery journal is not durable (${detail(error)})`,
        );
      }
      this.bump(workspace.id, 1);
      let release: (() => void) | null = null;
      try {
        release = await this.pauseObservation(workspace.id);
        let pre: Snapshot;
        try {
          pre = await this.history.checkpoint(workspace.id, {
            cause: `pre:${journal.intent.cause}`,
            label: journal.intent.label,
            actor: journal.intent.actor,
          });
        } catch (error) {
          await this.removeJournal(journal).catch(() => {});
          throw new ApiError(
            503,
            `Protected write refused: pre-change checkpoint failed (${detail(error)})`,
          );
        }
        journal.preSnapshotId = pre.id;
        journal.phase = "mutating";
        try {
          await this.writeJournal(journal);
        } catch (error) {
          this.blocked.add(workspace.id);
          throw new ApiError(
            503,
            `Protected write refused: recovery journal could not be updated (${detail(error)})`,
          );
        }

        let result: T;
        try {
          result = await operation();
        } catch (error) {
          // The operation may have failed before or after a partial effect.
          // Capture the observed state, but never mask the original error.
          await this.finishMutationJournal(journal);
          throw error;
        }

        journal.phase = "post-checkpoint";
        try {
          await this.writeJournal(journal);
        } catch (error) {
          this.blocked.add(workspace.id);
          throw new ApiError(
            503,
            `The write happened, but its recovery journal could not be updated: ${detail(error)}`,
          );
        }
        let post: Snapshot;
        try {
          post = await this.history.checkpoint(workspace.id, {
            cause: journal.intent.cause,
            label: journal.intent.label,
            actor: journal.intent.actor,
          });
        } catch (error) {
          journal.phase = "recovery-required";
          journal.error = detail(error);
          this.blocked.add(workspace.id);
          await this.writeJournal(journal).catch(() => {});
          throw new ApiError(
            503,
            `The write happened, but its post-change checkpoint failed. Recovery is required before further protected writes; pre-change history was preserved. ${detail(error)}`,
          );
        }
        journal.postSnapshotId = post.id;
        journal.phase = "complete";
        await this.writeJournal(journal).catch(() => {});
        await this.removeJournal(journal).catch(() => {});
        this.blocked.delete(workspace.id);
        return result;
      } finally {
        release?.();
      }
    });
  }

  /** Startup/reconciliation path for a mutation whose post-checkpoint failed. */
  private async finishMutationJournal(journal: Journal): Promise<void> {
    try {
      const snapshot = await this.history.checkpoint(journal.workspaceId, {
        cause: journal.intent.cause,
        label: journal.intent.label,
        actor: journal.intent.actor,
      });
      journal.postSnapshotId = snapshot.id;
      journal.phase = "complete";
      journal.error = null;
      await this.writeJournal(journal);
      await this.removeJournal(journal);
      this.blocked.delete(journal.workspaceId);
    } catch (error) {
      journal.phase = "recovery-required";
      journal.error = detail(error);
      this.blocked.add(journal.workspaceId);
      await this.writeJournal(journal).catch(() => {});
    }
  }

  private async resolveJournal(journal: Journal): Promise<void> {
    if (journal.phase === "complete") {
      await this.removeJournal(journal);
      return;
    }
    if (journal.kind === "restore") {
      await this.resumeRestore(journal);
      return;
    }
    if (this.globalJournalUnsafe) return;
    const health = await this.history.health();
    if (!health.ok) {
      this.blocked.add(journal.workspaceId);
      return;
    }
    await this.finishMutationJournal(journal);
  }

  /**
   * Resolve a restore journal from disk. Files that already match the target
   * are acknowledged, unchanged files are advanced, and an external change
   * halts without discarding either the newer bytes or the journal.
   */
  private async resumeRestore(journal: Journal): Promise<void> {
    const restore = journal.restore;
    if (!restore) throw new Error("restore journal is incomplete");
    const root = this.workspaces.get(journal.workspaceId).root;
    if (this.globalJournalUnsafe) return;
    const health = await this.history.health();
    if (!health.ok) {
      this.blocked.add(journal.workspaceId);
      return;
    }
    const applied = new Set(restore.applied);
    let release: (() => void) | null = null;
    try {
      release = await this.pauseObservation(journal.workspaceId);
      if (!journal.preSnapshotId) {
        // A crash can land after the journal was durable but before the pre-
        // change checkpoint. Re-establish pre-state before touching files.
        const pre = await this.history.checkpoint(journal.workspaceId, {
          cause: "pre:restore",
          label: journal.intent.label,
          actor: journal.intent.actor,
        });
        journal.preSnapshotId = pre.id;
        journal.phase = "applying";
        await this.writeJournal(journal);
      }
      for (const change of restore.changes) {
        if (applied.has(change.path)) {
          const current = await this.currentFile(root, change.path);
          if ((current?.revision ?? null) !== change.targetRevision) {
            journal.phase = "recovery-required";
            journal.error = `External change at ${change.path} after it was restored; refusing to claim a clean restore.`;
            this.blocked.add(journal.workspaceId);
            await this.writeJournal(journal);
            return;
          }
          continue;
        }
        const current = await this.currentFile(root, change.path);
        const currentRevision = current?.revision ?? null;
        if (
          currentRevision !== null &&
          currentRevision === change.targetRevision &&
          (change.action === "remove" ||
            !change.mode ||
            current?.mode === change.mode)
        ) {
          applied.add(change.path);
          restore.applied = [...applied];
          await this.writeJournal(journal);
          continue;
        }
        if (currentRevision !== change.beforeRevision) {
          journal.phase = "recovery-required";
          journal.error = `External change at ${change.path}; restore did not overwrite it.`;
          this.blocked.add(journal.workspaceId);
          await this.writeJournal(journal);
          return;
        }
        await this.applyJournalChange(journal, change);
        applied.add(change.path);
        restore.applied = [...applied];
        await this.writeJournal(journal);
        if (this.afterRestoreFile)
          await this.afterRestoreFile(change.path, applied.size);
      }
      journal.phase = "post-checkpoint";
      await this.writeJournal(journal);
      const snapshot = await this.history.checkpoint(journal.workspaceId, {
        cause: "restore",
        label: `Restored ${restore.snapshotId}${restore.path ? ` (${restore.path})` : ""}`,
        actor: journal.intent.actor,
      });
      journal.postSnapshotId = snapshot.id;
      journal.phase = "complete";
      await this.writeJournal(journal);
      await this.removeJournal(journal);
      this.blocked.delete(journal.workspaceId);
    } catch (error) {
      journal.phase = "recovery-required";
      journal.error = detail(error);
      this.blocked.add(journal.workspaceId);
      await this.writeJournal(journal).catch(() => {});
      throw error;
    } finally {
      release?.();
    }
  }

  private async currentFile(
    root: string,
    path: string,
  ): Promise<CurrentFile | null> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    const absolute = await this.safeAbsolute(root, relative);
    let before: Stats;
    try {
      before = await fs.lstat(absolute);
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
    if (before.isSymbolicLink())
      throw new ApiError(400, "Symlinks are not supported");
    if (!before.isFile()) return null;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(absolute, constants.O_RDONLY | NOFOLLOW);
      const pre = await handle.stat();
      const bytes = await handle.readFile();
      const post = await handle.stat();
      const after = await fs.lstat(absolute).catch(() => null);
      if (
        !sameStat(before, pre) ||
        !sameStat(pre, post) ||
        !after ||
        !sameStat(post, after)
      )
        throw new ApiError(
          409,
          `Workspace changed while reading ${relative}; retry the preview.`,
        );
      return {
        path: relative,
        revision: hashBytes(bytes),
        kind: isTextBytes(bytes) ? "text" : "binary",
        mode: modeOf(post),
        bytes,
      };
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
  }

  private async safeAbsolute(root: string, path: string): Promise<string> {
    // Re-run containment per operation so a path component swapped to a
    // symlink is refused rather than followed.
    return resolveContained(root, path);
  }

  private async scanWorkspace(root: string): Promise<CurrentScan> {
    const scan: CurrentScan = { files: new Map(), repositories: new Set() };
    let entriesSeen = 0;
    const walk = async (relative: string, depth: number): Promise<void> => {
      if (depth > MAX_SCAN_DEPTH)
        throw new ApiError(413, "Workspace depth exceeds the recovery preview bound");
      const directory = relative
        ? await this.safeAbsolute(root, relative)
        : root;
      let items: Dirent[];
      try {
        items = await fs.readdir(directory, { withFileTypes: true });
      } catch (error) {
        throw new ApiError(
          409,
          `Workspace directory is unreadable during preview (${detail(error)})`,
        );
      }
      items.sort((a, b) => a.name.localeCompare(b.name));
      for (const item of items) {
        entriesSeen += 1;
        if (entriesSeen > MAX_SCAN_ENTRIES)
          throw new ApiError(
            413,
            `Workspace exceeds the ${MAX_SCAN_ENTRIES}-entry preview bound`,
          );
        const path = relative ? `${relative}/${item.name}` : item.name;
        if (item.name.toLowerCase() === ".git") {
          scan.repositories.add(relative);
          continue;
        }
        if (item.isSymbolicLink()) continue;
        if (recoveryExclusionReason(path)) continue;
        if (item.isDirectory()) {
          await walk(path, depth + 1);
          continue;
        }
        if (!item.isFile()) continue;
        const file = await this.currentFile(root, path);
        if (file) scan.files.set(file.path, file);
      }
    };
    await walk("", 0);
    return scan;
  }

  private assertManifestPolicy(manifest: HistoryManifest): void {
    for (const file of manifest.files) {
      const relative = validateWorkspacePath(file.path, { allowDotfiles: true });
      assertNoGitMetadata(relative);
      const reason = recoveryExclusionReason(relative);
      if (reason)
        throw new ApiError(
          500,
          `Snapshot contains ${relative}, which the recovery policy excludes (${reason}); refusing restore.`,
        );
    }
  }

  private assertRepositoryPreserved(
    scan: CurrentScan,
    changes: Map<string, RestoreChange>,
  ): void {
    for (const repository of scan.repositories) {
      const prefix = repository ? `${repository}/` : "";
      const working = [...scan.files.keys()].filter((path) =>
        repository ? path.startsWith(prefix) : true,
      );
      if (!working.length) continue;
      if (
        working.every((path) => {
          const change = changes.get(path);
          return change?.action === "remove";
        })
      )
        throw new ApiError(
          409,
          `Restoring would erase every working file of the repository at ${repository || "."}. Whole-repository removal is blocked until repository-preserving recovery exists.`,
        );
    }
  }

  private referenceWarnings(
    scan: CurrentScan,
    changes: RestoreChange[],
  ): string[] {
    const warnings: string[] = [];
    const textFiles = [...scan.files.values()]
      .filter((file) => file.kind === "text")
      .slice(0, MAX_REFERENCE_FILES);
    for (const change of changes) {
      if (change.action === "add") continue;
      const name = change.path.split("/").pop() ?? change.path;
      const stem = name.replace(/\.[^.]+$/, "");
      const needles = [change.path, name, stem].filter((needle) => needle.length > 1);
      let count = 0;
      for (const file of textFiles) {
        if (file.path === change.path) continue;
        const content = file.bytes.toString("utf8");
        if (
          needles.some(
            (needle) =>
              content.includes(`[[${needle}`) ||
              content.includes(`](${needle}`) ||
              content.includes(needle),
          )
        )
          count += 1;
      }
      if (count)
        warnings.push(
          `${count} workspace file(s) reference ${change.path}; restored paths do not rewrite links, so references may break.`,
        );
    }
    return warnings;
  }

  async previewRestore(
    workspaceId: string,
    snapshotId: string,
    path?: string,
  ): Promise<RestorePreview> {
    const workspace = this.workspaces.get(workspaceId);
    const scope =
      path === undefined
        ? null
        : validateWorkspacePath(path, { allowDotfiles: true });
    if (scope) {
      assertNoGitMetadata(scope);
      const reason = recoveryExclusionReason(scope);
      if (reason)
        throw new ApiError(403, `${scope} is excluded from recovery (${reason})`);
    }
    const manifest = await this.history.verifySnapshot(workspace.id, snapshotId);
    this.assertManifestPolicy(manifest);
    const scan = await this.scanWorkspace(workspace.root);
    const targetFiles = manifest.files.filter(
      (file) => scope === null || file.path === scope,
    );
    if (scope !== null && targetFiles.length === 0 && !scan.files.has(scope))
      throw new ApiError(404, "That path is not present in the selected snapshot or workspace");

    const changes: PlanChange[] = [];
    const warnings: string[] = [
      "Restore is not atomic across files; another writer can observe intermediate states. Only policy-covered files change.",
      "Multi-file and whole-workspace restores do not restore tasks, projects, grants, ingestion cursors, app state or native Git metadata.",
      "Recovery is not a complete native-repository backup; branch, index, refs and remotes stay untouched.",
    ];
    if (manifest.exclusions.length)
      warnings.push(
        `${manifest.exclusions.length} excluded path(s) are not restored: ${manifest.exclusions
          .slice(0, 8)
          .map((entry) => `${entry.path} (${entry.reason})`)
          .join(", ")}${manifest.exclusions.length > 8 ? ", …" : ""}`,
      );
    for (const file of targetFiles) {
      const current = scan.files.get(file.path) ?? null;
      const targetBytes = await this.history.readFile(
        workspace.id,
        snapshotId,
        file.path,
      );
      if (!targetBytes)
        throw new ApiError(
          500,
          `Snapshot bytes are unavailable for ${file.path}; refusing restore.`,
        );
      if (targetBytes.length !== file.size)
        throw new ApiError(
          500,
          `Snapshot bytes for ${file.path} do not match their manifest size; refusing restore.`,
        );
      const targetRevision = hashBytes(targetBytes);
      const kind = isTextBytes(targetBytes) ? "text" : "binary";
      const modeDiffers = current !== null && current.mode !== file.mode;
      if (current && current.revision === targetRevision && !modeDiffers)
        continue;
      const action: "add" | "change" = current ? "change" : "add";
      let diff: string | null = null;
      if (kind === "text") {
        const computed = textDiff(
          file.path,
          current?.kind === "text" ? current.bytes : Buffer.alloc(0),
          targetBytes,
        );
        diff = computed.diff;
        if (computed.warning) warnings.push(computed.warning);
      } else {
        warnings.push(
          `${file.path} is binary; it will be restored byte-for-byte with no text diff.`,
        );
      }
      changes.push({
        path: file.path,
        action,
        kind,
        expectedRevision: current?.revision ?? null,
        targetRevision,
        diff,
        targetOid: file.oid,
        mode: file.mode,
      });
    }

    if (scope === null) {
      for (const current of scan.files.values()) {
        if (targetFiles.some((file) => file.path === current.path)) continue;
        changes.push({
          path: current.path,
          action: "remove",
          kind: current.kind,
          expectedRevision: current.revision,
          targetRevision: null,
          diff: null,
          targetOid: "",
          mode: current.mode,
        });
      }
    } else if (targetFiles.length === 0) {
      const current = scan.files.get(scope);
      if (current)
        changes.push({
          path: current.path,
          action: "remove",
          kind: current.kind,
          expectedRevision: current.revision,
          targetRevision: null,
          diff: null,
          targetOid: "",
          mode: current.mode,
        });
    }
    changes.sort((a, b) => a.path.localeCompare(b.path));
    const byPath = new Map<string, RestoreChange>(
      changes.map((change) => [change.path, change]),
    );
    if (scope === null) this.assertRepositoryPreserved(scan, byPath);
    warnings.push(...this.referenceWarnings(scan, changes));

    const token = randomUUID();
    const expiresAtMs = this.now().getTime() + this.previewTtlMs;
    const expected = new Map<string, string | null>();
    if (scope === null) {
      for (const file of scan.files.values())
        expected.set(file.path, file.revision);
    } else {
      expected.set(
        scope,
        scan.files.get(scope)?.revision ?? null,
      );
    }
    const preview: RestorePreview = {
      token,
      snapshotId,
      workspaceId: workspace.id,
      path: scope,
      changes: changes.map(
        ({
          path: changePath,
          action,
          kind,
          expectedRevision,
          targetRevision,
          diff,
        }) => ({
          path: changePath,
          action,
          kind,
          expectedRevision,
          targetRevision,
          diff,
        }),
      ),
      warnings: [...new Set(warnings)],
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
    this.previews.set(token, {
      preview,
      whole: scope === null,
      snapshotId,
      path: scope,
      changes,
      expected,
      policy: this.history.policyExclusions().join("\n"),
      expiresAtMs,
    });
    return preview;
  }

  private async revalidate(
    record: PreviewRecord,
    workspaceId: string,
  ): Promise<{ manifest: HistoryManifest; scan: CurrentScan }> {
    const workspace = this.workspaces.get(workspaceId);
    const manifest = await this.history.verifySnapshot(
      workspace.id,
      record.snapshotId,
    );
    this.assertManifestPolicy(manifest);
    if (this.history.policyExclusions().join("\n") !== record.policy)
      throw new ApiError(
        409,
        "The recovery policy changed since this preview; create a new preview.",
      );
    const scan = await this.scanWorkspace(workspace.root);
    if (record.whole) {
      const currentPaths = new Set(scan.files.keys());
      if (
        currentPaths.size !== record.expected.size ||
        [...record.expected.keys()].some((path) => !currentPaths.has(path))
      )
        throw new ApiError(
          409,
          "Workspace files changed since this preview (including an addition); create a new preview.",
        );
    }
    for (const [path, expected] of record.expected) {
      if (revisionOf(scan.files.get(path) ?? null) !== expected)
        throw new ApiError(
          409,
          `${path} changed since this preview; create a new preview.`,
        );
    }
    if (record.whole) {
      const byPath = new Map<string, RestoreChange>(
        record.changes.map((change) => [change.path, change]),
      );
      this.assertRepositoryPreserved(scan, byPath);
    }
    // Verify every blob again so a changed/corrupt store cannot supply bytes
    // different from the previewed manifest.
    for (const change of record.changes) {
      if (change.action === "remove") continue;
      const file = manifest.files.find((entry) => entry.path === change.path);
      if (!file || file.oid !== change.targetOid)
        throw new ApiError(
          500,
          `Snapshot metadata for ${change.path} changed; refusing restore.`,
        );
      const bytes = await this.history.readFile(
        workspace.id,
        record.snapshotId,
        change.path,
      );
      if (!bytes || hashBytes(bytes) !== change.targetRevision)
        throw new ApiError(
          500,
          `Snapshot bytes for ${change.path} could not be verified; refusing restore.`,
        );
    }
    return { manifest, scan };
  }

  async applyRestore(
    token: string,
    confirmWorkspace: boolean,
    workspaceId?: string,
  ): Promise<Snapshot> {
    if (typeof token !== "string" || !token)
      throw new ApiError(400, "A restore preview token is required");
    const record = this.previews.get(token);
    if (!record)
      throw new ApiError(
        409,
        "Restore preview is invalid, expired or already used; create a new preview.",
      );
    if (workspaceId !== undefined && workspaceId !== record.preview.workspaceId)
      throw new ApiError(
        403,
        "This restore preview belongs to a different workspace.",
      );
    if (this.now().getTime() > record.expiresAtMs) {
      this.previews.delete(token);
      throw new ApiError(409, "Restore preview expired; create a new preview.");
    }
    if (record.whole && confirmWorkspace !== true) {
      throw new ApiError(
        400,
        "Whole-workspace restore needs explicit confirmation. Review the preview and confirm again.",
      );
    }
    this.previews.delete(token);
    const workspace = this.workspaces.get(record.preview.workspaceId);
    return this.withLock(workspace.id, async () => {
      await this.assertProtectedWritesAllowed(workspace.id);
      const { manifest } = await this.revalidate(record, workspace.id);
      if (!record.changes.length)
        throw new ApiError(409, "There is nothing to restore from this preview.");
      const journal = this.newJournal(
        workspace.id,
        {
          cause: "restore",
          actor: "user",
          label: `Restored ${record.snapshotId}${record.path ? ` (${record.path})` : ""}`,
        },
        "restore",
      );
      journal.restore = {
        snapshotId: record.snapshotId,
        path: record.path,
        confirmWorkspace,
        changes: record.changes.map((change) => {
          const file = manifest.files.find((entry) => entry.path === change.path);
          return {
            path: change.path,
            action: change.action,
            kind: change.kind,
            beforeRevision: change.expectedRevision,
            targetRevision: change.targetRevision,
            targetOid: change.targetOid || file?.oid || null,
            mode: change.action === "remove" ? null : (file?.mode ?? change.mode),
          };
        }),
        applied: [],
      };
      try {
        await this.writeJournal(journal);
      } catch (error) {
        this.blocked.add(workspace.id);
        throw new ApiError(
          503,
          `Restore refused: recovery journal is not durable (${detail(error)})`,
        );
      }
      this.bump(workspace.id, 1);
      let release: (() => void) | null = null;
      try {
        release = await this.pauseObservation(workspace.id);
        let pre: Snapshot;
        try {
          pre = await this.history.checkpoint(workspace.id, {
            cause: "pre:restore",
            label: journal.intent.label,
            actor: "user",
          });
        } catch (error) {
          await this.removeJournal(journal).catch(() => {});
          throw new ApiError(
            503,
            `Restore refused: pre-change checkpoint failed (${detail(error)})`,
          );
        }
        journal.preSnapshotId = pre.id;
        journal.phase = "applying";
        await this.writeJournal(journal);

        const applied = new Set<string>();
        try {
          for (const change of journal.restore.changes) {
            const current = await this.currentFile(
              workspace.root,
              change.path,
            );
            const currentRevision = current?.revision ?? null;
            if (
              currentRevision !== null &&
              currentRevision === change.targetRevision &&
              (change.action === "remove" ||
                !change.mode ||
                current?.mode === change.mode)
            ) {
              applied.add(change.path);
              continue;
            }
            if (currentRevision !== change.beforeRevision)
              throw new ApiError(
                409,
                `${change.path} changed during restore; remaining files were not applied and the recovery journal was retained.`,
              );
            await this.applyJournalChange(journal, change);
            applied.add(change.path);
            journal.restore.applied = [...applied];
            await this.writeJournal(journal);
            if (this.afterRestoreFile)
              await this.afterRestoreFile(change.path, applied.size);
          }
        } catch (error) {
          journal.phase = "recovery-required";
          journal.error = detail(error);
          this.blocked.add(workspace.id);
          await this.writeJournal(journal).catch(() => {});
          throw error;
        }
        journal.phase = "post-checkpoint";
        await this.writeJournal(journal);
        let post: Snapshot;
        try {
          post = await this.history.checkpoint(workspace.id, {
            cause: "restore",
            label: journal.intent.label,
            actor: "user",
          });
        } catch (error) {
          journal.phase = "recovery-required";
          journal.error = detail(error);
          this.blocked.add(workspace.id);
          await this.writeJournal(journal).catch(() => {});
          throw new ApiError(
            503,
            `Files were restored, but the new checkpoint failed. Recovery is required before further protected writes. ${detail(error)}`,
          );
        }
        journal.postSnapshotId = post.id;
        journal.phase = "complete";
        await this.writeJournal(journal).catch(() => {});
        await this.removeJournal(journal).catch(() => {});
        this.blocked.delete(workspace.id);
        return post;
      } finally {
        release?.();
      }
    });
  }

  private async applyJournalChange(
    journal: Journal,
    change: JournalChange,
  ): Promise<void> {
    const root = this.workspaces.get(journal.workspaceId).root;
    if (change.action === "remove") {
      const absolute = await this.safeAbsolute(root, change.path);
      let stat: Stats;
      try {
        stat = await fs.lstat(absolute);
      } catch (error) {
        if (missing(error)) return;
        throw error;
      }
      if (stat.isSymbolicLink())
        throw new ApiError(400, "Symlinks are not supported");
      if (stat.isDirectory())
        throw new ApiError(400, "A directory cannot be removed as a file");
      await fs.unlink(absolute);
      await this.fsyncDirectory(dirname(absolute));
      return;
    }
    if (!change.targetOid || !change.mode || !journal.restore)
      throw new Error("Restore journal is missing target metadata");
    const bytes = await this.history.readFile(
      journal.workspaceId,
      journal.restore.snapshotId,
      change.path,
    );
    if (
      !bytes ||
      !change.targetRevision ||
      hashBytes(bytes) !== change.targetRevision
    )
      throw new Error(`Snapshot bytes for ${change.path} could not be verified`);
    await this.writeRestoredFile(
      root,
      change.path,
      bytes,
      change.mode === "100755" ? 0o755 : 0o644,
    );
  }

  private async writeRestoredFile(
    root: string,
    path: string,
    bytes: Buffer,
    mode: number,
  ): Promise<void> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    const reason = recoveryExclusionReason(relative);
    if (reason)
      throw new ApiError(
        403,
        `${relative} is excluded from recovery (${reason})`,
      );
    const target = await this.safeAbsolute(root, relative);
    let existing: Stats | null = null;
    try {
      existing = await fs.lstat(target);
    } catch (error) {
      if (!missing(error)) throw error;
    }
    if (existing?.isSymbolicLink())
      throw new ApiError(400, "Symlinks are not supported");
    if (existing && !existing.isFile())
      throw new ApiError(400, "Not a regular file");
    const directory = dirname(target);
    await fs.mkdir(directory, { recursive: true });
    const temp = `${target}.${randomUUID()}.restore.tmp`;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", mode);
      await handle.writeFile(bytes);
      await handle.chmod(mode);
      await handle.sync();
      await handle.close();
      handle = null;
      await fs.rename(temp, target);
      await this.fsyncDirectory(directory);
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
  }

  private async fsyncDirectory(directory: string): Promise<void> {
    const handle = await fs.open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  async purgePreview(workspaceId: string): Promise<HistoryPurgePreview> {
    const workspace = this.workspaces.get(workspaceId);
    await this.assertPurgeSafe(workspace.id);
    const snapshots = await this.history.list(workspace.id);
    const usage = await this.history.usage(workspace.id);
    const token = randomUUID();
    const expiresAtMs = this.now().getTime() + this.previewTtlMs;
    const preview: HistoryPurgePreview = {
      token,
      workspaceId: workspace.id,
      snapshots,
      bytes: usage.bytes,
      warnings: [
        "Purge removes this workspace's snapshot refs and manifests. Excluding a path affects future capture only; this purge includes historical bytes previously captured for every included path.",
        "No secure-erasure guarantee: unreachable object bytes may remain in the private Git store or on backups until maintenance or media destruction. Agent OS has no off-device backup to erase.",
        "Workspace files, tasks, grants, app state and native Git metadata are not deleted by history purge.",
      ],
      expiresAt: new Date(expiresAtMs).toISOString(),
      secureErase: false,
    };
    this.purges.set(token, { preview, expiresAtMs });
    return preview;
  }

  private async assertPurgeSafe(workspaceId: string): Promise<void> {
    this.workspaces.get(workspaceId);
    if (this.globalJournalUnsafe)
      throw new ApiError(503, this.globalJournalUnsafe);
    if ((this.pending.get(workspaceId) ?? 0) > 0 || this.blocked.has(workspaceId))
      throw new ApiError(
        503,
        "Recovery is required before history can be purged.",
      );
    const health = await this.history.health();
    if (!health.ok)
      throw new ApiError(
        503,
        `History store is unavailable; purge is blocked: ${health.detail}`,
      );
  }

  async purge(
    token: string,
    confirm: boolean,
    workspaceId?: string,
  ): Promise<HistoryPurgeResult> {
    if (typeof token !== "string" || !token)
      throw new ApiError(400, "A purge preview token is required");
    const record = this.purges.get(token);
    if (!record)
      throw new ApiError(
        409,
        "Purge preview is invalid, expired or already used; create a new preview.",
      );
    if (workspaceId !== undefined && workspaceId !== record.preview.workspaceId)
      throw new ApiError(
        403,
        "This purge preview belongs to a different workspace.",
      );
    if (this.now().getTime() > record.expiresAtMs) {
      this.purges.delete(token);
      throw new ApiError(409, "Purge preview expired; create a new preview.");
    }
    if (confirm !== true) {
      throw new ApiError(400, "History purge requires explicit confirmation.");
    }
    this.purges.delete(token);
    const workspace = this.workspaces.get(record.preview.workspaceId);
    return this.withLock(workspace.id, async () => {
      await this.assertPurgeSafe(workspace.id);
      const release = await this.pauseObservation(workspace.id);
      try {
        const result = await this.history.purge(workspace.id);
        for (const [key, preview] of this.previews)
          if (preview.preview.workspaceId === workspace.id)
            this.previews.delete(key);
        return {
          workspaceId: workspace.id,
          removedSnapshots: result.snapshots,
          bytes: result.bytes,
          secureErase: false as const,
          unreachableObjects: result.unreachableObjects,
          detail: `Removed ${result.snapshots} snapshot reference(s). No secure-erasure guarantee and no off-device backup erasure.`,
        };
      } finally {
        release();
      }
    });
  }

  /** Protected general-file write used by the HTTP boundary. */
  async writeFile(
    workspaceId: string,
    path: string,
    bytes: Buffer,
    expectedRevision: string | null,
  ): Promise<WorkspaceFile> {
    return this.mutate(
      workspaceId,
      { cause: "file:write", actor: "user" },
      () => this.files.write(workspaceId, path, bytes, expectedRevision),
    );
  }

  async createFile(
    workspaceId: string,
    path: string,
    bytes: Buffer,
  ): Promise<WorkspaceFile> {
    return this.mutate(
      workspaceId,
      { cause: "file:create", actor: "user" },
      () => this.files.write(workspaceId, path, bytes, null),
    );
  }
}
