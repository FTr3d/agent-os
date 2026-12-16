import { constants, promises as fs } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import type {
  HistoryPurgePreview,
  HistoryPurgeResult,
  RecoveryHealth,
  RecoveryPolicy,
  RecoveryStatus,
  RestoreChange,
  RestorePreview,
  Snapshot,
  WorkspaceFile,
} from "../../shared/types.js";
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
import { invalidateWorkspaceNotes } from "./note-index.js";
import {
  RECOVERY_DEFAULT_EXCLUSIONS,
  RECOVERY_IMMUTABLE_EXCLUSIONS,
  RECOVERY_OBSERVATION_LIMITATIONS,
  includeMayMatchDescendant,
  recoveryExclusionReason,
} from "./workspace.js";
import type { RecoveryPolicyStore } from "./recovery-policy.js";
import {
  RecoveryPolicyError,
  recoveryPolicySignature,
} from "./recovery-policy.js";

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
  /** Persisted include overrides used by scan, preview binding and restore. */
  policy?: RecoveryPolicyStore;
  /** Test/telemetry hook after a restore file and its journal progress commit. */
  afterRestoreFile?: (path: string, applied: number) => Promise<void>;
  /** Test/telemetry hook after the filesystem effect, before journal progress. */
  afterRestoreEffect?: (
    path: string,
    action: RestoreChange["action"],
  ) => Promise<void>;
  /** Test/telemetry hook after temp IO, immediately before publication checks. */
  beforeRestorePublish?: (
    path: string,
    action: RestoreChange["action"],
    applied: number,
  ) => Promise<void>;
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
  directories: Set<string>;
  emptyDirectories: Set<string>;
  /** Raw readdir children, including excluded/symlink/.git entries. */
  rawChildren: Map<
    string,
    {
      name: string;
      kind: "file" | "directory" | "symlink" | "other";
      excluded: boolean;
    }[]
  >;
  /** Workspace-relative repo roots; "" means the workspace root itself. */
  repositories: Set<string>;
};

type PlanChange = RestoreChange & {
  /** Stored blob object id, used to verify bytes before writing. */
  targetOid: string;
  /** Tree mode; null for directory changes. */
  mode: "100644" | "100755" | null;
};

type PreviewRecord = {
  preview: RestorePreview;
  whole: boolean;
  snapshotId: string;
  path: string | null;
  changes: PlanChange[];
  expected: Map<string, string | null>;
  expectedModes: Map<string, "100644" | "100755">;
  expectedDirectories: Set<string>;
  preservedDirectories: Set<string>;
  policy: string;
  expiresAtMs: number;
};

type PurgeRecord = {
  preview: HistoryPurgePreview;
  headId: string | null;
  expiresAtMs: number;
};

