export type Entry = { path: string; kind: "file" | "folder" };
import type {
  Calendar,
  CalendarKind,
  CalendarSettings,
  Event,
  EventType,
} from "./calendar/calendar-types.js";
export type Note = { path: string; content: string; revision: string };
/**
 * A note removed through the trash route. `workspaceId` names the store the
 * note came from; records written before workspaces existed have no id and are
 * canonical. Unscoped trash/restore only ever sees canonical records.
 */
export type TrashItem = Note & {
  id: string;
  deletedAt: string;
  workspaceId?: string;
};
export type TaskStatus = "inbox" | "ready" | "doing" | "done";
export type Task = {
  id: string;
  title: string;
  brief: string;
  status: TaskStatus;
  outcome: string;
  revision: number;
  /**
   * The one scheduled deadline (calendar plan Task 1). `YYYY-MM-DD` when
   * `dueAllDay` is true, or an ISO datetime with an offset when false. The
   * only write path is `Tasks.setDue` / `POST /api/tasks/:id/due`, and the
   * same write upserts the task's generated row in the system Deadlines
   * calendar (Task 10) — `dueAt` is authoritative, the row is a projection.
   */
  dueAt: string | null;
  dueAllDay: boolean;
};
/* ------------------------------------------------------------------ *
 * Generated deadline rows (calendar-surface plan, Task 10)
 *
 * A task's due date projects exactly one event into the system Deadlines
 * calendar. `Task.dueAt` stays the only scheduling source: these helpers
 * are the pure row algebra (mapping, upsert, visibility) shared verbatim
 * by the server (`domain/calendar/deadlines.ts`) and the demo double (`src/client/demo.ts`),
 * so the two stores cannot drift. No client code derives a row — the
 * calendar renders what the events listing serves.
 * ------------------------------------------------------------------ */

/** Stable system id of the generated-rows calendar ("Deadlines"). */
export const DEADLINE_CALENDAR_ID = "deadlines";
export const DEADLINE_CALENDAR_NAME = "Deadlines";
/** Deadlines read as status: a semantic hue, never a calendar's own pick. */
export const DEADLINE_CALENDAR_COLOR = "#dc2626";

/**
 * A fresh copy of the system Deadlines calendar row (`kind: "deadline"`).
 * The server seeds it on boot and the demo seeds it in its fixture, so
 * both stores hold byte-identical rows. The settings literal mirrors
 * `DEFAULT_DEADLINE_SETTINGS` from `shared/calendar/calendar-rules.ts` — importing
 * that file here would be a module cycle (`calendar-rules` imports this
 * one), and `tests/calendar/deadline-rows.test.ts` pins the two together.
 */
export function deadlineSystemCalendar(): Calendar {
  return {
    id: DEADLINE_CALENDAR_ID,
    name: DEADLINE_CALENDAR_NAME,
    color: DEADLINE_CALENDAR_COLOR,
    kind: "deadline",
    revision: 1,
    read_only: true,
    settings: { deadlinePosition: "end", deadlineMinutes: 30 },
  };
}

/** The block one due date maps onto in the calendar. */
export type DeadlineRowTimes = {
  starts_at: string;
  ends_at: string;
  all_day: boolean;
};

/**
 * The mapping (spec: `dueAt` at the end of the block by default; the
 * calendar's settings pick the anchored side and a 15/30/60-minute block).
 * A date-only due is the whole day: one all-day row spanning the due date,
 * and the position/duration settings do not apply to it. A datetime due
 * keeps its own token on the anchored edge; the other edge serializes as a
 * UTC ISO instant derived from it. A task due value is always validated
 * before this runs (assertDue), so the tokens are parseable inputs.
 */
export function deadlineRowTimes(
  dueAt: string,
  dueAllDay: boolean,
  settings: CalendarSettings,
): DeadlineRowTimes {
  if (dueAllDay) return { starts_at: dueAt, ends_at: dueAt, all_day: true };
  const instant = Date.parse(dueAt);
  if (Number.isNaN(instant))
    return { starts_at: dueAt, ends_at: dueAt, all_day: false };
  const minutes = settings.deadlineMinutes * 60_000;
  return {
    starts_at:
      settings.deadlinePosition === "start"
        ? dueAt
        : new Date(instant - minutes).toISOString(),
    ends_at:
      settings.deadlinePosition === "end"
        ? dueAt
        : new Date(instant + minutes).toISOString(),
    all_day: false,
  };
}

/**
 * Every Event field a generated row owns; `id`, `revision` and the two
 * timestamps are store decisions, not derived ones.
 */
export type DeadlineRowCore = Omit<
  Event,
  "id" | "revision" | "created_at" | "updated_at"
>;

/**
 * The derived row for a task under the given system calendar: the task's
 * title, its mapped block, and no recurrence of any kind. Rows are meeting-
 * typed rows of the Deadlines calendar (the type vocabulary is Task 5's;
 * the calendar identifies the row everywhere in the UI).
 */
export function deadlineRowCore(
  task: Task,
  calendar: Calendar,
): DeadlineRowCore {
  const times = deadlineRowTimes(
    task.dueAt ?? "",
    task.dueAllDay,
    calendar.settings,
  );
  return {
    calendar_id: calendar.id,
    uid: `deadline:${task.id}`,
    title: task.title,
    description: "",
    location: "",
    starts_at: times.starts_at,
    ends_at: times.ends_at,
    all_day: times.all_day,
    timezone: "UTC",
    rrule: null,
    exdates: [],
    rdates: [],
    recurrence_id: null,
    status: "confirmed",
    type: "meeting",
    source: "local",
    etag: null,
    task_id: task.id,
    note_path: null,
  };
}

