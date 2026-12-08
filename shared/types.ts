export type Entry = { path: string; kind: "file" | "folder" };
export type Note = { path: string; content: string; revision: string };
export type TrashItem = Note & { id: string; deletedAt: string };
export type TaskStatus = "inbox" | "ready" | "doing" | "done";
export type Task = {
  id: string;
  title: string;
  brief: string;
  status: TaskStatus;
  outcome: string;
  revision: number;
};
export type ProjectStatus = "planned" | "active" | "paused" | "completed";
export type Project = {
  id: string;
  title: string;
  outcome: string;
  status: ProjectStatus;
  taskIds: string[];
  notePaths: string[];
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
};
export type WorkResult = {
  taskId: string;
  title: string;
  brief: string;
  output: string;
  simulated: true;
};

/* ------------------------------------------------------------------ *
 * Workspace and ingestion (see docs/ingestion-contract.md)
 * ------------------------------------------------------------------ */

export type SourceId = "hermes-cloud" | "hermes-local" | "codex";
export const SOURCE_IDS: SourceId[] = [
  "hermes-cloud",
  "hermes-local",
  "codex",
];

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

/** A general workspace file; no absolute paths or bytes in list DTOs. */
export type WorkspaceFile = {
  path: string;
  kind: "text" | "binary";
  revision: string;
  size: number;
  mediaType: string;
};

/** Non-fatal limits encountered while building a listing page. */
export type WorkspaceFileWarning = {
  path: string;
  reason:
    | "unreadable"
    | "unstable"
    | "revision-deferred"
    | "classification-sampled";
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
  | "queued"
  | "running"
  | "checkpointing"
  | "ready"
  | "cancelled"
  | "failed";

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
};

export type TurnStatus =
  | "completed"
  | "failed"
  | "interrupted"
  | "usage_limited"
  | "unknown";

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
  content: string;
  digest: Digest;
  createdAt: string;
  status: ProposalStatus;
  decidedAt: string | null;
  appliedRevision: string | null;
  /** Present when the last apply attempt was refused by policy. */
  denial: string | null;
};

export type Verb = "read" | "propose" | "append" | "write" | "delete" | "rename";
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
  principal: string;
  path: string;
  verb: Verb;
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