type JournalChange = {
  path: string;
  action: "add" | "change" | "remove";
  kind: "text" | "binary" | "directory";
  beforeRevision: string | null;
  targetRevision: string | null;
  beforeMode: "100644" | "100755" | null;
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
    | "aborted"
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
    preservedDirectories?: string[];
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

function restorePreserved(restore: {
  preservedDirectories?: string[];
}): string[] {
  return restore.preservedDirectories ?? [];
}

function modeOf(stat: Stats): "100644" | "100755" {
  return (stat.mode & 0o111) === 0 ? "100644" : "100755";
}

function gitBlobHash(bytes: Buffer): string {
  return createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");
}

type PathState = "missing" | "file" | "directory" | "symlink" | "other";

function changeRank(change: { kind: string; action: string }): number {
  if (change.kind !== "directory") return 0;
  return change.action === "remove" ? 2 : 1;
}

function depth(path: string): number {
  return path ? path.split("/").length : 0;
}

function orderedChanges<
  T extends { path: string; kind: string; action: string },
>(changes: T[]): T[] {
  return [...changes].sort((a, b) => {
    const rank = changeRank(a) - changeRank(b);
    if (rank) return rank;
    if (a.kind === "directory" && a.action === "remove")
      return depth(b.path) - depth(a.path);
    return a.path.localeCompare(b.path);
  });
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
  for (let index = from; index < start; index++)
    lines.push(` ${oldLines[index]}`);
  for (let index = start; index < oldEnd; index++)
    lines.push(`-${oldLines[index]}`);
  for (let index = start; index < newEnd; index++)
    lines.push(`+${newLines[index]}`);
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
  private readonly policy?: RecoveryPolicyStore;
  private readonly journalRoot: string;
  private readonly now: () => Date;
  private readonly previewTtlMs: number;
  private readonly afterRestoreFile?: RecoveryOptions["afterRestoreFile"];
  private readonly afterRestoreEffect?: RecoveryOptions["afterRestoreEffect"];
  private readonly beforeRestorePublish?: RecoveryOptions["beforeRestorePublish"];

  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly previews = new Map<string, PreviewRecord>();
  private readonly purges = new Map<string, PurgeRecord>();
  private readonly blocked = new Set<string>();
  private readonly cleanupBlocked = new Set<string>();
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
    this.policy = options.policy;
    this.journalRoot = join(this.dataRoot, "state", JOURNAL_DIR);
    this.now = options.now ?? (() => new Date());
    const ttl = options.previewTtlMs ?? PREVIEW_TTL_MS;
    if (!Number.isSafeInteger(ttl) || ttl <= 0)
      throw new ApiError(400, "previewTtlMs must be a positive integer");
    this.previewTtlMs = ttl;
    this.afterRestoreFile = options.afterRestoreFile;
    this.afterRestoreEffect = options.afterRestoreEffect;
    this.beforeRestorePublish = options.beforeRestorePublish;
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
        if (journal.phase === "aborted" || journal.phase === "complete") {
          // Terminal journals are never rewritten into a replayable phase.
          // Surface cleanup-required, but a later healthy boot removes them.
          this.cleanupBlocked.add(journal.workspaceId);
          continue;
        }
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
    // Deletion of a journal that gates replay must be durable, not best-effort.
    await this.fsyncDirectory(this.journalRoot);
    this.bump(journal.workspaceId, -1);
  }

  /**
   * Durably mark a not-yet-applied restore as aborted, then remove it. An
   * `aborted` journal is discarded on startup and can never be replayed.
   */
  private async abortJournal(journal: Journal, reason: string): Promise<void> {
    journal.phase = "aborted";
    journal.error = reason;
    let durable = false;
    try {
      await this.writeJournal(journal);
      durable = true;
    } catch {
      // Fall through to removal; removing the file is still an abort.
    }
    try {
      await this.removeJournal(journal);
    } catch (error) {
      if (!durable) throw error;
      // The aborted marker is durable. Leave it in place; startup removes it
      // and can never resume it as a restore.
    }
  }

  private async currentPolicy(workspaceId: string): Promise<RecoveryPolicy> {
    if (this.policy) {
      try {
        return await this.policy.policy(workspaceId);
      } catch (error) {
        if (error instanceof RecoveryPolicyError)
          throw new ApiError(503, error.message);
        throw error;
      }
    }
    const signature = recoveryPolicySignature([]);
    return {
      workspaceId,
      includes: [],
      updatedAt: null,
      reviewed: true,
      reviewedAt: null,
      signature,
      reviewRequired: false,
      defaultExclusions: [...RECOVERY_DEFAULT_EXCLUSIONS],
      immutableExclusions: [...RECOVERY_IMMUTABLE_EXCLUSIONS],
      limitations: [...RECOVERY_OBSERVATION_LIMITATIONS],
    };
  }

  /**
   * One immutable admission for a whole operation: includes, signature and
   * review decision come from the same policy version and are never recombined
   * with a later read of a different version.
   */
  private async admitPolicy(workspaceId: string): Promise<{
    reviewed: boolean;
    signature: string;
    includes: string[];
  }> {
    const policy = await this.currentPolicy(workspaceId);
    return {
      reviewed: policy.reviewed,
      signature: policy.signature,
      includes: policy.includes,
    };
  }

  async status(workspaceId: string): Promise<RecoveryStatus> {
    const workspace = this.workspaces.get(workspaceId);
    const health = await this.history.health();
    const policy = await this.currentPolicy(workspace.id);
    const usageResult = await this.history
      .usage(workspace.id)
      .then((value) => ({ available: true as const, ...value }))
      .catch(() => ({
        available: false as const,
        bytes: null,
        snapshots: null,
      }));
    const usageAvailable = usageResult.available;
    const history = {
      ok: health.ok,
      detail: health.detail,
      version: health.version,
      lastScanAt: health.lastScanAt,
      lastError: health.lastError,
      limitations: health.limitations,
    };
    const withStatus = (
      status: Pick<
        RecoveryHealth,
        "ok" | "recoveryRequired" | "pending" | "detail"
      >,
    ): RecoveryStatus => ({
      workspaceId: workspace.id,
      ...status,
      usage: {
        workspaceId: workspace.id,
        bytes: usageAvailable ? usageResult.bytes : null,
        snapshots: usageAvailable ? usageResult.snapshots : null,
        measured: usageAvailable ? "reachable-history" : "unavailable",
        detail: usageAvailable
          ? "Reachable history objects and manifests only."
          : "History usage could not be measured; existing snapshots are not reported as zero.",
      },
      policy,
      history,
      reviewRequired: policy.reviewRequired,
      capture: policy.reviewRequired
        ? {
            state: "review-required",
            detail:
              "No checkpoint or protected write is accepted until the effective policy is explicitly reviewed and saved.",
          }
        : { state: "ready", detail: "The reviewed policy admits capture." },
    });
    if (this.globalJournalUnsafe)
      return withStatus({
        ok: false,
        recoveryRequired: true,
        pending: this.pending.get(workspace.id) ?? 0,
        detail: this.globalJournalUnsafe,
      });
    const pending = this.pending.get(workspace.id) ?? 0;
    const cleanupBlocked = this.cleanupBlocked.has(workspace.id);
    const recoveryRequired =
      pending > 0 || this.blocked.has(workspace.id) || cleanupBlocked;
    const reviewRequired = policy.reviewRequired;
    return withStatus({
      ok: health.ok && usageAvailable && !recoveryRequired && !reviewRequired,
      recoveryRequired,
      pending,
      detail: cleanupBlocked
        ? "Recovery journal cleanup is blocked; no refused restore can replay."
        : recoveryRequired
          ? "A recovery journal is pending; protected writes are blocked."
          : reviewRequired
            ? "Recovery policy review is required before capture or protected writes."
            : !usageAvailable
              ? "History usage is unavailable; protection status is not healthy."
              : health.detail,
    });
  }

  /**
   * Resolve pending mutation journals for an explicit, user-requested retry.
   * Only the named repository causes are eligible; other pending recovery work
   * blocks the retry instead of being replayed implicitly.
   */
  async reconcileMutations(
    workspaceId: string,
    causes: string[],
  ): Promise<RecoveryHealth> {
    const workspace = this.workspaces.get(workspaceId);
    if (this.globalJournalUnsafe)
      throw new ApiError(503, this.globalJournalUnsafe);
    const allowed = new Set(causes);
    await this.withLock(workspace.id, async () => {
      let entries: Dirent[];
      try {
        entries = await fs.readdir(this.journalRoot, { withFileTypes: true });
      } catch (error) {
        if (missing(error)) return;
        throw new ApiError(503, "Recovery journals are unreadable");
      }
      const journals: Journal[] = [];
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
        try {
          const raw = await fs.readFile(
            join(this.journalRoot, entry.name),
            "utf8",
          );
          journals.push(this.validateJournal(JSON.parse(raw)));
        } catch {
          throw new ApiError(
            503,
            "A recovery journal is unreadable or invalid",
          );
        }
      }
      const scoped = journals.filter(
        (journal) => journal.workspaceId === workspace.id,
      );
      for (const journal of scoped) {
        if (journal.phase === "complete" || journal.phase === "aborted")
          continue;
        if (journal.kind !== "mutation" || !allowed.has(journal.intent.cause))
          throw new ApiError(
            409,
            "A different recovery journal is pending; resolve it before retrying protection.",
          );
      }
      for (const journal of scoped) await this.resolveJournal(journal);
    });
    return this.status(workspace.id);
  }

  private async assertProtectedWritesAllowed(
    workspaceId: string,
  ): Promise<void> {
    this.workspaces.get(workspaceId);
    try {
      await this.history.assertPolicyReviewed(workspaceId);
    } catch (error) {
      if (
        error instanceof HistoryError &&
        error.code === "POLICY_REVIEW_REQUIRED"
      )
        throw new ApiError(409, error.message, "policy-review-required");
      throw error;
    }
    if (this.globalJournalUnsafe)
      throw new ApiError(503, this.globalJournalUnsafe);
    if (
      (this.pending.get(workspaceId) ?? 0) > 0 ||
      this.blocked.has(workspaceId)
    )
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
    /**
     * An editor save coalesces its pre checkpoint with the latest snapshot:
     * nothing has moved since that snapshot, so it already holds the bytes a
     * reload would restore. Without this, one 600 ms typing pause writes a
     * commit pair and a long session floods history with duplicates.
     */
    options: { coalescePre?: boolean } = {},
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
          pre = await this.history.checkpoint(
            workspace.id,
            {
              cause: `pre:${journal.intent.cause}`,
              label: journal.intent.label,
              actor: journal.intent.actor,
            },
            // The pre state is only a state that already exists: when the
            // workspace has not moved since the latest snapshot, that
            // snapshot IS the pre state and a second commit for it would
            // double the history of every autosave.
            { reuseIfUnchanged: options.coalescePre === true },
          );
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
    if (journal.phase === "complete" || journal.phase === "aborted") {
      await this.removeJournal(journal);
      this.blocked.delete(journal.workspaceId);
      this.cleanupBlocked.delete(journal.workspaceId);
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
   * Resolve a restore journal from disk. Live apply and startup resume both
   * use this same executor so deletion/creation idempotence cannot diverge.
   */
  private async resumeRestore(journal: Journal): Promise<void> {
    if (this.globalJournalUnsafe) return;
    const health = await this.history.health();
    if (!health.ok) {
      this.blocked.add(journal.workspaceId);
      return;
    }
    await this.runRestoreJournal(journal);
  }

  private async runRestoreJournal(
    journal: Journal,
    live = false,
  ): Promise<Snapshot> {
    const restore = journal.restore;
    if (!restore) throw new Error("restore journal is incomplete");
    const workspace = this.workspaces.get(journal.workspaceId);
    const manifest = await this.history.verifySnapshot(
      journal.workspaceId,
      restore.snapshotId,
    );
    let release: (() => void) | null = null;
    try {
      // Review admission must guard *every* path to filesystem effects, not
      // only a fresh pre-checkpoint. A journal that already carries a durable
      // preSnapshotId (crash/restart resume) reaches applyJournalChanges with
      // no checkpoint at all, so admit the current policy and re-check its
      // scope before any effect. A live, not-yet-applied refusal aborts the
      // journal durably so a later review cannot silently replay it at startup.
      const admission = await this.admitPolicy(journal.workspaceId);
      if (!admission.reviewed) {
        const message =
          "Recovery policy review is required before this interrupted restore can resume.";
        if (
          live &&
          journal.phase === "prepared" &&
          (restore.applied?.length ?? 0) === 0
        ) {
          await this.abortJournal(journal, message);
          this.blocked.delete(workspace.id);
        }
        throw new ApiError(409, message, "policy-review-required");
      }
      this.assertJournalPolicyAdmitted(journal, admission.includes);
      release = await this.pauseObservation(journal.workspaceId);
      if (!journal.preSnapshotId) {
        // A crash can land after the journal was durable but before the pre-
        // change checkpoint. Re-establish pre-state before touching files.
        let pre: Snapshot;
        try {
          pre = await this.history.checkpoint(journal.workspaceId, {
            cause: "pre:restore",
            label: journal.intent.label,
            actor: journal.intent.actor,
          });
        } catch (error) {
          if (live) {
            // A live request that cannot establish pre-state is a clean
            // refusal, never a deferred auto-apply on the next startup.
            try {
              await this.abortJournal(
                journal,
                `pre-change checkpoint failed: ${detail(error)}`,
              );
              this.blocked.delete(workspace.id);
            } catch (abortError) {
              this.blocked.add(workspace.id);
              throw new ApiError(
                503,
                `Restore refused, and its journal could not be aborted safely (${detail(abortError)}).`,
              );
            }
            throw new ApiError(
              503,
              `Restore refused: pre-change checkpoint failed (${detail(error)})`,
            );
          }
          throw error;
        }
        journal.preSnapshotId = pre.id;
        journal.phase = "applying";
        await this.writeJournal(journal);
      }
      await this.applyJournalChanges(journal, admission.includes);
      await this.assertRestoreResult(journal, manifest, admission.includes);
      journal.phase = "post-checkpoint";
      await this.writeJournal(journal);

      let post: Snapshot;
      try {
        post = await this.history.checkpoint(journal.workspaceId, {
          cause: "restore",
          label: `Restored ${restore.snapshotId}${restore.path ? ` (${restore.path})` : ""}`,
          actor: journal.intent.actor,
        });
      } catch (error) {
        throw new ApiError(
          503,
          `Files were restored, but the new checkpoint failed. Recovery is required before further protected writes. ${detail(error)}`,
        );
      }
      journal.postSnapshotId = post.id;
      await this.assertCheckpointResult(journal, manifest, post);
      journal.phase = "complete";
      await this.writeJournal(journal);
      await this.removeJournal(journal);
      this.blocked.delete(workspace.id);
      return post;
    } catch (error) {
      if (journal.phase === "aborted") {
        // Pre-effect refusal already aborted durably; never recreate it.
        throw error;
      }
      journal.phase = "recovery-required";
      journal.error = detail(error);
      this.blocked.add(workspace.id);
      await this.writeJournal(journal).catch(() => {});
      throw error;
    } finally {
      release?.();
    }
  }

  /**
   * Refuse to resume a restore whose planned changes the *current* reviewed
   * policy no longer covers. Persisted history may still validate structurally;
   * it is not permission to mutate a now-excluded path.
   */
  private assertJournalPolicyAdmitted(
    journal: Journal,
    includes: string[],
  ): void {
    const restore = journal.restore;
    if (!restore) throw new Error("restore journal is incomplete");
    for (const change of restore.changes) {
      const relative = validateWorkspacePath(change.path, {
        allowDotfiles: true,
      });
      assertNoGitMetadata(relative);
      const reason = recoveryExclusionReason(relative, includes);
      if (!reason) continue;
      if (
        change.kind === "directory" &&
        includeMayMatchDescendant(relative, includes)
      )
        continue;
      throw new ApiError(
        409,
        `${relative} is excluded by the current recovery policy (${reason}); refusing to resume this restore.`,
      );
    }
  }

  private async applyJournalChanges(
    journal: Journal,
    includes: string[],
  ): Promise<void> {
    const restore = journal.restore;
    if (!restore) throw new Error("restore journal is incomplete");
    const applied = new Set(restore.applied);
    let persistedPreserved = restorePreserved(restore).length;
    for (const change of orderedChanges(restore.changes)) {
      const result = await this.executeRestoreChange(
        journal,
        change,
        applied.size,
        includes,
      );
      if (result === "applied" && this.afterRestoreEffect)
        await this.afterRestoreEffect(change.path, change.action);
      if (!applied.has(change.path)) {
        applied.add(change.path);
        restore.applied = [...applied];
        await this.writeJournal(journal);
      } else if (
        result === "applied" ||
        restorePreserved(restore).length !== persistedPreserved
      ) {
        restore.applied = [...applied];
        await this.writeJournal(journal);
      }
      persistedPreserved = restorePreserved(restore).length;
      if (result === "applied" && this.afterRestoreFile)
        await this.afterRestoreFile(change.path, applied.size);
    }
  }

  private async executeRestoreChange(
    journal: Journal,
    change: JournalChange,
    applied: number,
    includes: string[],
  ): Promise<"applied" | "already"> {
    const root = this.workspaces.get(journal.workspaceId).root;
    const state = await this.pathState(root, change.path);
    if (change.kind === "directory") {
      return this.executeDirectoryChange(journal, change, root, state);
    }
    if (change.action === "remove") {
      if (state === "missing") return "already";
      if (state !== "file")
        throw new ApiError(
          409,
          `${change.path} is not a regular file; refusing removal.`,
        );
      const current = await this.currentFile(root, change.path);
      if (!current)
        throw new ApiError(409, `${change.path} changed; refusing removal.`);
      if (
        change.beforeRevision !== null &&
        current.revision !== change.beforeRevision
      )
        throw new ApiError(
          409,
          `${change.path} changed during restore; refusing to remove unreviewed bytes.`,
        );
      if (change.beforeMode && current.mode !== change.beforeMode)
        throw new ApiError(
          409,
          `${change.path} mode changed during restore; refusing removal.`,
        );
      // Last practical regular-file/type check before unlink. There is no
      // openat-based CAS; the residual race is disclosed, not overclaimed.
      if ((await this.pathState(root, change.path)) !== "file")
        throw new ApiError(
          409,
          `${change.path} changed immediately before removal; no file was deleted.`,
        );
      const absolute = await this.safeAbsolute(root, change.path);
      await fs.unlink(absolute);
      await this.fsyncDirectory(dirname(absolute));
      return "applied";
    }

    if (!journal.restore || !change.targetRevision)
      throw new Error("Restore journal is missing target metadata");
    if (change.action === "add") {
      if (state === "file") {
        const current = await this.currentFile(root, change.path);
        if (
          current?.revision === change.targetRevision &&
          current.mode === change.mode
        )
          return "already";
        throw new ApiError(
          409,
          `${change.path} appeared during restore; refusing to overwrite it.`,
        );
      }
      if (state !== "missing")
        throw new ApiError(
          409,
          `${change.path} is not a regular file path; refusing to create over it.`,
        );
      await this.writeJournalFile(
        journal,
        change,
        root,
        true,
        applied,
        includes,
      );
      return "applied";
    }

    // change
    if (state !== "file")
      throw new ApiError(
        409,
        `${change.path} changed type during restore; refusing to overwrite it.`,
      );
    const current = await this.currentFile(root, change.path);
    if (!current)
      throw new ApiError(409, `${change.path} changed during restore.`);
    if (
      current.revision === change.targetRevision &&
      current.mode === change.mode
    )
      return "already";
    if (current.revision !== change.beforeRevision)
      throw new ApiError(
        409,
        `${change.path} changed during restore; refusing to overwrite it.`,
      );
    if (change.beforeMode && current.mode !== change.beforeMode)
      throw new ApiError(
        409,
        `${change.path} mode changed during restore; refusing to overwrite it.`,
      );
    await this.writeJournalFile(
      journal,
      change,
      root,
      false,
      applied,
      includes,
    );
    return "applied";
  }

  private async executeDirectoryChange(
    journal: Journal,
    change: JournalChange,
    root: string,
    state: PathState,
  ): Promise<"applied" | "already"> {
    const absolute = await this.safeAbsolute(root, change.path);
    if (change.action === "add") {
      if (state === "directory") return "already";
      if (state !== "missing")
        throw new ApiError(
          409,
          `${change.path} is not a directory path; refusing to create a directory over it.`,
        );
      await fs.mkdir(absolute, { recursive: true });
      await this.fsyncDirectory(dirname(absolute));
      return "applied";
    }
    // A persisted preservation decision is monotonic: later replay (including
    // after an excluded child disappears) must never turn it into a removal.
    if (restorePreserved(journal.restore!).includes(change.path)) {
      if (state === "directory") return "already";
      if (state === "missing") {
        // The directory was preserved from an excluded child that has since
        // gone away entirely. Recreate the empty preserved directory so the
        // journal's membership intent stays satisfiable rather than blocking
        // recovery forever.
        await fs.mkdir(absolute, { recursive: true });
        await this.fsyncDirectory(dirname(absolute));
        return "applied";
      }
      throw new ApiError(
        409,
        `${change.path} was preserved as a directory but is no longer one; refusing removal.`,
      );
    }
    if (state === "missing") return "already";
    if (state !== "directory")
      throw new ApiError(
        409,
        `${change.path} is not a directory; refusing directory removal.`,
      );
    let children: string[];
    try {
      children = await fs.readdir(absolute);
    } catch (error) {
      if (missing(error)) return "already";
      throw error;
    }
    if (children.length > 0) {
      // An excluded/symlink/Git or other raw child appeared after review or
      // after the last revalidation. Preserve the directory rather than
      // forcing a permanent ENOTEMPTY recovery block.
      this.preserveDirectory(journal, change.path);
      return "already";
    }
    try {
      await fs.rmdir(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOTEMPTY") {
        this.preserveDirectory(journal, change.path);
        return "already";
      }
      if (missing(error)) return "already";
      throw error;
    }
    await this.fsyncDirectory(dirname(absolute));
    return "applied";
  }

  private preserveDirectory(journal: Journal, path: string): void {
    if (!journal.restore) return;
    const preserved = new Set(restorePreserved(journal.restore));
    preserved.add(path);
    journal.restore.preservedDirectories = [...preserved];
  }

  private async writeJournalFile(
    journal: Journal,
    change: JournalChange,
    root: string,
    createOnly: boolean,
    applied: number,
    includes: string[],
  ): Promise<void> {
    if (!journal.restore || !change.targetOid || !change.mode)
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
      throw new Error(
        `Snapshot bytes for ${change.path} could not be verified`,
      );
    await this.writeRestoredFile(root, change.path, bytes, change.mode, {
      createOnly,
      expectedRevision: change.beforeRevision,
      expectedMode: change.beforeMode,
      action: change.action,
      applied,
      includes,
    });
  }

  private async pathState(root: string, path: string): Promise<PathState> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    const absolute = await this.safeAbsolute(root, relative);
    let stat: Stats;
    try {
      stat = await fs.lstat(absolute);
    } catch (error) {
      if (missing(error)) return "missing";
      throw error;
    }
    if (stat.isSymbolicLink()) return "symlink";
    if (stat.isFile()) return "file";
    if (stat.isDirectory()) return "directory";
    return "other";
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

  private async scanWorkspace(
    root: string,
    includes: string[] = [],
  ): Promise<CurrentScan> {
    const scan: CurrentScan = {
      files: new Map(),
      directories: new Set(),
      emptyDirectories: new Set(),
      rawChildren: new Map(),
      repositories: new Set(),
    };
    let entriesSeen = 0;
    const walk = async (
      relative: string,
      depthValue: number,
    ): Promise<void> => {
      if (depthValue > MAX_SCAN_DEPTH)
        throw new ApiError(
          413,
          "Workspace depth exceeds the recovery preview bound",
        );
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
      if (relative && items.length === 0) scan.emptyDirectories.add(relative);
      items.sort((a, b) => a.name.localeCompare(b.name));
      scan.rawChildren.set(
        relative,
        items.map((item) => {
          const rawPath = relative ? `${relative}/${item.name}` : item.name;
          return {
            name: item.name,
            kind: item.isSymbolicLink()
              ? "symlink"
              : item.isDirectory()
                ? "directory"
                : item.isFile()
                  ? "file"
                  : "other",
            excluded:
              item.name.toLowerCase() === ".git" ||
              recoveryExclusionReason(rawPath, includes) !== null,
          } as const;
        }),
      );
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
        const excluded = recoveryExclusionReason(path, includes);
        if (excluded) {
          if (item.isDirectory() && includeMayMatchDescendant(path, includes)) {
            scan.directories.add(path);
            await walk(path, depthValue + 1);
          }
          continue;
        }
        if (item.isDirectory()) {
          scan.directories.add(path);
          await walk(path, depthValue + 1);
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

  private assertManifestPolicy(
    manifest: HistoryManifest,
    includes: string[] = [],
  ): void {
    for (const file of manifest.files) {
      const relative = validateWorkspacePath(file.path, {
        allowDotfiles: true,
      });
      assertNoGitMetadata(relative);
      const reason = recoveryExclusionReason(relative, includes);
      if (reason)
        throw new ApiError(
          500,
          `Snapshot contains ${relative}, which the recovery policy excludes (${reason}); refusing restore.`,
        );
    }
    for (const directory of [
      ...manifest.directories,
      ...manifest.emptyDirectories,
    ]) {
      const relative = validateWorkspacePath(directory, {
        allowDotfiles: true,
      });
      assertNoGitMetadata(relative);
      const reason = recoveryExclusionReason(relative, includes);
      if (reason && !includeMayMatchDescendant(relative, includes))
        throw new ApiError(
          500,
          `Snapshot contains directory ${relative}, which the recovery policy excludes (${reason}); refusing restore.`,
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
          `Restoring would erase every working file of the repository at ${repository || "../index"}. Whole-repository removal is blocked until repository-preserving recovery exists.`,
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
      const needles = [change.path, name, stem].filter(
        (needle) => needle.length > 1,
      );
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
    const policy = await this.currentPolicy(workspace.id);
    const includes = policy.includes;
    if (scope) {
      assertNoGitMetadata(scope);
      const reason = recoveryExclusionReason(scope, includes);
      if (reason)
        throw new ApiError(
          403,
          `${scope} is excluded from recovery (${reason})`,
        );
    }
    const manifest = await this.history.verifySnapshot(
      workspace.id,
      snapshotId,
    );
    this.assertManifestPolicy(manifest, includes);
    const scan = await this.scanWorkspace(workspace.root, includes);
    const targetFiles = manifest.files.filter(
      (file) => scope === null || file.path === scope,
    );
    if (scope !== null && targetFiles.length === 0 && !scan.files.has(scope))
      throw new ApiError(
        404,
        "That path is not present in the selected snapshot or workspace",
      );
    for (const file of targetFiles) {
      if (scan.directories.has(file.path))
        throw new ApiError(
          409,
          `${file.path} is currently a directory; restore cannot replace a directory with a file. Move or remove it first.`,
        );
    }
    if (scope === null) {
      for (const directory of manifest.emptyDirectories) {
        if (scan.files.has(directory))
          throw new ApiError(
            409,
            `${directory} is currently a file; restore cannot replace a file with a directory. Move or remove it first.`,
          );
      }
    }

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
        beforeMode: current?.mode ?? null,
        afterMode: file.mode,
        targetOid: file.oid,
        mode: file.mode,
      });
    }

    const targetPaths = new Set(targetFiles.map((file) => file.path));
    if (scope === null) {
      for (const current of scan.files.values()) {
        if (targetPaths.has(current.path)) continue;
        changes.push({
          path: current.path,
          action: "remove",
          kind: current.kind,
          expectedRevision: current.revision,
          targetRevision: null,
          diff: null,
          beforeMode: current.mode,
          afterMode: null,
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
          beforeMode: current.mode,
          afterMode: null,
          targetOid: "",
          mode: current.mode,
        });
    }

    const preservedDirectories = new Set<string>();
    if (scope === null) {
      const targetDirectories = new Set([
        ...manifest.directories,
        ...manifest.emptyDirectories,
      ]);
      for (const directory of manifest.emptyDirectories) {
        if (scan.directories.has(directory)) continue;
        changes.push({
          path: directory,
          action: "add",
          kind: "directory",
          expectedRevision: null,
          targetRevision: null,
          diff: null,
          beforeMode: null,
          afterMode: null,
          targetOid: "",
          mode: null,
        });
      }
      const removedFiles = new Set(
        changes
          .filter(
            (change) =>
              change.action === "remove" && change.kind !== "directory",
          )
          .map((change) => change.path),
      );
      const plannedDirectories = new Set<string>();
      const candidates = [...scan.directories]
        .filter((directory) => !targetDirectories.has(directory))
        .sort((a, b) => depth(b) - depth(a));
      for (const directory of candidates) {
        const prefix = `${directory}/`;
        if ([...targetPaths].some((path) => path.startsWith(prefix))) continue;
        if (
          [...targetDirectories].some(
            (path) => path === directory || path.startsWith(prefix),
          )
        )
          continue;
        const raw = scan.rawChildren.get(directory) ?? [];
        const safe = raw.every((entry) => {
          if (
            entry.excluded ||
            entry.kind === "symlink" ||
            entry.kind === "other"
          )
            return false;
          const child = `${directory}/${entry.name}`;
          if (entry.kind === "file") return removedFiles.has(child);
          if (entry.kind === "directory") return plannedDirectories.has(child);
          return false;
        });
        if (!safe) {
          preservedDirectories.add(directory);
          continue;
        }
        changes.push({
          path: directory,
          action: "remove",
          kind: "directory",
          expectedRevision: null,
          targetRevision: null,
          diff: null,
          beforeMode: null,
          afterMode: null,
          targetOid: "",
          mode: null,
        });
        plannedDirectories.add(directory);
      }
      if (preservedDirectories.size)
        warnings.push(
          `${preservedDirectories.size} directory(ies) are left in place because they contain excluded, symlink, Git or unreviewed children.`,
        );
    }
    changes.sort((a, b) => a.path.localeCompare(b.path));
    const byPath = new Map<string, RestoreChange>(
      changes.map((change) => [change.path, change]),
    );
    if (scope === null) this.assertRepositoryPreserved(scan, byPath);
    warnings.push(...this.referenceWarnings(scan, changes));
    if ((await this.admitPolicy(workspace.id)).signature !== policy.signature)
      throw new ApiError(
        409,
        "The recovery policy changed while the preview was being built; create a new preview.",
      );

    const token = randomUUID();
    const expiresAtMs = this.now().getTime() + this.previewTtlMs;
    const expected = new Map<string, string | null>();
    const expectedModes = new Map<string, "100644" | "100755">();
    if (scope === null) {
      for (const file of scan.files.values()) {
        expected.set(file.path, file.revision);
        expectedModes.set(file.path, file.mode);
      }
    } else {
      const current = scan.files.get(scope);
      expected.set(scope, current?.revision ?? null);
      if (current) expectedModes.set(scope, current.mode);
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
          beforeMode,
          afterMode,
        }) => ({
          path: changePath,
          action,
          kind,
          expectedRevision,
          targetRevision,
          diff,
          beforeMode: beforeMode ?? null,
          afterMode: afterMode ?? null,
          entryKind: kind === "directory" ? "folder" : "file",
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
      expectedModes,
      expectedDirectories: new Set(scan.directories),
      preservedDirectories,
      policy: policy.signature,
      expiresAtMs,
    });
    return preview;
  }

  private rawDirectoryRemovalSafe(
    scan: CurrentScan,
    directory: string,
    plannedDirectories: Set<string>,
    removedFiles: Set<string>,
  ): boolean {
    const raw = scan.rawChildren.get(directory) ?? [];
    return raw.every((entry) => {
      if (entry.excluded || entry.kind === "symlink" || entry.kind === "other")
        return false;
      const child = `${directory}/${entry.name}`;
      if (entry.kind === "file") return removedFiles.has(child);
      if (entry.kind === "directory") return plannedDirectories.has(child);
      return false;
    });
  }

  private async revalidate(
    record: PreviewRecord,
    workspaceId: string,
  ): Promise<{
    manifest: HistoryManifest;
    scan: CurrentScan;
    changes: PlanChange[];
    preservedDirectories: Set<string>;
  }> {
    const workspace = this.workspaces.get(workspaceId);
    // Revalidate under one immutable policy version: the signature compared
    // here is the same version whose includes drive the rescan below.
    const policy = await this.currentPolicy(workspace.id);
    if (policy.signature !== record.policy)
      throw new ApiError(
        409,
        "The recovery policy changed since this preview; create a new preview.",
      );
    const includes = policy.includes;
    const manifest = await this.history.verifySnapshot(
      workspace.id,
      record.snapshotId,
    );
    this.assertManifestPolicy(manifest, includes);
    const scan = await this.scanWorkspace(workspace.root, includes);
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
      if (
        scan.directories.size !== record.expectedDirectories.size ||
        [...record.expectedDirectories].some(
          (path) => !scan.directories.has(path),
        )
      )
        throw new ApiError(
          409,
          "Workspace directories changed since this preview; create a new preview.",
        );
    }
    for (const [path, expected] of record.expected) {
      const current = scan.files.get(path) ?? null;
      if (revisionOf(current) !== expected)
        throw new ApiError(
          409,
          `${path} changed since this preview; create a new preview.`,
        );
      const expectedMode = record.expectedModes.get(path);
      if (current && expectedMode && current.mode !== expectedMode)
        throw new ApiError(
          409,
          `${path} mode changed since this preview; create a new preview.`,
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
      if (change.kind === "directory" || change.action === "remove") continue;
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
    const preservedDirectories = new Set(record.preservedDirectories);
    const plannedDirectories = new Set(
      record.changes
        .filter(
          (change) => change.kind === "directory" && change.action === "remove",
        )
        .map((change) => change.path),
    );
    const removedFiles = new Set(
      record.changes
        .filter(
          (change) => change.kind !== "directory" && change.action === "remove",
        )
        .map((change) => change.path),
    );
    const orderedRemovals = [...plannedDirectories].sort(
      (a, b) => depth(b) - depth(a),
    );
    let filtered = true;
    while (filtered) {
      filtered = false;
      for (const directory of orderedRemovals) {
        if (!plannedDirectories.has(directory)) continue;
        if (
          this.rawDirectoryRemovalSafe(
            scan,
            directory,
            plannedDirectories,
            removedFiles,
          )
        )
          continue;
        plannedDirectories.delete(directory);
        preservedDirectories.add(directory);
        filtered = true;
      }
    }
    const changes = record.changes.filter(
      (change) =>
        change.kind !== "directory" ||
        change.action !== "remove" ||
        plannedDirectories.has(change.path),
    );
    return { manifest, scan, changes, preservedDirectories };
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
      const { manifest, changes, preservedDirectories } = await this.revalidate(
        record,
        workspace.id,
      );
      if (!changes.length)
        throw new ApiError(
          409,
          "There is nothing to restore from this preview.",
        );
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
        changes: orderedChanges(changes).map((change) => {
          const file = manifest.files.find(
            (entry) => entry.path === change.path,
          );
          return {
            path: change.path,
            action: change.action,
            kind: change.kind,
            beforeRevision: change.expectedRevision,
            targetRevision: change.targetRevision,
            beforeMode: change.beforeMode ?? null,
            targetOid: change.targetOid || file?.oid || null,
            mode:
              change.kind === "directory" || change.action === "remove"
                ? null
                : (file?.mode ?? change.mode),
          };
        }),
        applied: [],
        preservedDirectories: [...preservedDirectories],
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
      try {
        return await this.runRestoreJournal(journal, true);
      } catch (error) {
        // runRestoreJournal already recorded recovery-required and kept the
        // journal; never convert it into a protected-success response.
        throw error;
      }
    });
  }

  private async writeRestoredFile(
    root: string,
    path: string,
    bytes: Buffer,
    mode: "100644" | "100755",
    options: {
      createOnly: boolean;
      expectedRevision: string | null;
      expectedMode: "100644" | "100755" | null;
      action: RestoreChange["action"];
      applied: number;
      includes: string[];
    },
  ): Promise<void> {
    const relative = validateWorkspacePath(path, { allowDotfiles: true });
    assertNoGitMetadata(relative);
    const reason = recoveryExclusionReason(relative, options.includes);
    if (reason)
      throw new ApiError(
        403,
        `${relative} is excluded from recovery (${reason})`,
      );
    const target = await this.safeAbsolute(root, relative);
    const directory = dirname(target);
    await fs.mkdir(directory, { recursive: true });
    const modeBits = mode === "100755" ? 0o755 : 0o644;
    const temp = `${target}.${randomUUID()}.restore.tmp`;
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(temp, "wx", modeBits);
      await handle.writeFile(bytes);
      await handle.chmod(modeBits);
      await handle.sync();
      await handle.close();
      handle = null;

      if (this.beforeRestorePublish)
        await this.beforeRestorePublish(path, options.action, options.applied);

      // Final practical prepublication checks. Regular-file CAS and openat are
      // not available; this closes the explicit awaited-IO windows and the
      // remaining unavoidable race is disclosed in preview warnings.
      const current = await this.currentFile(root, path);
      if (options.createOnly) {
        if (current)
          throw new ApiError(
            409,
            `${path} appeared during restore; refusing to overwrite it.`,
          );
        await this.publishNoReplace(temp, target, bytes, modeBits);
      } else {
        if (!current)
          throw new ApiError(
            409,
            `${path} disappeared during restore; refusing to overwrite it.`,
          );
        if (
          options.expectedRevision !== null &&
          current.revision !== options.expectedRevision
        )
          throw new ApiError(
            409,
            `${path} changed during restore; refusing to overwrite it.`,
          );
        if (options.expectedMode && current.mode !== options.expectedMode)
          throw new ApiError(
            409,
            `${path} mode changed during restore; refusing to overwrite it.`,
          );
        await fs.rename(temp, target);
      }
      await this.fsyncDirectory(directory);
      // Restore publishes bytes outside Store: drop the cached revision.
      invalidateWorkspaceNotes(root, path);
    } finally {
      if (handle) await handle.close().catch(() => {});
      await fs.rm(temp, { force: true });
    }
  }

  /** Atomic no-replace publication for create-only paths. */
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
      if (code === "EEXIST")
        throw new ApiError(
          409,
          `${target} appeared during restore; refusing to overwrite it.`,
        );
      if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EXDEV")
        throw error;
    }
    // Filesystems without hard links: exclusive create still cannot replace an
    // existing target, though publication is visible during the copy.
    let handle: FileHandle | null = null;
    try {
      handle = await fs.open(target, "wx", mode);
      await handle.writeFile(bytes);
      await handle.chmod(mode);
      await handle.sync();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        throw new ApiError(
          409,
          `${target} appeared during restore; refusing to overwrite it.`,
        );
      throw error;
    } finally {
      if (handle) await handle.close().catch(() => {});
    }
    await fs.rm(temp, { force: true });
  }

  private sameManifestFile(
    left: HistoryManifest["files"][number],
    right: HistoryManifest["files"][number],
  ): boolean {
    return (
      left.path === right.path &&
      left.oid === right.oid &&
      left.mode === right.mode &&
      left.size === right.size
    );
  }

  private async assertRestoreResult(
    journal: Journal,
    manifest: HistoryManifest,
    includes: string[],
  ): Promise<void> {
    const restore = journal.restore!;
    const workspace = this.workspaces.get(journal.workspaceId);
    const scan = await this.scanWorkspace(workspace.root, includes);
    const targetFiles = new Map(
      manifest.files.map((file) => [file.path, file] as const),
    );
    const targetDirectories = new Set([
      ...manifest.directories,
      ...manifest.emptyDirectories,
      ...(restore.preservedDirectories ?? []),
    ]);
    if (restore.path === null) {
      if (scan.files.size !== targetFiles.size)
        throw new ApiError(
          409,
          "Restore result membership changed before the protected checkpoint; refusing success.",
        );
      for (const [path, file] of targetFiles) {
        const current = scan.files.get(path);
        if (
          !current ||
          current.mode !== file.mode ||
          gitBlobHash(current.bytes) !== file.oid
        )
          throw new ApiError(
            409,
            `Restore result for ${path} changed before the protected checkpoint; refusing success.`,
          );
      }
      if (
        scan.directories.size !== targetDirectories.size ||
        [...targetDirectories].some((path) => !scan.directories.has(path))
      )
        throw new ApiError(
          409,
          "Restore directory membership changed before the protected checkpoint; refusing success.",
        );
      return;
    }
    const file = targetFiles.get(restore.path);
    const current = scan.files.get(restore.path) ?? null;
    if (file) {
      if (
        !current ||
        current.mode !== file.mode ||
        gitBlobHash(current.bytes) !== file.oid
      )
        throw new ApiError(
          409,
          `Restore result for ${restore.path} changed before the protected checkpoint; refusing success.`,
        );
    } else if (current) {
      throw new ApiError(
        409,
        `Restore result for ${restore.path} was not removed; refusing success.`,
      );
    }
  }

  private async assertCheckpointResult(
    journal: Journal,
    manifest: HistoryManifest,
    snapshot: Snapshot,
  ): Promise<void> {
    const restore = journal.restore!;
    const post = await this.history.manifest(journal.workspaceId, snapshot.id);
    if (!post)
      throw new ApiError(
        409,
        "The restore checkpoint manifest is unavailable; refusing a protected-success claim.",
      );
    if (restore.path === null) {
      const expected = new Map(
        manifest.files.map((file) => [file.path, file] as const),
      );
      if (post.files.length !== expected.size)
        throw new ApiError(
          409,
          "The restore checkpoint contains unreviewed file membership; refusing a protected-success claim.",
        );
      for (const file of post.files) {
        const target = expected.get(file.path);
        if (!target || !this.sameManifestFile(file, target))
          throw new ApiError(
            409,
            `The restore checkpoint contains unreviewed bytes for ${file.path}; refusing a protected-success claim.`,
          );
      }
      const targetDirectories = [
        ...new Set([
          ...manifest.directories,
          ...manifest.emptyDirectories,
          ...(restore.preservedDirectories ?? []),
        ]),
      ].sort();
      const postDirectories = [
        ...new Set([...post.directories, ...post.emptyDirectories]),
      ].sort();
      if (
        targetDirectories.length !== postDirectories.length ||
        targetDirectories.some((path, index) => path !== postDirectories[index])
      )
        throw new ApiError(
          409,
          "The restore checkpoint contains unreviewed directory membership; refusing a protected-success claim.",
        );
      return;
    }
    const target = manifest.files.find((file) => file.path === restore.path);
    const actual = post.files.find((file) => file.path === restore.path);
    if (target && (!actual || !this.sameManifestFile(actual, target)))
      throw new ApiError(
        409,
        `The restore checkpoint does not contain the reviewed bytes for ${restore.path}; refusing a protected-success claim.`,
      );
    if (!target && actual)
      throw new ApiError(
        409,
        `The restore checkpoint still contains ${restore.path}; refusing a protected-success claim.`,
      );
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
    const headId = snapshots[0]?.id ?? null;
    const token = randomUUID();
    const expiresAtMs = this.now().getTime() + this.previewTtlMs;
    const preview: HistoryPurgePreview = {
      token,
      workspaceId: workspace.id,
      snapshots,
      headId,
      bytes: usage.bytes,
      warnings: [
        "Purge removes this workspace's snapshot refs and manifests. Excluding a path affects future capture only; this purge includes historical bytes previously captured for every included path.",
        "No secure-erasure guarantee: unreachable object bytes may remain in the private Git store or on backups until maintenance or media destruction. Agent OS has no off-device backup to erase.",
        "Workspace files, tasks, grants, app state and native Git metadata are not deleted by history purge.",
      ],
      expiresAt: new Date(expiresAtMs).toISOString(),
      secureErase: false,
    };
    this.purges.set(token, { preview, headId, expiresAtMs });
    return preview;
  }

  private async assertPurgeSafe(workspaceId: string): Promise<void> {
    this.workspaces.get(workspaceId);
    if (this.globalJournalUnsafe)
      throw new ApiError(503, this.globalJournalUnsafe);
    if (
      (this.pending.get(workspaceId) ?? 0) > 0 ||
      this.blocked.has(workspaceId)
    )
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
        let result: {
          snapshots: number;
          bytes: number;
          unreachableObjects: boolean;
        };
        try {
          result = await this.history.purge(workspace.id, record.headId);
        } catch (error) {
          if (error instanceof HistoryError && error.code === "STALE_PURGE")
            throw new ApiError(
              409,
              "History changed since this purge preview; review the current snapshots again.",
            );
          throw error;
        }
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