const DEADLINE_OWNED_FIELDS: (keyof DeadlineRowCore)[] = [
  "calendar_id",
  "uid",
  "title",
  "description",
  "location",
  "starts_at",
  "ends_at",
  "all_day",
  "timezone",
  "rrule",
  "exdates",
  "rdates",
  "recurrence_id",
  "status",
  "type",
  "source",
  "etag",
  "task_id",
  "note_path",
];

const sameDeadlineValue = (a: unknown, b: unknown): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((value, index) => value === b[index])
    : a === b;

/**
 * The pure upsert both backends run after the task's row changed: exactly
 * one event per task in the system calendar — created, updated (the stored
 * row's identity is kept, the derived fields rewritten, the revision
 * rolled) or removed when the due date cleared. A row whose stored derived
 * fields already match writes nothing (`changed: false`, revision stable),
 * and duplicates of the task's row collapse onto the primary one. All
 * callers pass the same shapes, so the stores stay byte-comparable.
 */
export function syncDeadlineRow(
  rows: Event[],
  calendar: Calendar,
  task: Task,
  now: string,
  newId: () => string,
): { rows: Event[]; changed: boolean } {
  const isMine = (row: Event): boolean =>
    row.calendar_id === calendar.id && row.task_id === task.id;
  const own = rows.filter(isMine);
  if (task.dueAt === null || task.dueAt === undefined) {
    if (own.length === 0) return { rows, changed: false };
    return {
      rows: rows.filter((row) => !isMine(row)),
      changed: true,
    };
  }
  if (own.length === 0) {
    return {
      rows: [
        ...rows,
        {
          ...deadlineRowCore(task, calendar),
          id: newId(),
          revision: 1,
          created_at: now,
          updated_at: now,
        },
      ],
      changed: true,
    };
  }
  const current = own[0];
  const core = deadlineRowCore(task, calendar);
  const changed = DEADLINE_OWNED_FIELDS.some(
    (field) => !sameDeadlineValue(current[field], core[field]),
  );
  if (!changed) {
    return {
      rows: rows.filter((row) => row.id === current.id || !isMine(row)),
      changed: own.length > 1,
    };
  }
  return {
    rows: rows
      .filter((row) => row.id === current.id || !isMine(row))
      .map((row) =>
        row.id === current.id
          ? {
              ...core,
              id: current.id,
              revision: current.revision + 1,
              created_at: current.created_at,
              updated_at: now,
            }
          : row,
      ),
    changed: true,
  };
}

/**
 * Whether a listed event must stay hidden: rows of a deadline-kind calendar
 * are derived from a task, so a done task (which keeps its due date) hides
 * its row, and a row whose link is missing derives from nothing and is not
 * a row at all. Anything else lists as stored.
 */
export function isHiddenDeadlineRow(
  calendarKind: CalendarKind | undefined,
  taskId: string | null,
  tasks: readonly Pick<Task, "id" | "status">[],
): boolean {
  if (calendarKind !== "deadline") return false;
  const task = taskId ? tasks.find((entry) => entry.id === taskId) : undefined;
  return !task || task.status === "done";
}
export type WorkResult = {
  taskId: string;
  title: string;
  brief: string;
  output: string;
  simulated: true;
};

/* ------------------------------------------------------------------ *
 * Calendar surface (calendar-surface plan, Task 1)
 *
 * The calendar/event/due record types live in `./calendar-types.js` and are
 * re-exported here so every import path that reads `shared/types` sees the
 * whole public shape. Rule logic (validation, remote-field ownership, due
 * shapes) lives in `./calendar-rules.ts` / `./due-date.ts` — shared word for
 * word by the server routes and the demo double.
 * ------------------------------------------------------------------ */

export type {
  Calendar,
  CalendarCreateRequest,
  CalendarKind,
  CalendarSettings,
  CalendarUpdateRequest,
  Event,
  EventCreateRequest,
  EventExceptionRequest,
  EventListOptions,
  EventSeriesEditFields,
  EventSplitRequest,
  EventStatus,
  EventType,
  EventUpdateRequest,
  ImportCalendarRequest,
  ImportCalendarResult,
  SeriesSplitResult,
} from "./calendar/calendar-types.js";
/**
 * One expanded instance of a recurring event (calendar plan Task 7). The
 * engine itself lives in `./recurrence.js`; only the public shape is
 * re-exported here so every `shared/types` import path sees it.
 */
export type { Occurrence } from "./calendar/recurrence.js";

/* ------------------------------------------------------------------ *
 * Workspace and ingestion (see docs/Domains/Workspace/Ingestion Contract.md)
 * ------------------------------------------------------------------ */

export type SourceId = "hermes-cloud" | "hermes-local" | "codex";
export const SOURCE_IDS: SourceId[] = ["hermes-cloud", "hermes-local", "codex"];

export type Workspace = {
  id: string;
  name: string;
  /** Absolute path on the host. Never assume a single global root. */
  root: string;
  /** Path globs skipped by the index and the note tree. */
  excludes: string[];
  /** e.g. "Daily/YYYY/MM/YYYY-MM-DD.md" */
  dailyPattern: string;
};

/** General workspace file; no absolute paths or bytes in list DTOs. */
export type WorkspaceFile = {
  path: string;
  kind: "text" | "binary";
  revision: string;
  size: number;
  mediaType: string;
};

/**
 * Metadata-only probe. Never carries bytes; `revision` is null when the
 * metadata hash cap was exceeded and the caller must not treat it as a
 * current save revision.
 */
export type WorkspaceFileMetadata = {
  path: string;
  kind: "text" | "binary";
  size: number;
  mediaType: string;
  /** Full-content SHA-256, or null when hashing exceeded the metadata cap. */
  revision: string | null;
  revisionDeferred: boolean;
};

export type SnapshotFileMetadata = WorkspaceFileMetadata & {
  snapshotId: string;
};

/** Metadata probe for an indexed Markdown note. */
export type NoteMetadata = {
  path: string;
  size: number;
  revision: string | null;
  revisionDeferred: boolean;
  mediaType: "text/markdown";
};

/** One bounded content-search hit in the indexed Markdown note scope. */
export type NoteSearchHit = { path: string; line: number; snippet: string };

export type NoteSearchWarning = {
  path: string;
  reason: "too-large" | "unreadable" | "scan-budget" | "file-budget";
};

/**
 * Bounded, honest search result. `truncated` means the returned hits are not
 * proven complete; callers must not present them as the full result set.
 */
export type NoteSearchResult = {
  scope: "note-contents";
  query: string;
  hits: NoteSearchHit[];
  truncated: boolean;
  limit: number;
  filesScanned: number;
  bytesRead: number;
  caps: { hits: number; files: number; fileBytes: number; totalBytes: number };
  warnings: NoteSearchWarning[];
};

/** Authoritative Obsidian link format for one workspace. */
export type WorkspaceLinkSettings = {
  workspaceId: string;
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
  /** `default` means the documented fallback, not a fabricated vault read. */
  source: "obsidian" | "default";
  detail: string;
};

/** Non-fatal limits encountered while building a listing page. */
export type WorkspaceFileWarning = {
  path: string;
  reason:
    "unreadable" | "unstable" | "revision-deferred" | "classification-sampled";
};

/**
 * Bounded file listing. `nextCursor` is opaque; pass it back unchanged. An
 * empty page with a non-null cursor is valid (scan bound reached).
 */
export type WorkspaceFilePage = {
  files: WorkspaceFile[];
  nextCursor: string | null;
  warnings: WorkspaceFileWarning[];
};

export type WorkspaceFileListOptions = {
  cursor?: string;
  limit?: number;
};

/** One path an import or export deliberately did not touch. */
export type WorkspaceTransferSkip = {
  path: string;
  reason:
    | "git-metadata"
    | "symlink"
    | "not-a-regular-file"
    | "invalid-path"
    | "unreadable"
    /** The manifest remembers this path but the vault-side file is gone. */
    | "deleted-in-vault";
};

/** One file import refused to overwrite; the destination bytes are intact. */
export type WorkspaceImportRefusal = {
  path: string;
  reason:
    "destination-exists" | "destination-symlink" | "destination-not-a-file";
};

export type WorkspaceImportResult = {
  workspaceId: string;
  source: string;
  /** Workspace-relative prefix the folder was copied under ("" for the root). */
  target: string;
  written: string[];
  unchanged: string[];
  createdDirectories: string[];
  refused: WorkspaceImportRefusal[];
  skipped: WorkspaceTransferSkip[];
};

/** One file export refused to overwrite; the Obsidian-side bytes are intact. */
export type WorkspaceExportRefusal = {
  path: string;
  reason:
    | "changed-since-import"
    | "not-imported"
    | "destination-symlink"
    | "destination-not-a-file";
};

export type WorkspaceExportResult = {
  workspaceId: string;
  target: string;
  written: string[];
  unchanged: string[];
  refused: WorkspaceExportRefusal[];
  skipped: WorkspaceTransferSkip[];
};

/** Immutable checkpoint identity; never a current file revision. */
export type Snapshot = {
  id: string;
  workspaceId: string;
  parentId: string | null;
  createdAt: string;
  cause: string;
  label: string | null;
};

/** One reviewed path change in a restore preview. */
export type RestoreChange = {
  path: string;
  action: "add" | "change" | "remove";
  /** `directory` changes carry no bytes and are used for empty/missing dirs. */
  kind: "text" | "binary" | "directory";
  /** Revision observed when the preview was created; null means absent. */
  expectedRevision: string | null;
  /** Revision the path will have after restore; null when removed. */
  targetRevision: string | null;
  /** Bounded text diff, or null for binary/removal/directory. */
  diff: string | null;
  /** Optional file-mode precondition/comparison for stale-preview checks. */
  beforeMode?: "100644" | "100755" | null;
  /** Optional resulting mode; null/omitted for directory/removal changes. */
  afterMode?: "100644" | "100755" | null;
  /**
   * Optional presentation compatibility for demo/client callers that model
   * directories as folders. Server sets this alongside `kind`.
   */
  entryKind?: "file" | "folder";
};

/** Preview token binds workspace, snapshot, path scope, revisions and policy. */
export type RestorePreview = {
  token: string;
  snapshotId: string;
  workspaceId: string;
  path: string | null;
  changes: RestoreChange[];
  warnings: string[];
  expiresAt: string;
};

/** Explicit destructive history purge preview; never an ordinary delete. */
export type HistoryPurgePreview = {
  token: string;
  workspaceId: string;
  snapshots: Snapshot[];
  /** Reviewed head snapshot id; apply refuses a newer/different head. */
  headId?: string | null;
  bytes: number;
  warnings: string[];
  expiresAt: string;
  /** Honest limit: removal of references is not secure erasure. */
  secureErase: false;
};

export type HistoryPurgeResult = {
  workspaceId: string;
  removedSnapshots: number;
  bytes: number;
  secureErase: false;
  /** True when blob objects are no longer reachable from a ref. */
  unreachableObjects: boolean;
  detail: string;
};

export type RecoveryHealth = {
  workspaceId: string;
  ok: boolean;
  recoveryRequired: boolean;
  pending: number;
  detail: string;
};

/** Reachable history bytes only; never a secure-erasure or backup claim. */
export type RecoveryUsage = {
  workspaceId: string;
  bytes: number | null;
  snapshots: number | null;
  measured: "reachable-history" | "unavailable";
  detail: string;
};

/** Effective capture policy; includes affect future capture only. */
export type RecoveryPolicy = {
  workspaceId: string;
  /** Workspace-relative globs deliberately included despite defaults. */
  includes: string[];
  updatedAt: string | null;
  /** True only when the saved policy matches the effective policy exactly. */
  reviewed: boolean;
  reviewedAt: string | null;
  /** Stable hash of the exact effective policy bound by review. */
  signature: string;
  /** True when capture is blocked until an explicit reviewed save. */
  reviewRequired: boolean;
  /** Human-readable default ordinary-file exclusions that `includes` overrides. */
  defaultExclusions: string[];
  /** Human-readable exclusions that can never be overridden. */
  immutableExclusions: string[];
  limitations: string[];
};

export type RecoveryHistoryHealth = {
  ok: boolean;
  detail: string;
  version: number;
  lastScanAt: string | null;
  lastError: string | null;
  limitations: string[];
};

/** Additive recovery status; the original RecoveryHealth fields are retained. */
export type RecoveryStatus = RecoveryHealth & {
  usage: RecoveryUsage;
  policy: RecoveryPolicy;
  history: RecoveryHistoryHealth;
  /** Capture gate state before any protected mutation is accepted. */
  reviewRequired: boolean;
  capture: { state: "review-required" | "ready"; detail: string };
};

/** A Git repository discovered inside a registered workspace. */
export type RepositoryKind = "git-directory" | "git-file";

export type Repository = {
  id: string;
  workspaceId: string;
  /** Workspace-relative host path; "." means the workspace root itself. */
  path: string;
  /** Whether the protected file layer currently covers this repository. */
  protected: boolean;
  /** Read-only detection result; never inferred from repository config. */
  kind?: RepositoryKind;
};

export type CloneJobState =
  "queued" | "running" | "checkpointing" | "ready" | "cancelled" | "failed";

/** Coarse progress only; no raw Git/SSH output or credentials. */
export type CloneProgress = {
  phase: "connecting" | "receiving" | "materializing" | "checkpointing";
  percent: number;
};

export type CloneJob = {
  id: string;
  workspaceId: string;
  /** Workspace-relative destination path. */
  path: string;
  state: CloneJobState;
  /** Bounded, redacted operator detail; never raw stderr. */
  detail: string;
  repositoryId: string | null;
  /** Protection is separate from job state so a failed checkpoint is honest. */
  protection: "none" | "protected";
  /** True only when a visible destination can be protected again by retry. */
  retryable: boolean;
  /** Whether the destination bytes are already visible to the user. */
  destination: "absent" | "visible";
  /** Display-only URL with credentials removed; never used for execution. */
  url: string | null;
  progress: CloneProgress | null;
  createdAt: string;
  updatedAt: string;
};

/** Browser-side byte response; the server uses Buffer, which extends Uint8Array. */
export type WorkspaceFileContents = {
  file: WorkspaceFile;
  bytes: Uint8Array;
  /** Server-enforced cap that admitted this read. */
  readLimit?: number;
};

export type TurnStatus =
  "completed" | "failed" | "interrupted" | "usage_limited" | "unknown";

export type ItemKind =
  | "user_message"
  | "assistant_message"
  | "reasoning"
  | "tool_call"
  | "tool_result"
  | "file_edit"
  | "unknown";

export type IngestItem = {
  id: string;
  ordinal: number;
  kind: ItemKind;
  role: "user" | "assistant" | "system" | "tool" | null;
  text: string;
  toolName: string | null;
  filePath: string | null;
  timestamp: string | null;
};

export type IngestTurn = {
  id: string;
  status: TurnStatus;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  items: IngestItem[];
};

export type IngestSession = {
  /** `source:externalId` — the stable composite key. */
  id: string;
  source: SourceId;
  externalId: string;
  title: string;
  model: string | null;
  cwd: string | null;
  gitBranch: string | null;
  startedAt: string | null;
  endedAt: string | null;
  archived: boolean;
  tokens: number | null;
  messageCount: number | null;
  turns: IngestTurn[];
};

/** What the UI receives: no items, only metadata and counts. */
export type SessionSummary = Omit<IngestSession, "turns"> & {
  turnCount: number;
  userTurns: number;
  assistantTurns: number;
  toolCalls: number;
  lastActivityAt: string | null;
  proposalId: string | null;
};

export type Digest = {
  summary: string;
  decisions: string[];
  actions: string[];
  toolCalls: number;
  tools: { name: string; count: number }[];
  files: string[];
  noteRefs: { path: string; link: string; reason: "mentioned" | "edited" }[];
  outcome: TurnStatus;
};

export type ProposalStatus = "pending" | "applied" | "rejected" | "conflict";

/**
 * A fresh comparison of one pending proposal and a short-lived, single-use
 * authority to approve exactly that reviewed proposal. The token binds the
 * proposal id/content/status, principal, workspace and target existence and
 * revision; nothing here is a reusable grant.
 */
export type ProposalReview = {
  proposal: Proposal;
  /** The target as read at review time; null when the note does not exist. */
  current: Note | null;
  reviewToken: string;
  expiresAt: string;
};

export type Proposal = {
  id: string;
  /** Dedupe key `source:session:lastItemId`; one proposal per cursor. */
  key: string;
  source: SourceId;
  sessionId: string;
  externalSessionId: string;
  principal: string;
  title: string;
  targetPath: string;
  baseRevision: string | null;
  /** The whole note for a replace; the addition for an append. */
  content: string;
  /**
   * What applying means. Absent is the historical inference: an append when the
   * proposal has a base revision, a create when it has none. `replace` carries
   * the whole note — the shape a hand edit and a tool-filed edit both have.
   */
  operation?: "append" | "replace";
  digest: Digest;
  createdAt: string;
  status: ProposalStatus;
  decidedAt: string | null;
  appliedRevision: string | null;
  /** Present when the last apply attempt was refused by policy. */
  denial: string | null;
};

export type Verb =
  "read" | "propose" | "append" | "write" | "delete" | "rename";
export const VERBS: Verb[] = [
  "read",
  "propose",
  "append",
  "write",
  "delete",
  "rename",
];

export type GrantScope = {
  workspaceId: string;
  /** Path globs, e.g. "Daily/**". Empty means the whole workspace. */
  globs: string[];
  notePaths: string[];
  sessionId: string | null;
  taskId: string | null;
};

export type Grant = {
  id: string;
  principal: string;
  scope: GrantScope;
  verbs: Verb[];
  createdAt: string;
  revokedAt: string | null;
  note: string;
};

export type EffectivePermission = {
  /** Workspace that was actually inspected. */
  workspaceId: string;
  principal: string;
  path: string;
  verb: Verb;
  /** Exact session binding supplied to the inspection; null means none. */
  sessionId: string | null;
  /** Exact task binding supplied to the inspection; null means none. */
  taskId: string | null;
  allowed: boolean;
  reason: string;
  grantId: string | null;
};

export type AuditEntry = {
  id: string;
  at: string;
  principal: string;
  action: string;
  target: string;
  sessionId: string | null;
  grantId: string | null;
  outcome: "allowed" | "denied" | "conflict" | "failed";
  revisionBefore: string | null;
  revisionAfter: string | null;
  detail: string;
};

/**
 * How much friction an agent's write meets. `read-only` refuses, `propose`
 * files a proposal for review, `auto` writes through the same revision-checked
 * path a human save uses. The workspace default is `propose`; narrower rules
 * may tighten freely and may only widen as an explicit, logged grant (Q11).
 */
export type ApprovalTier = "read-only" | "propose" | "auto";
export const APPROVAL_TIERS: ApprovalTier[] = ["read-only", "propose", "auto"];

/**
 * A per-agent ("principal") and/or per-scope ("globs"/"notePaths") override of
 * the workspace's default tier. `principal: null` applies to every agent.
 * `grant` is true only for a rule that was created as a widening — a labelled,
 * audited exception, never an accident of a mistyped glob.
 */
export type TierRule = {
  id: string;
  principal: string | null;
  scope: {
    workspaceId: string;
    globs: string[];
    notePaths: string[];
  };
  tier: ApprovalTier;
  grant: boolean;
  createdAt: string;
  note: string;
  revokedAt: string | null;
};

/** The workspace's tier policy: one default plus the rules that narrow it. */
export type AgentPolicy = {
  workspaceId: string;
  defaultTier: ApprovalTier;
  rules: TierRule[];
};

/** Why one (principal, path) pair resolves to the tier it does. */
export type TierResolution = {
  workspaceId: string;
  principal: string;
  path: string;
  tier: ApprovalTier;
  /** The rule that decided it; null means the workspace default decided it. */
  ruleId: string | null;
  reason: string;
};

export type SourceStatus = {
  id: SourceId;
  label: string;
  /** "unconfigured" is not an error: the source simply has no connection yet. */
  state: "ok" | "empty" | "stale" | "error" | "unconfigured";
  detail: string;
  lastSyncAt: string | null;
  sessionCount: number;
  pendingProposals: number;
};

export type SyncResult = {
  source: SourceId;
  state: SourceStatus["state"];
  detail: string;
  sessionsRead: number;
  proposalsCreated: number;
  skipped: number;
};

export type AuthStatus = {
  required: boolean;
  authenticated: boolean;
  user: string | null;
};

export type BacklinkHit = { source: string; line: number; context: string };
export type BacklinksResult = {
  linked: BacklinkHit[];
  unlinked: BacklinkHit[];
};

/**
 * One note's declared Obsidian aliases (`aliases:` in its frontmatter). The
 * reader uses the workspace list to resolve `[[An Alias]]`; only listed
 * paths — never an invented one — can win, and a name two notes claim stays
 * ambiguous.
 */
export type NoteAliasEntry = { path: string; aliases: string[] };

/**
 * Result of `store.rename`: the moved note (`note`) plus every other note
 * whose links were rewritten to follow it (`rewritten`, sorted). Rewritten
 * notes change bytes, so their revisions move and a stale write gets a clean
 * 409. The moved note's fields are mirrored at the top level because the
 * `/rename` response has always serialized as a bare `Note`
 * (`src/client/api.ts` `request<Note>`; `XWorkspace` `setNote(renamed)`), and those
 * consumers are outside the rename-rewrite change's scope.
 */
export type RenameResult = Note & {
  note: Note;
  rewritten: string[];
};
export type AgentDriver = "openai-compatible" | "hermes-cloud" | "hermes-local";
export type AgentToolId =
  | "note_search"
  | "note_read"
  | "date"
  | "note_write"
  | "note_propose"
  /* ---------------------------------------------------------------- *
   * Calendar reads (calendar-surface plan, Task 11). Read-only over
   * `Events.list`/`Events.get` exactly as the HTTP API serves them — no
   * calendar create/update/delete tool exists this build (spec: write
   * tools and the approval queue land with the agent-rules slice).
   * Every id here must keep a `PARITY` row (shared/agents/parity.ts, compile
   * gate) naming the Calendar view/filter that performs the same read.
   * ---------------------------------------------------------------- */
  | "calendar.list_events"
  | "calendar.get_event"
  | "calendar.free_busy";
export type AgentConfig = {
  id: string;
  name: string;
  driver: AgentDriver;
  model: string;
  /** Empty string for hermes drivers; only openai-compatible needs an endpoint. */
  baseUrl: string;
  systemPrompt: string;
  playbook: string;
  tools: AgentToolId[];
  /**
   * Sent as `reasoning_effort` on openai-compatible turns. Absent means the
   * provider's own default — never a value Agent OS invented.
   */
  reasoning?: ReasoningEffort;
  /**
   * The route the agent's own turns run on (agent-wiring plan, T3). Absent
   * for agents that still run purely on the legacy driver fields; null
   * releases the agent back to them.
   */
  defaultRouteId?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** The composer's reasoning bar writes this on the agent. */
export type ReasoningEffort = "low" | "medium" | "high";

/* ------------------------------------------------------------------ *
 * Chat sessions and transcripts (chat-with-agents plan, Task 2)
 * ------------------------------------------------------------------ */

/** One source a tool surfaced during a turn; rendered as a chip, never invented. */
export type SourceRef = { path: string; label: string };
export type ToolEvent = {
  tool: AgentToolId;
  input: unknown;
  sources: SourceRef[];
  summary: string;
};
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  toolEvents: ToolEvent[];
  clientTurnId: string | null;
  /** Name snapshot of the route the turn ran on; null for legacy/hermes dispatch. */
  route?: string | null;
  /** Name snapshot of the failed primary route when a fallback answered. */
  fallbackFrom?: string | null;
  createdAt: string;
};
export type ChatSession = {
  id: string;
  agentId: string;
  /** Name snapshot at session creation; the agent can be renamed later. */
  agentName: string;
  /** Drift snapshot per Review Focus 1: the driver this session is bound to. */
  driver: AgentDriver;
  title: string;
  providerThreadId: string | null;
  createdAt: string;
  updatedAt: string;
};
/**
 * Trash entry for a removed chat session: the `TrashItem` shape extended by
 * the `kind: "chat-session"` discriminator. The session and its transcript
 * ride along serialized in `content` as `{ session, messages }`.
 */
export type ChatSessionTrashItem = TrashItem & { kind: "chat-session" };
/**
 * Discriminates chat-session trash records end-to-end: they restore into the
 * sessions/messages stores and never become notes. The `kind` field is the
 * discriminator — a note may legitimately live under a `chat-sessions/` path.
 */
export const isChatSessionTrashItem = (
  item: TrashItem,
): item is ChatSessionTrashItem =>
  (item as Partial<ChatSessionTrashItem>).kind === "chat-session";

/* ------------------------------------------------------------------ *
 * Agent and chat HTTP request/response DTOs (chat-with-agents plan,
 * Task 6). The client (Task 7) mirrors these shapes exactly.
 * ------------------------------------------------------------------ */

/** `POST /agents` body; store owns id/timestamps. */
export type AgentCreateRequest = Omit<
  AgentConfig,
  "id" | "createdAt" | "updatedAt"
>;
/** `PATCH /agents/:id` body; id/createdAt/updatedAt are never patchable. */
export type AgentUpdateRequest = Partial<AgentCreateRequest>;
/**
 * `GET /agents/keys` entry: the driver's credential env name and whether it
 * is set. Values are never reported — set/unset booleans only.
 */
export type AgentKeyStatus = { driver: AgentDriver; env: string; set: boolean };
/** `POST /chat/sessions` body. */
export type ChatSessionCreateRequest = { agentId: string };
/** `PATCH /chat/sessions/:id` body. */
export type ChatSessionUpdateRequest = { title: string };
/** `GET /chat/sessions/:id` response: the session and its full transcript. */
export type ChatSessionDetail = {
  session: ChatSession;
  messages: ChatMessage[];
};
/**
 * `POST /chat/sessions/:id/turns` body. `clientTurnId` is the client-supplied
 * idempotency key: a retry with the same key replays the stored pair instead
 * of running the driver again. The turn's user message (intent) is persisted
 * BEFORE dispatch; a turn whose intent exists without a completed reply is
 * outcome-unknown and is NEVER re-dispatched — a duplicate (with or without
 * `resume: true`, kept for wire compatibility only) returns the typed
 * `turn-outcome-unknown` error. Recovery is a new session.
 */
export type ChatTurnRequest = {
  message: string;
  clientTurnId: string;
  resume?: boolean;
};
/**
 * `POST /chat/sessions/:id/turns` response: the persisted user/assistant pair
 * of the turn, in order (on a resumed turn the stored user intent is reused,
 * never duplicated).
 */
export type ChatTurnResponse = { messages: [ChatMessage, ChatMessage] };

/* ------------------------------------------------------------------ *
 * Credentials and routes (agent-wiring plan, T1/T2)
 * ------------------------------------------------------------------ */

/** Providers the app can hold an account for. */
export type CredentialProvider =
  | "openai"
  | "anthropic"
  | "google"
  | "openrouter"
  | "ollama-cloud"
  | "nous"
  | "custom";
/** A static key, or an OAuth token bundle (the OpenAI plan path). */
export type CredentialKind = "api_key" | "oauth";
/** What an endpoint may return: never the secret itself. */
export type CredentialSummary = {
  id: string;
  provider: CredentialProvider;
  kind: CredentialKind;
  label: string;
  /** Explicit endpoint; "" uses the provider's own base. */
  baseUrl: string;
  /** Last four characters, or "" when the secret is too short to reveal any. */
  last4: string;
  /** False for a placeholder row created by an import whose key is not available. */
  set: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};
export type CredentialCreateRequest = {
  provider: CredentialProvider;
  kind: CredentialKind;
  label: string;
  /** API key, or an OAuth token bundle serialized as JSON. */
  secret: string;
  /** Explicit endpoint override; required to list models for `custom`. */
  baseUrl?: string;
};
export type CredentialUpdateRequest = {
  label?: string;
  secret?: string;
  /** Explicit endpoint; used by the model listing (T9) when the provider allows it. */
  baseUrl?: string;
};

/**
 * Cached `GET /v1/models` for one credential (agent-wiring plan, T9). A
 * provider that does not offer a listing the app can read reports
 * supportsListing false and an empty list — the picker stays free-text.
 * A failed listing is recorded in `error` and never fails the save.
 */
export type CredentialModelList = {
  credentialId: string;
  supportsListing: boolean;
  models: string[];
  fetchedAt: string | null;
  error: string | null;
};

/**
 * T8 — result of `POST /oauth/openai/start`: the OpenAI authorize URL the
 * browser must open so the person can name the app and consent. Tokens ride
 * the server-side credential store only; nothing here carries one.
 */
export type OpenAiPlanStart = {
  authorizeUrl: string;
};

/**
 * A named route: the unit an agent's turns run on. `description` is the
 * routing signal — write it as an instruction ("software implementation,
 * refactors, tests"), never as a product name.
 */
export type Route = {
  id: string;
  name: string;
  description: string;
  credentialId: string;
  model: string;
  /**
   * Explicit OpenAI-compatible endpoint for this route; "" resolves to the
   * provider's own base (and is required for the `custom` provider's turns).
   */
  baseUrl: string;
  params: { reasoning_effort?: ReasoningEffort };
  /** Ordered fallbacks, tried once each when the primary is capped or errors. */
  fallbackRouteIds: string[];
  createdAt: string;
  updatedAt: string;
};
export type RouteCreateRequest = Omit<
  Route,
  "id" | "createdAt" | "updatedAt" | "baseUrl"
> & { baseUrl?: string };
export type RouteUpdateRequest = Partial<RouteCreateRequest>;

/* ------------------------------------------------------------------ *
 * MCP connections (agent-wiring plan, lane A) — the store rows the
 * first-party composer may call. Probing arrives with T5; the import
 * (T6) and the screens (T7) use the row shape and the URL servers.
 * ------------------------------------------------------------------ */

/** One discovered MCP tool, persisted on the connection row (T5). */
export type McpToolInfo = {
  name: string;
  description: string;
};

/** Typed, bounded probe failure categories; none carry secret material. */
export type McpProbeErrorCode =
  | "mcp-unreachable"
  | "mcp-handshake-failed"
  | "mcp-timeout"
  | "mcp-unauthorized";

/** Last probe recorded on the row; `error` is redacted upstream text. */
export type McpProbeResult = {
  at: string;
  ok: boolean;
  /** Present when ok: false — one redacted sentence, no bodies, no tokens. */
  error?: string;
  code?: McpProbeErrorCode;
  toolCount?: number;
};

export type McpConnection = {
  id: string;
  name: string;
  /** stdio servers are never imported (they run on their own machine). */
  transport: "http" | "sse";
  url: string;
  /** Credential id for the bearer token, or null when none is stored. */
  secretRef: string | null;
  enabled: boolean;
  /** Discovered tools from the last successful probe; secrets never stored. */
  tools: McpToolInfo[];
  /** Most recent probe outcome, or null when the row has not been probed. */
  lastProbe: McpProbeResult | null;
  createdAt: string;
};
export type McpConnectionCreateRequest = {
  name: string;
  transport: "http" | "sse";
  url: string;
  secretRef?: string | null;
  enabled?: boolean;
};
export type McpConnectionUpdateRequest = Partial<McpConnectionCreateRequest>;

/* ------------------------------------------------------------------ *
 * Hermes config.yaml import (agent-wiring plan, T6). Preview only:
 * nothing is written until an apply names its ticked items.
 * ------------------------------------------------------------------ */

export type HermesRouteImportItem = {
  name: string;
  action: "add" | "update" | "unchanged";
  ticked: boolean;
  description: string;
  model: string;
  provider: string;
  /** Explicit endpoint when the config carries one (model.base_url). */
  baseUrl?: string;
  reasoningEffort?: "low" | "medium" | "high";
  /** fallback_providers resolved to route names, in config order. */
  fallbackNames: string[];
  /** Names referenced as fallbacks that match no route in this import. */
  unresolvedFallbacks: string[];
  credential: {
    /** Set when an existing credential (any key state) serves this provider. */
    id?: string;
    label: string;
    needsKey: boolean;
  };
};

export type HermesImportPreview = {
  routes: HermesRouteImportItem[];
  /** Existing routes absent from the import — listed, unticked, untouched. */
  keptRoutes: { id: string; name: string }[];
  connections: {
    name: string;
    transport: "http" | "sse";
    url: string;
    /** True when the config carried a token; the token is never echoed. */
    hasToken: boolean;
    action: "add" | "update" | "unchanged";
    ticked: boolean;
  }[];
  keptConnections: { id: string; name: string }[];
  /** stdio servers: listed as skipped, never spawned, command shown verbatim. */
  skipped: { name: string; reason: string; command: string }[];
  defaultRouteName: string | null;
  warnings: string[];
};

export type HermesImportApplyRequest = {
  config: string;
  /** Default: every add/update item. Named items restrict the apply. */
  apply?: { routes?: string[]; connections?: string[] };
};

export type HermesImportApplyResult = {
  appliedRoutes: { id: string; name: string; action: "add" | "update" }[];
  appliedConnections: { id: string; name: string; action: "add" | "update" }[];
  /** Placeholder credentials created during this apply. */
  placeholderCredentials: { id: string; provider: string; label: string }[];
  skipped: { name: string; reason: string; command: string }[];
  warnings: string[];
};

/* ------------------------------------------------------------------ *
 * Event types and templates (calendar-surface plan, Task 5)
 *
 * `EventType` itself arrives from `./calendar-types.js` (Task 1 record
 * shape); this block adds the create request and the seed data the server
 * store, the demo double and the UI all read from one place. `Event.type`
 * stays an opaque string — these rows only give labels, glyphs, filter
 * values and default durations. The calendar colour bar is always
 * calendar-based; a type's `color` identifies the row in pickers and
 * glyphs, never the rendered event.
 * ------------------------------------------------------------------ */

/** The form default for an event without an explicit type (spec wording). */
export const DEFAULT_EVENT_TYPE = "meeting";
/** Glyph used when a created type carries none. */
export const DEFAULT_EVENT_GLYPH = "•";
/** Default duration in minutes when a created type carries none. */
export const DEFAULT_EVENT_TYPE_DURATION = 60;
/**
 * The six built-in types, seeded verbatim by the server store and the demo
 * double on first list. Ids are stable slugs (they are the `typeOf` default
 * and the filter vocabulary the view builder historically referenced);
 * custom rows get generated ids. Built-ins are never client-creatable and
 * never deletable.
 */
export const BUILTIN_EVENT_TYPES: EventType[] = [
  {
    id: "meeting",
    name: "Meeting",
    glyph: "👥",
    color: "#6b7280",
    duration: 60,
    revision: 1,
    builtin: true,
  },
  {
    id: "deep-work",
    name: "Deep work",
    glyph: "🧠",
    color: "#2563eb",
    duration: 90,
    revision: 1,
    builtin: true,
  },
  {
    id: "review",
    name: "Review",
    glyph: "📋",
    color: "#0d9488",
    duration: 60,
    revision: 1,
    builtin: true,
  },
  {
    id: "errand",
    name: "Errand",
    glyph: "🚗",
    color: "#d97706",
    duration: 45,
    revision: 1,
    builtin: true,
  },
  {
    id: "workout",
    name: "Workout",
    glyph: "💪",
    color: "#dc2626",
    duration: 60,
    revision: 1,
    builtin: true,
  },
  {
    id: "personal",
    name: "Personal",
    glyph: "🏡",
    color: "#7c3aed",
    duration: 60,
    revision: 1,
    builtin: true,
  },
];
/**
 * `POST /api/event-types` body; `id`, `revision` and `builtin` are store
 * decisions. `DELETE /api/event-types/:id` carries `{ revision }` — the row
 * read at decision time.
 */
export type EventTypeCreateRequest = {
  name: string;
  glyph?: string;
  color?: string;
  duration?: number;
};

/* ------------------------------------------------------------------ *
 * Saved calendar views and immutable versions (calendar-surface plan,
 * Task 4). A View is a named, re-appliable configuration of the Kanban
 * calendar renderer. The spec's view `layout` names the layout the saved
 * view drives: Board and List keep their fixed layouts this build, so a
 * stored view always targets one of the calendar layouts and the registry
 * generalizes later in the plan. Updating a view never edits history —
 * every update appends a ViewVersion snapshot, and a restore is an
 * ordinary update whose payload is an older snapshot, which appends the
 * next version with the restored values.
 * ------------------------------------------------------------------ */

/** The surface a View belongs to; "Kanban" hosts every saved view this build. */
export type ViewSurface = "Kanban";
/** The renderer layout a saved view drives (calendar layouts only this build). */
export type ViewLayout = "month" | "week" | "day" | "agenda";
/** Working window of a view's hour grids; the renderer default mirrors 07–22. */
export type ViewHours = { start: number; end: number };
/** The filters a View applies to the calendar renderer. */
export type ViewConfig = {
  /** Calendar ids the view shows; empty means every calendar. */
  calendars: string[];
  /**
   * Event-type ids; empty means all. Opaque strings — the type store and
   * its rows arrive with Task 5.
   */
  types: string[];
  /** Case-insensitive match over title/description/location; "" disables it. */
  search: string;
  hours: ViewHours;
  /** Show only events linked to a task or a note. */
  linkedOnly: boolean;
  density: "comfortable" | "compact";
};
export type View = {
  id: string;
  surface: ViewSurface;
  name: string;
  layout: ViewLayout;
  config: ViewConfig;
  /**
   * Current version number, equal to the newest snapshot's version. PATCH
   * and DELETE must carry it; a stale value answers 409 (spec: every
   * mutation carries a revision or ETag).
   */
  version: number;
  created_at: string;
  updated_at: string;
};
/**
 * One immutable snapshot of a view. `name` and `layout` ride beside
 * `config` so a rename or layout switch diffs and restores like any other
 * field. Snapshots are only ever inserted — no update, no delete of a
 * single version (removing a whole view removes its snapshots with it).
 */
export type ViewVersion = {
  view_id: string;
  version: number;
  name: string;
  layout: ViewLayout;
  config: ViewConfig;
  created_at: string;
};
/** POST /views body; id/surface/version/timestamps are the store's. */
export type ViewCreateRequest = {
  name: string;
  layout?: ViewLayout;
  config?: ViewConfig;
};
/** PATCH /views/:id body; each provided field replaces the stored one. */
export type ViewUpdateRequest = {
  name?: string;
  layout?: ViewLayout;
  config?: ViewConfig;
};
