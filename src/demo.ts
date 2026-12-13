import type {
  AgentConfig,
  AgentCreateRequest,
  AgentDriver,
  AgentKeyStatus,
  AgentPolicy,
  AgentToolId,
  AgentUpdateRequest,
  ApprovalTier,
  AuditEntry,
  BacklinkHit,
  BacklinksResult,
  Calendar,
  CalendarCreateRequest,
  CalendarSettings,
  CalendarUpdateRequest,
  ChatMessage,
  ChatSession,
  ChatSessionCreateRequest,
  ChatSessionDetail,
  ChatSessionUpdateRequest,
  ChatTurnResponse,
  CredentialModelList,
  CredentialSummary,
  Digest,
  EffectivePermission,
  Entry,
  Event,
  EventCreateRequest,
  EventListOptions,
  EventUpdateRequest,
  EventStatus,
  Grant,
  HermesImportApplyResult,
  HermesImportPreview,
  HistoryPurgePreview,
  HistoryPurgeResult,
  McpConnection,
  Note,
  NoteAliasEntry,
  NoteMetadata,
  NoteSearchResult,
  OpenAiPlanStart,
  Proposal,
  ProposalReview,
  ProposalStatus,
  RestorePreview,
  RecoveryPolicy,
  RecoveryStatus,
  RenameResult,
  Route,
  SessionSummary,
  Snapshot,
  SnapshotFileMetadata,
  SourceId,
  SourceStatus,
  SyncResult,
  Task,
  TierRule,
  ToolEvent,
  TrashItem,
  Verb,
  Workspace,
  WorkspaceFile,
  WorkspaceFileContents,
  WorkspaceFileListOptions,
  WorkspaceFileMetadata,
  WorkspaceFilePage,
  WorkspaceImportResult,
  WorkspaceExportResult,
  WorkspaceLinkSettings,
  Repository,
  CloneJob,
} from "../shared/types";
import { SOURCE_IDS, VERBS, isChatSessionTrashItem } from "../shared/types";
import type { ChatSessionTrashItem } from "../shared/types";
import { ApiError } from "./api-error";
import {
  buildBacklinkIndex,
  readAliases,
  rewriteLinks,
  type LinkSettings,
} from "../shared/links";
import {
  invalidNoteTypeMessage,
  isNoteType,
  type NoteType,
} from "../shared/note-types";
import { normalizePinnedKeys } from "../shared/pins";
import { applyTemplateType } from "../shared/template";

export const DEMO_STORAGE_KEY = "agent-os-demo-v1";
export type DemoStorage = Pick<Storage, "getItem" | "setItem">;
const DEMO_FILE_READ_MAX = 64 * 1024 * 1024;
const DEMO_NOTE_READ_MAX = 8 * 1024 * 1024;
const DEMO_SNAPSHOT_READ_MAX = 64 * 1024 * 1024;
const DEMO_SEARCH_FILES_MAX = 2000;
const DEMO_SEARCH_FILE_BYTES_MAX = 1024 * 1024;
const DEMO_SEARCH_TOTAL_BYTES_MAX = 16 * 1024 * 1024;
type DemoFile = WorkspaceFile & {
  content: string;
  encoding: "utf8" | "base64";
};
type DemoSnapshot = Snapshot & { files: DemoFile[]; folders?: string[] };
type Review = {
  sessions: SessionSummary[];
  proposals: Proposal[];
  grants: Grant[];
  audit: AuditEntry[];
  sources: Record<
    SourceId,
    { lastSyncAt: string | null; lastError: string | null }
  >;
};
type State = {
  version: 7;
  notes: Note[];
  folders: string[];
  files: DemoFile[];
  trash: TrashItem[];
  tasks: Task[];
  review: Review;
  history: DemoSnapshot[];
  /**
   * Calendar surface rows (calendar plan Task 1). Additive on the same v7
   * schema: older stored states simply lack the keys and still validate.
   */
  calendars: Calendar[];
  events: Event[];
};
/**
 * Demo errors match the real error contract exactly: an `ApiError` whose
 * `data` is shaped like an HTTP error body (`{ error, code?, ...details }`),
 * so every surface's `instanceof ApiError`, `status` and `code` checks behave
 * identically in demo and HTTP mode. A string third argument is a stable
 * error code; an object is spread as details (mirroring the server's error
 * handler).
 */
function failure(status: number, message: string, data?: unknown): never {
  const body =
    typeof data === "string"
      ? { error: message, code: data }
      : data !== null && typeof data === "object"
        ? { error: message, ...(data as Record<string, unknown>) }
        : { error: message };
  throw new ApiError(status, message, body);
}
const revision = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86400000).toISOString();
const today = () => new Date().toISOString().slice(0, 10);
const hoursAgo = (hours: number) =>
  new Date(Date.now() - hours * 3600000).toISOString();

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

/**
 * Exact UTF-8 byte length with no encoded copy. `content.length` is a UTF-16
 * code-unit count and understates multi-byte bodies; every demo read/write
 * ceiling compares this value so admission never follows conversion.
 */
function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        // A lone surrogate is encoded as U+FFFD by TextEncoder.
        bytes += 3;
      }
    } else bytes += 3;
  }
  return bytes;
}

/** Decoded byte length of base64 text, computed without decoding it. */
function base64Length(value: string): number {
  const compact = value.replace(/\s+/g, "");
  if (!compact) return 0;
  const padding = compact.endsWith("==") ? 2 : compact.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
}

/**
 * Exact stored byte size derived from the stored text, never from the
 * persisted `size` field (which is untrusted metadata for legacy fixtures).
 */
function storedBytes(file: { content: string; encoding: "utf8" | "base64" }): number {
  return file.encoding === "base64"
    ? base64Length(file.content)
    : utf8Length(file.content);
}

function isTextBytes(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

const DEMO_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

/** Browser-only fixtures: they never claim to read a host filesystem. */
function demoFiles(): DemoFile[] {
  const png = decodeBase64(DEMO_PNG);
  const text =
    "Browser demo attachment fixture. No host filesystem is connected.\n";
  return [
    {
      path: "Assets/browser-demo.png",
      kind: "binary",
      revision: "demo-file:Assets/browser-demo.png",
      size: png.length,
      mediaType: "image/png",
      content: DEMO_PNG,
      encoding: "base64",
    },
    {
      path: "Attachments/readme.txt",
      kind: "text",
      revision: "demo-file:Attachments/readme.txt",
      size: new TextEncoder().encode(text).length,
      mediaType: "text/plain",
      content: text,
      encoding: "utf8",
    },
  ];
}

function snapshotFiles(state: Pick<State, "notes" | "files">): DemoFile[] {
  return [
    ...state.notes.map((note) => {
      return {
        path: note.path,
        kind: "text" as const,
        revision: note.revision,
        size: utf8Length(note.content),
        mediaType: "text/markdown",
        content: note.content,
        encoding: "utf8" as const,
      };
    }),
    ...state.files.map((file) => ({ ...file })),
  ];
}

function digest(input: Partial<Digest> & { summary: string }): Digest {
  return {
    decisions: [],
    actions: [],
    toolCalls: 0,
    tools: [],
    files: [],
    noteRefs: [],
    outcome: "completed",
    ...input,
  };
}

function fixture(): State {
  const dailyPath = `Daily/${today()}.md`;
  const dailyRevision = revision();
  const appliedBlock = `\n## Earlier session — Sketch the weekly review\n\n- Source: hermes-local · session:hermes-local:demo-3 · completed\n\n**What happened**\n\nOutlined a weekly review that reads the last seven daily notes.\n\n**Next actions**\n\n- [ ] Try it on a Sunday evening\n\nAgent OS ref: session:hermes-local:demo-3\n`;
  const state: State = {
    version: 7,
    folders: ["Notes", "Daily"],
    files: demoFiles(),
    trash: [],
    notes: [
      {
        path: "Notes/Welcome.md",
        content:
          "# Welcome to the browser demo\n\nThese are sample notes, not your real X. Edits stay in this browser only. No agent or filesystem is connected.",
        revision: revision(),
      },
      {
        path: dailyPath,
        content: `# ${today()}\n\nA sample daily note. Agent proposals target this file.\n${appliedBlock}`,
        revision: dailyRevision,
      },
    ],
    tasks: [
      {
        id: "demo-first-task",
        title: "Explore the sample workspace",
        brief:
          "Open the sample note, edit it, then try the simulated Work flow. No agent will run.",
        status: "ready",
        outcome: "",
        revision: 1,
        dueAt: null,
        dueAllDay: false,
      },
      {
        id: "demo-draft-task",
        title: "Sketch the project workspace",
        brief: "Sketch a detail pane with linked tasks and notes.",
        status: "doing",
        outcome: "",
        revision: 1,
        dueAt: null,
        dueAllDay: false,
      },
      {
        id: "demo-done-task",
        title: "Pick a first project",
        brief: "Choose one sample project to explore.",
        status: "done",
        outcome: "Chose the sample project",
        revision: 2,
        dueAt: null,
        dueAllDay: false,
      },
    ],
    // The calendar view starts empty (spec: no demo seed); every row is
    // created through the same gates the server enforces.
    calendars: [],
    events: [],
    review: {
      sources: {
        "hermes-cloud": { lastSyncAt: hoursAgo(2), lastError: null },
        "hermes-local": { lastSyncAt: daysAgo(2), lastError: null },
        codex: { lastSyncAt: hoursAgo(5), lastError: null },
      },
      sessions: [
        {
          id: "codex:demo-1",
          source: "codex",
          externalId: "demo-1",
          title: "Make Projects a working workspace",
          model: "gpt-5",
          cwd: "/home/ftr3d/agent-os",
          gitBranch: "feat/projects-tab",
          startedAt: hoursAgo(6),
          endedAt: hoursAgo(5),
          archived: false,
          tokens: 18420,
          messageCount: 26,
          turnCount: 3,
          userTurns: 3,
          assistantTurns: 5,
          toolCalls: 9,
          lastActivityAt: hoursAgo(5),
          proposalId: "demo-proposal-1",
        },
        {
          id: "hermes-cloud:demo-2",
          source: "hermes-cloud",
          externalId: "demo-2",
          title: "Check the hosted session API",
          model: "hermes-4",
          cwd: "/home/ftr3d",
          gitBranch: null,
          startedAt: hoursAgo(3),
          endedAt: hoursAgo(2),
          archived: false,
          tokens: 2100,
          messageCount: 4,
          turnCount: 1,
          userTurns: 1,
          assistantTurns: 1,
          toolCalls: 0,
          lastActivityAt: hoursAgo(2),
          proposalId: "demo-proposal-2",
        },
        {
          id: "hermes-local:demo-3",
          source: "hermes-local",
          externalId: "demo-3",
          title: "Sketch the weekly review",
          model: "hermes-4",
          cwd: "/home/ftr3d",
          gitBranch: null,
          startedAt: daysAgo(2),
          endedAt: daysAgo(2),
          archived: false,
          tokens: 5600,
          messageCount: 18,
          turnCount: 2,
          userTurns: 2,
          assistantTurns: 4,
          toolCalls: 3,
          lastActivityAt: daysAgo(2),
          proposalId: "demo-proposal-3",
        },
        {
          id: "codex:demo-4",
          source: "codex",
          externalId: "demo-4",
          title: "Try a second review surface",
          model: "gpt-5",
          cwd: "/home/ftr3d",
          gitBranch: "spike",
          startedAt: daysAgo(4),
          endedAt: daysAgo(4),
          archived: false,
          tokens: 900,
          messageCount: 6,
          turnCount: 1,
          userTurns: 1,
          assistantTurns: 2,
          toolCalls: 1,
          lastActivityAt: daysAgo(4),
          proposalId: "demo-proposal-4",
        },
      ],
      proposals: [
        {
          id: "demo-proposal-1",
          key: "codex:demo-1:item-9",
          source: "codex",
          sessionId: "codex:demo-1",
          externalSessionId: "demo-1",
          principal: "agent:codex:default",
          title: "Make Projects a working workspace",
          targetPath: dailyPath,
          baseRevision: dailyRevision,
          content: `\n## 2026-12-07 — Make Projects a working workspace\n\n- Source: codex · session:codex:demo-1 · completed\n- Model: gpt-5\n- Branch: feat/projects-tab\n\n**What happened**\n\nAdded a detail pane that links tasks and notes, and gated completion on an outcome.\n\n**Decisions**\n\n- Keep project links as references, never foreign keys.\n\n**Next actions**\n\n- [ ] Review the archived-project filter\n\n**Notes**\n\n- [[Welcome]] — mentioned\n\n**Activity** 9 tool calls (apply_patch ×5, shell ×4) · 3 files touched\n\nAgent OS ref: session:codex:demo-1\n`,
          digest: digest({
            summary:
              "Added a detail pane that links tasks and notes, and gated completion on an outcome.",
            decisions: ["Keep project links as references, never foreign keys."],
            actions: ["Review the archived-project filter"],
            toolCalls: 9,
            tools: [
              { name: "apply_patch", count: 5 },
              { name: "shell", count: 4 },
            ],
            files: ["Notes/Welcome.md"],
            noteRefs: [
              {
                path: "Notes/Welcome.md",
                link: "[[Welcome]]",
                reason: "mentioned",
              },
            ],
          }),
          createdAt: hoursAgo(5),
          status: "pending",
          decidedAt: null,
          appliedRevision: null,
          denial: null,
        },
        {
          id: "demo-proposal-2",
          key: "hermes-cloud:demo-2:item-2",
          source: "hermes-cloud",
          sessionId: "hermes-cloud:demo-2",
          externalSessionId: "demo-2",
          principal: "agent:hermes-cloud:default",
          title: "Check the hosted session API",
          targetPath: dailyPath,
          baseRevision: dailyRevision,
          content: `\n## 2026-12-07 — Check the hosted session API\n\n- Source: hermes-cloud · session:hermes-cloud:demo-2 · ended: usage limited\n\n**What happened**\n\nAsked the hosted agent to verify the session list endpoint.\n\nAgent OS ref: session:hermes-cloud:demo-2\n`,
          digest: digest({
            summary: "Asked the hosted agent to verify the session list endpoint.",
            outcome: "usage_limited",
          }),
          createdAt: hoursAgo(2),
          status: "pending",
          decidedAt: null,
          appliedRevision: null,
          denial: null,
        },
        {
          id: "demo-proposal-3",
          key: "hermes-local:demo-3:item-4",
          source: "hermes-local",
          sessionId: "hermes-local:demo-3",
          externalSessionId: "demo-3",
          principal: "agent:hermes-local:default",
          title: "Sketch the weekly review",
          targetPath: dailyPath,
          baseRevision: dailyRevision,
          content: appliedBlock,
          digest: digest({
            summary:
              "Outlined a weekly review that reads the last seven daily notes.",
            actions: ["Try it on a Sunday evening"],
            toolCalls: 3,
          }),
          createdAt: daysAgo(2),
          status: "applied",
          decidedAt: daysAgo(2),
          appliedRevision: dailyRevision,
          denial: null,
        },
        {
          id: "demo-proposal-4",
          key: "codex:demo-4:item-2",
          source: "codex",
          sessionId: "codex:demo-4",
          externalSessionId: "demo-4",
          principal: "agent:codex:default",
          title: "Try a second review surface",
          targetPath: "Notes/Second review.md",
          baseRevision: null,
          content: "## Second review\n",
          digest: digest({ summary: "Explored a second review surface." }),
          createdAt: daysAgo(4),
          status: "rejected",
          decidedAt: daysAgo(3),
          appliedRevision: null,
          denial: null,
        },
      ],
      grants: [
        {
          id: "demo-grant-1",
          principal: "agent:codex:default",
          scope: {
            workspaceId: "x-canonical",
            globs: ["Daily/**"],
            notePaths: [],
            sessionId: null,
            taskId: null,
          },
          verbs: ["append", "write"],
          createdAt: daysAgo(7),
          revokedAt: null,
          note: "Let Codex append reviewed summaries to daily notes.",
        },
      ],
      audit: [
        {
          id: "demo-audit-1",
          at: daysAgo(2),
          principal: "agent:hermes-local:default",
          action: "append",
          target: dailyPath,
          sessionId: "hermes-local:demo-3",
          grantId: "demo-grant-revoked",
          outcome: "allowed",
          revisionBefore: dailyRevision,
          revisionAfter: dailyRevision,
          detail: "Applied append via a grant that was later revoked.",
        },
      ],
    },
    history: [],
  };
  state.history = [
    {
      id: revision(),
      workspaceId: "x-canonical",
      parentId: null,
      createdAt: daysAgo(1),
      cause: "fixture",
      label: "Browser demo fixture",
      files: snapshotFiles(state),
      folders: [...state.folders],
    },
  ];
  return state;
}
/* ------------------------------------------------------------------ *
 * Demo link settings
 *
 * The browser demo has no `.obsidian` settings: shortest wikilinks
 * everywhere. One source of truth for the backlink view and rename
 * rewriting, so both derive from the same rules.
 * ------------------------------------------------------------------ */

const DEMO_LINKS: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

export function createDemoApi(storage: DemoStorage) {
  function write(state: State) {
    try {
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      failure(
        507,
        "Browser storage is full or unavailable. Enable storage or free space; your edit was not saved.",
      );
    }
  }
  const DEMO_POLICY_KEY = "agent-os-demo-recovery-policy-v1";
  /** Tier policy is in-memory UI state for the double, like the pins below. */
  let demoTier: ApprovalTier = "propose";
  const demoTierRules: TierRule[] = [];
  const demoTierPolicy = (): AgentPolicy => ({
    workspaceId: "x-canonical",
    defaultTier: demoTier,
    rules: demoTierRules,
  });
  /** Pinned keys are UI state: an in-memory sidecar for the demo double. */
  const pins = new Map<string, string[]>();
  type DemoPolicy = {
    includes: string[];
    updatedAt: string | null;
    reviewed: boolean;
    reviewedAt: string | null;
    signature: string | null;
  };
  const policySignature = (includes: string[]): string =>
    JSON.stringify({ includes, defaults: "demo-v1" });
  function readPolicy(): DemoPolicy {
    let raw: string | null;
    try {
      raw = storage.getItem(DEMO_POLICY_KEY);
    } catch {
      return failure(
        503,
        "Browser storage is unavailable. Enable site storage to use this demo.",
      );
    }
    if (raw === null)
      return {
        includes: [],
        updatedAt: null,
        reviewed: false,
        reviewedAt: null,
        signature: null,
      };
    try {
      const value = JSON.parse(raw) as Partial<DemoPolicy>;
      if (
        !Array.isArray(value.includes) ||
        value.includes.some((item) => typeof item !== "string") ||
        (value.updatedAt !== null && typeof value.updatedAt !== "string") ||
        typeof value.reviewed !== "boolean" ||
        (value.reviewedAt !== undefined &&
          value.reviewedAt !== null &&
          typeof value.reviewedAt !== "string") ||
        (value.signature !== undefined &&
          value.signature !== null &&
          typeof value.signature !== "string")
      )
        failure(503, "The demo recovery policy is invalid.");
      let includes: string[];
      try {
        includes = validateDemoIncludes(value.includes);
      } catch {
        return failure(503, "The demo recovery policy is invalid.");
      }
      const signature = policySignature(includes);
      return {
        includes,
        updatedAt: value.updatedAt,
        reviewed:
          value.reviewed === true && value.signature === signature,
        reviewedAt:
          value.reviewed === true && value.signature === signature
            ? (value.reviewedAt ?? null)
            : null,
        signature,
      };
    } catch {
      return failure(503, "The demo recovery policy is invalid.");
    }
  }
  function writePolicy(policy: DemoPolicy) {
    try {
      storage.setItem(DEMO_POLICY_KEY, JSON.stringify(policy));
    } catch {
      failure(
        507,
        "Browser storage is full or unavailable; the recovery policy was not saved.",
      );
    }
  }
  function policyDto(): RecoveryPolicy {
    const policy = readPolicy();
    return {
      workspaceId: "x-canonical",
      includes: policy.includes,
      updatedAt: policy.updatedAt,
      reviewed: policy.reviewed,
      reviewedAt: policy.reviewedAt,
      signature: policySignature(policy.includes),
      reviewRequired: !policy.reviewed,
      defaultExclusions: [
        "Dependency and build caches at any depth",
        "Environment files (`.env`, `.env.*`) except `.env.example`",
        "Private-key filenames and cloud credential files",
      ],
      immutableExclusions: [
        "Git metadata (`.git` directories and pointer files)",
        "Agent OS application state and history directories",
        "Temporary clone staging directories",
        "Symlinks and their external targets are never followed",
      ],
      limitations: [
        "The browser demo has no host filesystem and cannot make a host recovery claim.",
        "Demo snapshots live in this browser only; clearing site storage removes them.",
      ],
    };
  }
  function validateDemoIncludes(input: unknown): string[] {
    if (!Array.isArray(input) || input.length > 64)
      failure(400, "includes must be a list of at most 64 globs");
    const unique = new Set<string>();
    for (const raw of input) {
      if (typeof raw !== "string")
        failure(400, "Each include must be text");
      const glob = raw.trim();
      if (!glob || glob.length > 256)
        failure(400, "Each include must be 1-256 characters");
      const segments = glob.split("/");
      if (
        glob.startsWith("/") ||
        glob.includes("\\") ||
        glob.includes(":") ||
        /[\x00-\x1f\x7f]/.test(glob) ||
        segments.some(
          (part) =>
            !part ||
            part === "." ||
            part === ".." ||
            [".git", ".agent-os", ".agent-os-history"].includes(
              part.toLowerCase(),
            ),
        ) ||
        !segments.some((part) => !part.includes("*"))
      )
        failure(400, "Includes must be ordinary workspace-relative globs");
      unique.add(glob);
    }
    return [...unique];
  }
  const restorePreviews = new Map<
    string,
    {
      workspaceId: string;
      snapshotId: string;
      path: string | null;
      changes: {
        path: string;
        action: "add" | "change" | "remove";
        entryKind: "file" | "folder";
        before: string | null;
        folderBefore?: boolean;
      }[];
      expected: Map<string, string | null>;
      expectedFolders: Set<string>;
      folderStateKnown: boolean;
      scopeFiles: Set<string> | null;
      scopeFolders: Set<string> | null;
      policy: string;
      expiresAt: number;
    }
  >();
  const purgePreviews = new Map<
    string,
    {
      workspaceId: string;
      snapshots: Snapshot[];
      snapshotIds: string[];
      bytes: number;
      expiresAt: number;
    }
  >();
  /**
   * Short-lived, single-use review tokens. Kept in memory so a reload fails
   * closed instead of reopening an old approval; the demo never persists them.
   */
  const reviewTokens = new Map<
    string,
    {
      proposalId: string;
      workspaceId: string;
      principal: string;
      targetPath: string;
      status: ProposalStatus;
      content: string;
      expectedExists: boolean;
      expectedRevision: string | null;
      expiresAt: number;
    }
  >();

  /* ------------------------------------------------------------------ *
   * Agents + chat twin (chat-with-agents plan, Task 7). In-memory only:
   * demo chat state is never persisted, so a reload reseeds the demo agent
   * and its one session. No model or agent is ever contacted; every turn
   * replays one canned Perplexity-style answer with two fake source chips
   * pointing at demo workspace files.
   * ------------------------------------------------------------------ */
  const KEY_ENV: Record<AgentDriver, string> = {
    "openai-compatible": ["OPENAI", "API", "KEY"].join("_"),
    "hermes-cloud": ["HERMES", "TOKEN"].join("_"),
    "hermes-local": ["HERMES", "TOKEN"].join("_"),
  };
  const DEMO_AGENT_DRIVERS: AgentDriver[] = [
    "openai-compatible",
    "hermes-cloud",
    "hermes-local",
  ];
  const DEMO_AGENT_TOOLS: AgentToolId[] = ["note_search", "note_read", "date"];
  /** `required()` parity with the server store helper (400 `${name} is required`). */
  function requiredText(value: unknown, name: string): string {
    if (typeof value !== "string" || !value.trim())
      failure(400, `${name} is required`);
    return value;
  }
  /** Mirrors server/agents.ts validate(); every failure is a 400. */
  function validateDemoAgent(
    input: Omit<AgentConfig, "id" | "createdAt" | "updatedAt">,
  ): Omit<AgentConfig, "id" | "createdAt" | "updatedAt"> {
    if (!DEMO_AGENT_DRIVERS.includes(input.driver))
      failure(
        400,
        "driver must be openai-compatible, hermes-cloud, or hermes-local",
      );
    if (
      !Array.isArray(input.tools) ||
      input.tools.some((tool) => !DEMO_AGENT_TOOLS.includes(tool))
    )
      failure(400, "tools must be note_search, note_read, or date");
    return {
      name: requiredText(input.name, "name"),
      driver: input.driver,
      model: typeof input.model === "string" ? input.model : "",
      // baseUrl is only meaningful for openai-compatible; hermes carry "".
      baseUrl:
        input.driver === "openai-compatible"
          ? requiredText(input.baseUrl, "baseUrl")
          : "",
      systemPrompt:
        typeof input.systemPrompt === "string" ? input.systemPrompt : "",
      playbook: typeof input.playbook === "string" ? input.playbook : "",
      tools: [...new Set(input.tools)],
    };
  }
  const chatStore: {
    agents: AgentConfig[];
    sessions: ChatSession[];
    messages: Map<string, ChatMessage[]>;
  } = {
    agents: [
      {
        id: "demo-chat-agent",
        name: "Demo · openai-compatible",
        driver: "openai-compatible",
        model: "demo-canned",
        baseUrl: "https://demo.invalid/v1",
        systemPrompt:
          "Demo agent. This browser demo never calls a model; replies are canned.",
        playbook: "",
        tools: [...DEMO_AGENT_TOOLS],
        createdAt: daysAgo(7),
        updatedAt: daysAgo(7),
      },
    ],
    sessions: [
      {
        id: "demo-chat-session",
        agentId: "demo-chat-agent",
        agentName: "Demo · openai-compatible",
        driver: "openai-compatible",
        title: "Demo chat",
        providerThreadId: null,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(1),
      },
    ],
    messages: new Map(),
  };
  /** Server list order: most recently active first. */
  const chatSessionsByActivity = (): ChatSession[] =>
    chatStore.sessions
      .map((session, index) => ({ session, index }))
      .sort(
        (a, b) =>
          b.session.updatedAt.localeCompare(a.session.updatedAt) ||
          b.session.createdAt.localeCompare(a.session.createdAt) ||
          a.index - b.index,
      )
      .map((entry) => entry.session);
  /**
   * Trash parity with `Sessions.remove` (HTTP): a deleted chat session and
   * its transcript become a `kind: "chat-session"` trash record — the same
   * observable semantics as a server deletion (trash delta > 0, restorable
   * through the shared trash path).
   */
  const trashChatSession = (session: ChatSession): void => {
    const s = read();
    const content = JSON.stringify(
      { session, messages: chatStore.messages.get(session.id) ?? [] },
      null,
      2,
    );
    const item: ChatSessionTrashItem = {
      kind: "chat-session",
      path: `chat-sessions/${session.id}`,
      content,
      revision: revision(),
      id: revision(),
      deletedAt: stamp(),
    };
    s.trash.push(item);
    write(s);
  };
  /**
   * Restore parity with `Sessions.restoreFromTrash` (HTTP): chat-session
   * records write back into the sessions/messages stores, never as notes.
   */
  const restoreChatSession = (item: ChatSessionTrashItem): ChatSession => {
    let payload: unknown;
    try {
      payload = JSON.parse(item.content);
    } catch {
      failure(500, "Trash record is not a valid chat session");
    }
    const { session, messages } = (payload ?? {}) as {
      session?: ChatSession;
      messages?: ChatMessage[];
    };
    if (!session || typeof session.id !== "string" || !Array.isArray(messages))
      failure(500, "Trash record is not a valid chat session");
    if (chatStore.sessions.some((entry) => entry.id === session.id))
      failure(409, "A chat session with this id already exists");
    chatStore.sessions.push(session);
    chatStore.messages.set(session.id, messages);
    const s = read();
    s.trash = s.trash.filter((t) => t.id !== item.id);
    write(s);
    return session;
  };
  /**
   * Canned Perplexity-style answer: direct answer with inline markers and a
   * sources list. Chips come from the tool event below (never invented from
   * reply text), pointing at real demo workspace files with vault paths.
   */
  const cannedDemoTurn = (
    message: string,
  ): { content: string; toolEvent: ToolEvent } => {
    const welcomePath = "Notes/Welcome.md";
    const dailyPath = `Daily/${today()}.md`;
    return {
      content:
        "**Demo answer** — no model ran; this is a canned reply from the browser demo.\n\n" +
        `You asked: “${message.slice(0, 160)}”. In this sample workspace the welcome note [1] orients you, and today's daily note [2] is where reviewed agent proposals land.\n\n` +
        `[1] ${welcomePath}\n` +
        `[2] ${dailyPath}\n\n` +
        "Source chips come from the canned note_search event below; nothing was searched and no file was read.",
      toolEvent: {
        tool: "note_search",
        input: { query: message.slice(0, 200) },
        sources: [
          { path: welcomePath, label: welcomePath },
          { path: dailyPath, label: dailyPath },
        ],
        summary:
          "Canned demo search: two sample notes surfaced. No index or filesystem was read.",
      },
    };
  };

  function validState(value: unknown): value is State {
    if (!value || typeof value !== "object") return false;
    const s = value as State;
    const validPath = (p: unknown, note = false) => {
      try {
        pathCheck(p as string, note);
        return true;
      } catch {
        return false;
      }
    };
    const validGeneralPath = (p: unknown) => {
      try {
        generalPathStructure(p as string);
        return true;
      } catch {
        return false;
      }
    };
    const validDate = (v: unknown) =>
      typeof v === "string" && Number.isFinite(Date.parse(v));
    const note = (n: Note) =>
      n &&
      validPath(n.path, true) &&
      typeof n.content === "string" &&
      typeof n.revision === "string" &&
      !!n.revision;
    const file = (f: DemoFile) =>
      f &&
      validGeneralPath(f.path) &&
      (f.kind === "text" || f.kind === "binary") &&
      typeof f.revision === "string" &&
      !!f.revision &&
      Number.isSafeInteger(f.size) &&
      f.size >= 0 &&
      typeof f.mediaType === "string" &&
      !!f.mediaType &&
      typeof f.content === "string" &&
      (f.encoding === "utf8" || f.encoding === "base64");
    const snapshot = (s: DemoSnapshot) =>
      s &&
      typeof s.id === "string" &&
      !!s.id &&
      s.workspaceId === "x-canonical" &&
      (s.parentId === null || typeof s.parentId === "string") &&
      validDate(s.createdAt) &&
      typeof s.cause === "string" &&
      !!s.cause &&
      (s.label === null || typeof s.label === "string") &&
      Array.isArray(s.files) &&
      s.files.every(file) &&
      (s.folders === undefined ||
        (Array.isArray(s.folders) &&
          s.folders.every((path) => validPath(path))));
    const link = (v: unknown) =>
      typeof v === "string" && !!v.trim() && v.length <= 240;
    const links = (v: unknown) =>
      Array.isArray(v) &&
      v.length <= 200 &&
      v.every(link) &&
      new Set(v).size === v.length;
    const review: Review | undefined = s.review;
    /**
     * Calendar rows are additive on the same v7 schema: older stored states
     * simply lack the arrays, so absence validates as empty rather than
     * discarding a visitor's data.
     */
    const calendars = Array.isArray(s.calendars) ? s.calendars : [];
    const events = Array.isArray(s.events) ? s.events : [];
    const calendarRow = (c: Calendar) =>
      !!c &&
      typeof c.id === "string" &&
      !!c.id &&
      typeof c.name === "string" &&
      !!c.name.trim() &&
      typeof c.color === "string" &&
      ["local", "imported", "deadline"].includes(c.kind) &&
      typeof c.read_only === "boolean" &&
      !!c.settings &&
      ["end", "start"].includes(c.settings.deadlinePosition) &&
      [15, 30, 60].includes(c.settings.deadlineMinutes);
    const nullishText = (v: unknown) => v === null || typeof v === "string";
    const eventRow = (e: Event) =>
      !!e &&
      typeof e.id === "string" &&
      !!e.id &&
      typeof e.calendar_id === "string" &&
      !!e.calendar_id &&
      typeof e.uid === "string" &&
      !!e.uid &&
      typeof e.title === "string" &&
      !!e.title.trim() &&
      typeof e.description === "string" &&
      typeof e.location === "string" &&
      validDate(e.starts_at) &&
      validDate(e.ends_at) &&
      typeof e.all_day === "boolean" &&
      typeof e.timezone === "string" &&
      !!e.timezone &&
      nullishText(e.rrule) &&
      Array.isArray(e.exdates) &&
      e.exdates.every((v) => typeof v === "string") &&
      Array.isArray(e.rdates) &&
      e.rdates.every((v) => typeof v === "string") &&
      nullishText(e.recurrence_id) &&
      ["tentative", "confirmed", "cancelled"].includes(e.status) &&
      typeof e.type === "string" &&
      !!e.type &&
      typeof e.source === "string" &&
      nullishText(e.etag) &&
      Number.isSafeInteger(e.revision) &&
      e.revision > 0 &&
      nullishText(e.task_id) &&
      nullishText(e.note_path) &&
      validDate(e.created_at) &&
      validDate(e.updated_at);
    const calendarOk =
      calendars.every(calendarRow) &&
      new Set(calendars.map((c) => c.id)).size === calendars.length;
    const eventOk =
      events.every(eventRow) &&
      new Set(events.map((e) => e.id)).size === events.length &&
      events.every((e) => calendars.some((c) => c.id === e.calendar_id));
    const reviewOk =
      !!review &&
      Array.isArray(review.sessions) &&
      review.sessions.every(
        (x) =>
          x &&
          typeof x.id === "string" &&
          x.id.includes(":") &&
          SOURCE_IDS.includes(x.source) &&
          typeof x.title === "string" &&
          typeof x.turnCount === "number",
      ) &&
      Array.isArray(review.proposals) &&
      review.proposals.every(
        (p) =>
          p &&
          typeof p.id === "string" &&
          typeof p.key === "string" &&
          SOURCE_IDS.includes(p.source) &&
          typeof p.principal === "string" &&
          p.principal.startsWith("agent:") &&
          typeof p.targetPath === "string" &&
          typeof p.content === "string" &&
          ["pending", "applied", "rejected", "conflict"].includes(p.status) &&
          p.digest &&
          typeof p.digest.summary === "string",
      ) &&
      Array.isArray(review.grants) &&
      review.grants.every(
        (g) =>
          g &&
          typeof g.id === "string" &&
          typeof g.principal === "string" &&
          Array.isArray(g.verbs) &&
          g.verbs.every((v) => VERBS.includes(v)),
      ) &&
      Array.isArray(review.audit) &&
      review.sources &&
      SOURCE_IDS.every((id) => !!review.sources[id]);
    if (
      s.version !== 7 ||
      !Array.isArray(s.notes) ||
      !s.notes.every(note) ||
      !Array.isArray(s.history) ||
      !s.history.every(snapshot) ||
      !Array.isArray(s.folders) ||
      !s.folders.every((p) => validPath(p)) ||
      !Array.isArray(s.files) ||
      !s.files.every(file) ||
      !Array.isArray(s.trash) ||
      !s.trash.every(
        (t) =>
          // Trash records discriminate by kind: chat-session records carry a
          // serialized { session, messages } under a chat-sessions/ path and
          // never validate as notes.
          (isChatSessionTrashItem(t)
            ? /^chat-sessions\/[^/]+$/.test(t.path) &&
              typeof t.content === "string" &&
              typeof t.revision === "string" &&
              !!t.revision
            : note(t)) &&
          typeof t.id === "string" &&
          !!t.id &&
          typeof t.deletedAt === "string" &&
          Number.isFinite(Date.parse(t.deletedAt)),
      ) ||
      !Array.isArray(s.tasks) ||
      !s.tasks.every(
        (t) =>
          t &&
          typeof t.id === "string" &&
          !!t.id &&
          typeof t.title === "string" &&
          !!t.title.trim() &&
          typeof t.brief === "string" &&
          typeof t.outcome === "string" &&
          ["inbox", "ready", "doing", "done"].includes(t.status) &&
          Number.isSafeInteger(t.revision) &&
          t.revision > 0 &&
          (t.dueAt === undefined || t.dueAt === null || typeof t.dueAt === "string") &&
          (t.dueAllDay === undefined || typeof t.dueAllDay === "boolean") &&
          (t.status === "inbox" || !!t.brief.trim()) &&
          (t.status !== "done" || !!t.outcome.trim()),
      ) ||
      !calendarOk ||
      !eventOk ||
      !reviewOk
    )
      return false;
    const entryPaths = [...s.folders, ...s.notes.map((n) => n.path)];
    const allPaths = [...entryPaths, ...s.files.map((f) => f.path)];
    return (
      new Set(allPaths).size === allPaths.length &&
      new Set(s.tasks.map((t) => t.id)).size === s.tasks.length &&
      new Set(s.trash.map((t) => t.id)).size === s.trash.length &&
      entryPaths.every((p) => {
        const parent = p.split("/").slice(0, -1).join("/");
        return !parent || s.folders.includes(parent);
      })
    );
  }
  // Older previews stored fewer fields. Add them instead of discarding a
  // visitor's browser data: v3 → reviewed agent proposals. v1 and v2 only
  // carried the deleted Projects array, so those steps now just move the
  // version.
  function migrate(value: unknown): unknown {
    if (!value || typeof value !== "object") return value;
    const version = (value as { version?: unknown }).version;
    if (version === 1 || version === 2)
      value = { ...(value as object), version: 3 };
    if ((value as { version?: unknown }).version === 3) {
      const previous = value as {
        notes?: Note[];
        folders?: string[];
        review?: unknown;
      };
      const sample = fixture();
      const notes = [...(previous.notes ?? [])];
      for (const note of sample.notes)
        if (!notes.some((n) => n.path === note.path)) notes.push(note);
      const revisions = new Map(notes.map((n) => [n.path, n.revision]));
      value = {
        ...(value as object),
        version: 4,
        notes,
        folders: [...new Set([...(previous.folders ?? []), ...sample.folders])],
        review: previous.review ?? {
          ...sample.review,
          proposals: sample.review.proposals.map((p) => ({
            ...p,
            baseRevision: revisions.get(p.targetPath) ?? p.baseRevision,
          })),
        },
      };
    }
    if ((value as { version?: unknown }).version === 4) {
      const previous = value as {
        folders?: string[];
        files?: unknown;
      };
      value = {
        ...(value as object),
        version: 5,
        files: Array.isArray(previous.files) ? previous.files : demoFiles(),
      };
    }
    if ((value as { version?: unknown }).version === 5) {
      const previous = value as {
        notes?: Note[];
        files?: DemoFile[];
      };
      const state = {
        ...(value as object),
        version: 6,
        files: Array.isArray(previous.files) ? previous.files : demoFiles(),
        notes: Array.isArray(previous.notes) ? previous.notes : [],
      } as Pick<State, "notes" | "files" | "folders"> & { version: 6 };
      value = {
        ...state,
        history: [
          {
            id: revision(),
            workspaceId: "x-canonical",
            parentId: null,
            createdAt: stamp(),
            cause: "migration",
            label: "Preserved browser data",
            files: snapshotFiles(state),
            folders: [...state.folders],
          },
        ],
      };
    }
    if ((value as { version?: unknown }).version === 6)
      // v7 adds `backlinksIndex` as a derived view — computed on demand
      // from the demo notes on every request, never stored (mirroring the
      // server's on-request build). No stored data changes; only the
      // version moves.
      value = { ...(value as object), version: 7 };
    return value;
  }
  function read(): State {
    let raw: string | null;
    try {
      raw = storage.getItem(DEMO_STORAGE_KEY);
    } catch {
      return failure(
        503,
        "Browser storage is unavailable. Enable site storage to use this demo.",
      );
    }
    if (raw !== null) {
      let parsed: unknown;
      let state: unknown;
      try {
        parsed = JSON.parse(raw);
        state = migrate(parsed);
      } catch {
        failure(
          422,
          "Demo data is invalid. Export the stored value before removing agent-os-demo-v1 in browser developer tools to reset.",
        );
      }
      if (!validState(state))
        failure(
          422,
          "Demo data is invalid or uses an unsupported version. Export it before removing agent-os-demo-v1 in browser developer tools to reset.",
        );
      // Persist a validated migration once, before exposing its generated
      // snapshot IDs. Without this every read would mint new IDs and reloads
      // would lose the migration history identity.
      const storedVersion =
        parsed && typeof parsed === "object"
          ? (parsed as { version?: unknown }).version
          : undefined;
      if (storedVersion !== 7) write(state);
      return state;
    }
    const state = fixture();
    write(state);
    return state;
  }
  function record(state: State, cause: string, label: string | null = null) {
    const policy = readPolicy();
    if (!policy.reviewed)
      failure(409, "Recovery policy review is required before demo capture.", {
        code: "policy-review-required",
      });
    const snapshot: DemoSnapshot = {
      id: revision(),
      workspaceId: "x-canonical",
      parentId: state.history[0]?.id ?? null,
      createdAt: stamp(),
      cause,
      label,
      files: snapshotFiles(state).filter(
        (file) =>
          !demoDefaultExcluded(file.path) ||
          demoIncluded(file.path, policy.includes),
      ),
      folders: [...state.folders],
    };
    state.history = [snapshot, ...state.history];
    return snapshot;
  }

  function fileBytes(file: DemoFile): Uint8Array {
    return file.encoding === "base64"
      ? decodeBase64(file.content)
      : new TextEncoder().encode(file.content);
  }

  function findSnapshot(state: State, id: string): DemoSnapshot {
    return (
      state.history.find((snapshot) => snapshot.id === id) ??
      failure(404, "Snapshot not found")
    );
  }

  function stateFile(state: State, path: string): DemoFile | null {
    const note = state.notes.find((entry) => entry.path === path);
    if (note) {
      return {
        path,
        kind: "text",
        revision: note.revision,
        size: utf8Length(note.content),
        mediaType: "text/markdown",
        content: note.content,
        encoding: "utf8",
      };
    }
    return state.files.find((entry) => entry.path === path) ?? null;
  }

  function putFile(state: State, file: DemoFile) {
    const asNote =
      file.kind === "text" &&
      file.encoding === "utf8" &&
      file.path.endsWith(".md") &&
      legalPath(file.path, true);
    const noteIndex = state.notes.findIndex(
      (entry) => entry.path === file.path,
    );
    const fileIndex = state.files.findIndex(
      (entry) => entry.path === file.path,
    );
    if (asNote) {
      const note = {
        path: file.path,
        content: file.content,
        revision: file.revision,
      };
      if (noteIndex >= 0) state.notes[noteIndex] = note;
      else state.notes.push(note);
      if (fileIndex >= 0) state.files.splice(fileIndex, 1);
    } else {
      if (noteIndex >= 0) state.notes.splice(noteIndex, 1);
      if (fileIndex >= 0) state.files[fileIndex] = file;
      else state.files.push(file);
    }
    const parts = file.path.split("/");
    parts.pop();
    for (let i = 1; i <= parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      // General-file paths may include hidden parents that are not legal note
      // folders; never persist them in the note tree.
      if (
        legalPath(parent) &&
        !state.files.some((entry) => entry.path === parent) &&
        !state.folders.includes(parent)
      )
        state.folders.push(parent);
    }
  }

  function removeFile(state: State, path: string) {
    state.notes = state.notes.filter((note) => note.path !== path);
    state.files = state.files.filter((file) => file.path !== path);
  }

  function legalPath(path: unknown, note = false): path is string {
    return (
      typeof path === "string" &&
      !!path &&
      (!note || path.endsWith(".md")) &&
      path
        .split("/")
        .every(
          (p) =>
            !!p &&
            !p.startsWith(".") &&
            p !== "constructor" &&
            p !== "prototype" &&
            !/[\\\x00-\x1f\x7f]/.test(p),
        )
    );
  }
  function pathCheck(path: string, note = false) {
    if (!legalPath(path, note))
      failure(
        400,
        "Use a relative Markdown path without hidden or traversal segments",
      );
  }
  function generalPathStructure(path: string) {
    if (
      typeof path !== "string" ||
      !path ||
      path.length > 1024 ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path.includes(":") ||
      /[\x00-\x1f\x7f]/.test(path) ||
      path.split("/").some(
        (part) =>
          !part ||
          part.length > 255 ||
          part === "." ||
          part === ".." ||
          part === "__proto__" ||
          part === "constructor" ||
          part === "prototype",
      )
    )
      failure(400, "Use a relative file path without traversal segments");
    const parts = path.split("/");
    if (
      parts.some((p) =>
        [".git", ".agent-os", ".agent-os-history"].includes(p.toLowerCase()),
      )
    )
      failure(
        400,
        "Git metadata and app state are never available in the browser demo",
      );
  }
  function demoIncluded(path: string, includes: string[]): boolean {
    return includes.some(
      (glob) =>
        globMatch(path, glob) ||
        globMatch(path, glob.replace(/\/\*\*$/, "")) ||
        path.startsWith(glob.replace(/\/+$/, "") + "/"),
    );
  }
  function demoDefaultExcluded(path: string): boolean {
    const parts = path.split("/");
    const name = parts[parts.length - 1] ?? "";
    const caches = new Set([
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
    const secrets = new Set([
      ".env",
      ".git-credentials",
      ".npmrc",
      ".netrc",
      ".pgpass",
    ]);
    return (
      parts.some((p) => caches.has(p)) ||
      secrets.has(name) ||
      (name.startsWith(".env.") && name !== ".env.example") ||
      parts.some(
        (part, index) => part === ".aws" && parts[index + 1] === "credentials",
      ) ||
      /^(id_(rsa|dsa|ecdsa|ed25519)|.*\.(pem|key))$/i.test(name)
    );
  }

  /** True when the current policy excludes this path from recovery scope. */
  function demoExcludedByPolicy(path: string, includes: string[]): boolean {
    return demoDefaultExcluded(path) && !demoIncluded(path, includes);
  }
  function generalPathCheck(path: string) {
    generalPathStructure(path);
    const includes = readPolicy().includes;
    if (demoExcludedByPolicy(path, includes))
      failure(
        403,
        "That path is excluded from the demo file boundary; no filesystem was read.",
      );
  }
  function free(s: State, path: string) {
    if (
      s.notes.some((n) => n.path === path) ||
      s.folders.includes(path) ||
      s.files.some((f) => f.path === path)
    )
      failure(409, "Path already exists");
  }
  function parents(s: State, path: string) {
    const parts = path.split("/");
    parts.pop();
    for (let i = 1; i <= parts.length; i++) {
      const parent = parts.slice(0, i).join("/");
      if (s.notes.some((n) => n.path === parent))
        failure(409, "Parent is a note");
      if (s.files.some((f) => f.path === parent))
        failure(409, "Parent is a file");
      if (!s.folders.includes(parent)) s.folders.push(parent);
    }
  }
  function currentTask(s: State, task: Task) {
    const t =
      s.tasks.find((t) => t.id === task.id) ?? failure(404, "Task not found");
    if (t.revision !== task.revision)
      failure(409, "Task changed. Refresh before retrying.");
    return t;
  }
  function current(s: State, note: Note) {
    const found =
      s.notes.find((n) => n.path === note.path) ??
      failure(404, "Note not found");
    if (found.revision !== note.revision)
      failure(409, "Note changed. Reload before retrying.");
    return found;
  }
  function globMatch(path: string, glob: string) {
    const pattern = glob
      .split("/")
      .map((part) =>
        part === "**"
          ? ".*"
          : part
              .split("*")
              .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
              .join("[^/]*"),
      )
      .join("/");
    return new RegExp("^" + pattern + "$").test(path);
  }
  function validateInspection(
    principal: string,
    path: string,
    verb: Verb,
    sessionId?: string,
    taskId?: string,
  ) {
    if (!/^(user|agent:[a-z0-9-]+:[a-z0-9._-]+)$/.test(principal))
      failure(400, "principal must be `user` or `agent:<runtime>:<profile>`");
    if (!VERBS.includes(verb)) failure(400, "Unknown verb");
    if (
      typeof path !== "string" ||
      !path.trim() ||
      path.length > 1024 ||
      path.startsWith("/") ||
      path.includes("\\") ||
      path.includes(":") ||
      /[\x00-\x1f\x7f]/.test(path) ||
      path.split("/").some(
        (part) =>
          !part ||
          part.length > 255 ||
          part === "." ||
          part === ".." ||
          part === "__proto__" ||
          part === "constructor" ||
          part === "prototype",
      )
    )
      failure(400, "Use a relative path without traversal segments");
    const binding = (
      value: string | null | undefined,
      name: string,
    ) => {
      if (value === undefined || value === null) return null;
      if (typeof value !== "string") failure(400, `${name} must be text`);
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (trimmed.length > 200 || /[\x00-\x1f\x7f]/.test(trimmed))
        failure(400, `${name} is invalid`);
      return trimmed;
    };
    return {
      sessionId: binding(sessionId, "sessionId"),
      taskId: binding(taskId, "taskId"),
    };
  }

  /** Mirrors the server rule: default deny, most specific wins, conflicts deny. */
  function permission(
    s: State,
    principal: string,
    path: string,
    verb: Verb,
    sessionId?: string | null,
    taskId?: string | null,
  ): EffectivePermission {
    const workspaceId = "x-canonical";
    const session = sessionId ?? null;
    const task = taskId ?? null;
    if (principal === "user")
      return {
        workspaceId,
        principal,
        path,
        verb,
        sessionId: session,
        taskId: task,
        allowed: true,
        reason: "The user owns the workspace.",
        grantId: null,
      };
    const matching = s.review.grants.filter(
      (g) =>
        !g.revokedAt &&
        g.principal === principal &&
        g.scope.workspaceId === workspaceId &&
        (!g.scope.sessionId || g.scope.sessionId === session) &&
        (!g.scope.taskId || g.scope.taskId === task) &&
        (!g.scope.notePaths.length || g.scope.notePaths.includes(path)) &&
        (!g.scope.globs.length || g.scope.globs.some((g2) => globMatch(path, g2))),
    );
    if (!matching.length)
      return {
        workspaceId,
        principal,
        path,
        verb,
        sessionId: session,
        taskId: task,
        allowed: false,
        reason: `No grant covers ${path} for ${principal}.`,
        grantId: null,
      };
    const rank = (g: Grant) =>
      g.scope.taskId ? 4 : g.scope.sessionId ? 3 : g.scope.notePaths.length ? 2 : g.scope.globs.length ? 1 : 0;
    const top = Math.max(...matching.map(rank));
    const specific = matching.filter((g) => rank(g) === top);
    const allowed = specific.every((g) => g.verbs.includes(verb));
    return {
      workspaceId,
      principal,
      path,
      verb,
      sessionId: session,
      taskId: task,
      allowed,
      reason: allowed
        ? `Allowed by a demo grant on ${specific[0].scope.globs.join(", ") || specific[0].scope.notePaths.join(", ") || "the workspace"}.`
        : `Grant for ${specific[0].scope.globs.join(", ") || specific[0].scope.notePaths.join(", ") || "the workspace"} does not allow ${verb}.`,
      grantId: specific[0].id,
    };
  }
  function addAudit(s: State, entry: Omit<AuditEntry, "id" | "at">) {
    s.review.audit = [
      ...s.review.audit,
      { ...entry, id: revision(), at: stamp() },
    ].slice(-200);
  }
  /* ------------------------------------------------------------------ *
   * Calendar surface (calendar plan Task 1). Every rule below mirrors
   * server/calendar.ts field by field, so the double enforces the same
   * 400/404/409 contract as the real routes.
   * ------------------------------------------------------------------ */
  const DUE_DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
  const DUE_DATETIME_SHAPE =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
  const DEMO_CALENDAR_KINDS = ["local", "imported", "deadline"] as const;
  const DEMO_EVENT_STATUSES = [
    "tentative",
    "confirmed",
    "cancelled",
  ] as const;
  const DEMO_REMOTE_EVENT_FIELDS = [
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
  ] as const;
  const dueDateOk = (value: string): boolean => {
    if (!DUE_DATE_SHAPE.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    return (
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= new Date(Date.UTC(year, month, 0)).getUTCDate()
    );
  };
  const dueDatetimeOk = (value: string): boolean => {
    if (!DUE_DATETIME_SHAPE.test(value)) return false;
    const [datePart, timePart] = value.split("T");
    if (!dueDateOk(datePart)) return false;
    const clock = timePart.replace(/(Z|[+-]\d{2}:\d{2})$/, "");
    const [hours, minutes, seconds = "0"] = clock.split(":");
    const secs = Number((seconds ?? "0").split(".")[0] ?? "0");
    return Number(hours) <= 23 && Number(minutes) <= 59 && secs <= 59;
  };
  const dueMismatchMessage = (allDay: boolean) =>
    allDay
      ? "A date-only dueAt (YYYY-MM-DD) is required when dueAllDay is true"
      : "An ISO datetime with an offset is required when dueAllDay is false; use YYYY-MM-DD with dueAllDay true for a date-only due";
  /** Server `assertTask` parity: a task link must name an existing task. */
  const demoTaskRef = (s: State, value: unknown): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") failure(400, "task_id must be text");
    if (!(s.tasks ?? []).some((task) => task.id === value))
      failure(400, "task_id does not match an existing task");
    return value;
  };
  const demoInstant = (value: unknown, name: string): string => {
    if (
      typeof value !== "string" ||
      !value.trim() ||
      Number.isNaN(Date.parse(value))
    )
      failure(400, `${name} must be a parseable date or datetime`);
    return value;
  };
  const demoTimezone = (value: unknown): string => {
    const tz = typeof value === "string" && value.trim() ? value.trim() : "UTC";
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      failure(400, `timezone must be an IANA zone name, received ${tz}`);
    }
    return tz;
  };
  const demoSettings = (
    value: unknown,
    base: CalendarSettings,
  ): CalendarSettings => {
    if (value === undefined || value === null) return { ...base };
    if (typeof value !== "object" || Array.isArray(value))
      failure(400, "settings must be an object");
    const body = value as Record<string, unknown>;
    const position =
      body.deadlinePosition === undefined
        ? base.deadlinePosition
        : body.deadlinePosition;
    if (position !== "end" && position !== "start")
      failure(400, "deadlinePosition must be end or start");
    const minutes =
      body.deadlineMinutes === undefined
        ? base.deadlineMinutes
        : body.deadlineMinutes;
    if (minutes !== 15 && minutes !== 30 && minutes !== 60)
      failure(400, "deadlineMinutes must be 15, 30 or 60");
    return { deadlinePosition: position, deadlineMinutes: minutes };
  };
  const demoHexColor = (value: unknown, name: string): string => {
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.trim()))
      failure(400, `${name} must be a #rrggbb hex colour`);
    return value.trim();
  };
  const demoOptionalText = (value: unknown, name: string): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") failure(400, `${name} must be text`);
    return value.trim() ? value : null;
  };
  const demoTextArray = (value: unknown, name: string): string[] => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
      failure(400, `${name} must be a list of strings`);
    return value;
  };
  const demoRule = (value: unknown): string | null => {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") failure(400, "rrule must be text");
    return value;
  };
  const demoStatus = (value: unknown): EventStatus => {
    if (value === undefined || value === null) return "confirmed";
    if (
      typeof value !== "string" ||
      !DEMO_EVENT_STATUSES.includes(value as EventStatus)
    )
      failure(400, `status must be one of ${DEMO_EVENT_STATUSES.join(", ")}`);
    return value as EventStatus;
  };
  const demoType = (value: unknown): string => {
    if (value === undefined || value === null) return "meeting";
    if (typeof value !== "string" || !value.trim())
      failure(400, "type must be text");
    return value.trim();
  };
  const demoSource = (value: unknown): string => {
    if (value === undefined || value === null) return "local";
    if (typeof value !== "string" || !value.trim())
      failure(400, "source must be text");
    return value;
  };
  const demoSameRemote = (provided: unknown, current: unknown): boolean =>
    provided === current ||
    (Array.isArray(provided) &&
      Array.isArray(current) &&
      provided.length === current.length &&
      provided.every((v, i) => v === current[i]));
  const DEFAULT_SETTINGS: CalendarSettings = {
    deadlinePosition: "end",
    deadlineMinutes: 30,
  };
  return {
    async tasks(): Promise<Task[]> {
      return read().tasks;
    },
    async createTask(title: string, brief: string): Promise<Task> {
      if (!title.trim()) failure(400, "title is required");
      const s = read(),
        task: Task = {
          id: revision(),
          title,
          brief,
          status: "inbox",
          outcome: "",
          revision: 1,
          dueAt: null,
          dueAllDay: false,
        };
      s.tasks.push(task);
      write(s);
      return task;
    },
    async updateTask(task: Task, changes: Partial<Task>): Promise<Task> {
      const s = read(),
        t = currentTask(s, task),
        status = changes.status ?? t.status;
      const allowed: Record<Task["status"], Task["status"][]> = {
        inbox: ["inbox", "ready"],
        ready: ["ready", "inbox", "doing"],
        doing: ["doing", "ready", "done"],
        done: ["done", "ready"],
      };
      if (!allowed[t.status].includes(status))
        failure(400, "Invalid task transition");
      const next = {
        ...t,
        title: changes.title ?? t.title,
        brief: changes.brief ?? t.brief,
        outcome: changes.outcome ?? t.outcome,
        status,
        revision: t.revision + 1,
      };
      if (!next.title.trim()) failure(400, "title is required");
      if (status !== "inbox" && !next.brief.trim())
        failure(400, "A brief is required before Ready");
      if (status === "done" && !next.outcome.trim())
        failure(400, "An outcome is required before Done");
      s.tasks = s.tasks.map((x) => (x.id === t.id ? next : x));
      write(s);
      return next;
    },
    async simulate(task: Task): Promise<import("../shared/types").WorkResult> {
      const t = currentTask(read(), task);
      if (!["ready", "doing"].includes(t.status))
        failure(400, "Move the task to Ready first");
      return {
        taskId: t.id,
        title: t.title,
        brief: t.brief,
        simulated: true,
        output: `SIMULATION — no agent ran and no files were changed.\n\nTask: ${t.title}\nBrief: ${t.brief}\n\nInspect the sample notes and record your own manually verified outcome. This browser demo has no filesystem, model or Hermes connection.`,
      };
    },
    async setTaskDue(
      task: Task,
      dueAt: string | null,
      dueAllDay: boolean,
    ): Promise<Task> {
      const s = read(),
        t = s.tasks.find((x) => x.id === task.id) ?? failure(404, "Task not found");
      if (t.revision !== task.revision)
        failure(409, "Task changed. Refresh before retrying.");
      let next: Task;
      if (dueAt === null || dueAt === undefined || dueAt === "") {
        next = { ...t, dueAt: null, dueAllDay: false, revision: t.revision + 1 };
      } else {
        if (dueAllDay !== true && dueAllDay !== false)
          failure(400, "dueAllDay must be a boolean");
        if (typeof dueAt !== "string")
          failure(
            400,
            "dueAt must be YYYY-MM-DD or an ISO datetime with an offset",
          );
        const allDay = dueAllDay as boolean;
        if (allDay ? !dueDateOk(dueAt) : !dueDatetimeOk(dueAt))
          failure(400, dueMismatchMessage(allDay));
        next = { ...t, dueAt, dueAllDay: allDay, revision: t.revision + 1 };
      }
      s.tasks = s.tasks.map((x) => (x.id === t.id ? next : x));
      write(s);
      return next;
    },
    async listCalendars(): Promise<Calendar[]> {
      return (read().calendars ?? []).map((calendar) => ({
        ...calendar,
        settings: { ...calendar.settings },
      }));
    },
    async createCalendar(input: CalendarCreateRequest): Promise<Calendar> {
      const name = requiredText(input?.name, "name");
      const kindInput = input?.kind ?? "local";
      if (
        typeof kindInput !== "string" ||
        !DEMO_CALENDAR_KINDS.includes(kindInput as "local")
      )
        failure(400, "kind must be local, imported or deadline");
      const kind = kindInput as "local" | "imported" | "deadline";
      if (kind === "deadline")
        failure(
          400,
          "The Deadlines calendar is a system calendar and cannot be created",
        );
      const calendar: Calendar = {
        id: revision(),
        name,
        color:
          input?.color === undefined || input?.color === null
            ? "#6b7280"
            : demoHexColor(input.color, "color"),
        kind,
        read_only: kind === "imported" ? true : input?.read_only === true,
        settings: demoSettings(input?.settings, DEFAULT_SETTINGS),
      };
      const s = read();
      s.calendars = [...(s.calendars ?? []), calendar];
      write(s);
      return { ...calendar, settings: { ...calendar.settings } };
    },
    async updateCalendar(
      id: string,
      changes: CalendarUpdateRequest,
    ): Promise<Calendar> {
      const s = read();
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === id) ??
        failure(404, "Calendar not found");
      // kind and read_only follow the origin; name/color/settings patch.
      if (changes.name !== undefined)
        calendar.name = requiredText(changes.name, "name");
      if (changes.color !== undefined)
        calendar.color = demoHexColor(changes.color, "color");
      if (changes.settings !== undefined)
        calendar.settings = demoSettings(changes.settings, calendar.settings);
      write(s);
      return { ...calendar, settings: { ...calendar.settings } };
    },
    async deleteCalendar(id: string): Promise<{ id: string }> {
      const s = read();
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === id) ??
        failure(404, "Calendar not found");
      if (calendar.kind === "deadline")
        failure(409, "The Deadlines calendar cannot be removed", "deadline-readonly");
      // Cascade, exactly like the server: no orphaned event rows.
      s.events = (s.events ?? []).filter((event) => event.calendar_id !== id);
      s.calendars = (s.calendars ?? []).filter((entry) => entry.id !== id);
      write(s);
      return { id };
    },
    async listEvents(options: EventListOptions = {}): Promise<Event[]> {
      let events = [...(read().events ?? [])];
      if (typeof options.calendar === "string")
        events = events.filter((event) => event.calendar_id === options.calendar);
      if (typeof options.type === "string")
        events = events.filter((event) => event.type === options.type);
      if (typeof options.q === "string" && options.q.trim()) {
        const q = options.q.toLowerCase();
        events = events.filter(
          (event) =>
            event.title.toLowerCase().includes(q) ||
            event.description.toLowerCase().includes(q) ||
            event.location.toLowerCase().includes(q),
        );
      }
      const parseBound = (value: string | undefined, name: string): number | null => {
        if (value === undefined || value === null || value === "") return null;
        if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
          failure(400, `${name} must be a parseable date or datetime`);
        return Date.parse(value);
      };
      const from = parseBound(options.from, "from");
      const to = parseBound(options.to, "to");
      if (from !== null || to !== null)
        events = events.filter((event) => {
          const start = Date.parse(event.starts_at);
          const end = Date.parse(event.ends_at);
          if (Number.isNaN(start) || Number.isNaN(end)) return false;
          if (from !== null && end < from) return false;
          if (to !== null && start > to) return false;
          return true;
        });
      return events
        .sort(
          (a, b) =>
            Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
            a.title.localeCompare(b.title),
        )
        .map((event) => ({ ...event }));
    },
    async getEvent(id: string): Promise<Event> {
      const event = (read().events ?? []).find((entry) => entry.id === id);
      if (!event) failure(404, "Event not found");
      return { ...event };
    },
    async createEvent(input: EventCreateRequest): Promise<Event> {
      const s = read();
      const calendarId = requiredText(input?.calendar_id, "calendar_id");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === calendarId) ??
        failure(404, "Calendar not found");
      if (calendar.kind === "deadline")
        failure(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.read_only)
        failure(409, "This calendar is read-only", "calendar-readonly");
      const startsAt = demoInstant(input?.starts_at, "starts_at");
      const endsAt = demoInstant(input?.ends_at, "ends_at");
      if (Date.parse(endsAt) < Date.parse(startsAt))
        failure(400, "ends_at must not start before starts_at");
      const taskId = demoTaskRef(s, input?.task_id);
      const now = stamp();
      const event: Event = {
        id: revision(),
        calendar_id: calendar.id,
        uid: demoOptionalText(input?.uid, "uid") ?? revision(),
        title: requiredText(input?.title, "title"),
        description: typeof input?.description === "string" ? input.description : "",
        location: typeof input?.location === "string" ? input.location : "",
        starts_at: startsAt,
        ends_at: endsAt,
        all_day: input?.all_day === true,
        timezone: demoTimezone(input?.timezone),
        rrule: demoRule(input?.rrule),
        exdates: demoTextArray(input?.exdates, "exdates"),
        rdates: demoTextArray(input?.rdates, "rdates"),
        recurrence_id: demoOptionalText(input?.recurrence_id, "recurrence_id"),
        status: demoStatus(input?.status),
        type: demoType(input?.type),
        source: demoSource(input?.source),
        etag: demoOptionalText(input?.etag, "etag"),
        revision: 1,
        task_id: taskId,
        note_path: demoOptionalText(input?.note_path, "note_path"),
        created_at: now,
        updated_at: now,
      };
      s.events = [...(s.events ?? []), event];
      write(s);
      return { ...event };
    },
    async updateEvent(event: Event, changes: EventUpdateRequest): Promise<Event> {
      const s = read();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) failure(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        failure(404, "Calendar not found");
      if (calendar.kind === "imported") {
        // Remote fields stay read-only; a same-value resend is not a write.
        for (const field of DEMO_REMOTE_EVENT_FIELDS)
          if (
            field in changes &&
            !demoSameRemote(
              (changes as Record<string, unknown>)[field],
              current[field],
            )
          )
            failure(
              409,
              "Remote fields of an imported event are read-only",
              "imported-readonly",
            );
        if (current.revision !== event.revision)
          failure(409, "Event changed. Reload before retrying.");
        if (changes.task_id !== undefined)
          current.task_id = demoTaskRef(s, changes.task_id);
        if (changes.note_path !== undefined)
          current.note_path = demoOptionalText(changes.note_path, "note_path");
        current.revision = current.revision + 1;
        current.updated_at = stamp();
        write(s);
        return { ...current };
      }
      if (calendar.kind === "deadline")
        failure(
          409,
          "The Deadlines calendar accepts no manual events",
          "deadline-readonly",
        );
      if (calendar.read_only)
        failure(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        failure(409, "Event changed. Reload before retrying.");
      if (changes.title !== undefined)
        current.title = requiredText(changes.title, "title");
      if (changes.description !== undefined) {
        if (typeof changes.description !== "string")
          failure(400, "description must be text");
        current.description = changes.description;
      }
      if (changes.location !== undefined) {
        if (typeof changes.location !== "string")
          failure(400, "location must be text");
        current.location = changes.location;
      }
      if (changes.all_day !== undefined) {
        if (typeof changes.all_day !== "boolean")
          failure(400, "all_day must be a boolean");
        current.all_day = changes.all_day;
      }
      if (changes.timezone !== undefined)
        current.timezone = demoTimezone(changes.timezone);
      if (changes.rrule !== undefined) current.rrule = demoRule(changes.rrule);
      if (changes.exdates !== undefined)
        current.exdates = demoTextArray(changes.exdates, "exdates");
      if (changes.rdates !== undefined)
        current.rdates = demoTextArray(changes.rdates, "rdates");
      if (changes.recurrence_id !== undefined)
        current.recurrence_id = demoOptionalText(
          changes.recurrence_id,
          "recurrence_id",
        );
      if (changes.status !== undefined) current.status = demoStatus(changes.status);
      if (changes.type !== undefined) current.type = demoType(changes.type);
      if (changes.task_id !== undefined)
        current.task_id = demoTaskRef(s, changes.task_id);
      if (changes.note_path !== undefined)
        current.note_path = demoOptionalText(changes.note_path, "note_path");
      if (changes.starts_at !== undefined)
        current.starts_at = demoInstant(changes.starts_at, "starts_at");
      if (changes.ends_at !== undefined)
        current.ends_at = demoInstant(changes.ends_at, "ends_at");
      if (Date.parse(current.ends_at) < Date.parse(current.starts_at))
        failure(400, "ends_at must not start before starts_at");
      current.revision = current.revision + 1;
      current.updated_at = stamp();
      write(s);
      return { ...current };
    },
    async deleteEvent(event: Event): Promise<{ id: string }> {
      const s = read();
      const current = (s.events ?? []).find((entry) => entry.id === event.id);
      if (!current) failure(404, "Event not found");
      const calendar =
        (s.calendars ?? []).find((entry) => entry.id === current.calendar_id) ??
        failure(404, "Calendar not found");
      if (calendar.kind === "deadline")
        failure(
          409,
          "Deadline rows clear through the task's due date",
          "deadline-readonly",
        );
      if (calendar.read_only && calendar.kind !== "imported")
        failure(409, "This calendar is read-only", "calendar-readonly");
      if (current.revision !== event.revision)
        failure(409, "Event changed. Reload before retrying.");
      s.events = (s.events ?? []).filter((entry) => entry.id !== current.id);
      write(s);
      return { id: current.id };
    },
    async folder(path: string): Promise<Entry> {
      pathCheck(path);
      const s = read();
      free(s, path);
      const parent = path.split("/").slice(0, -1).join("/");
      if (parent && !s.folders.includes(parent))
        failure(404, "Parent folder not found");
      s.folders.push(path);
      record(s, "folder:create");
      write(s);
      return { path, kind: "folder" };
    },
    async rename(note: Note, to: string): Promise<RenameResult> {
      pathCheck(to, true);
      const s = read(),
        n = current(s, note);
      free(s, to);
      parents(s, to);
      // Resolve links against the demo notes as they stand before the
      // move — the same on-request derivation as the server's
      // `store.rename` — and re-point every link that resolved to the old
      // path through the shared `rewriteLinks` semantics. The moved note's
      // own links follow it: self-links are rewritten from its new location,
      // and outgoing links keep their targets (rewritten only where the move
      // would change what they mean).
      const from = n.path;
      const files = s.notes.map((x) => ({ path: x.path, content: x.content }));
      const rewrites = rewriteLinks(files, from, to, DEMO_LINKS);
      n.path = to;
      n.revision = revision();
      const movedContent = rewrites.find((entry) => entry.path === from)?.content;
      if (movedContent !== undefined) n.content = movedContent;
      const rewritten: string[] = [];
      for (const entry of rewrites) {
        if (entry.path === from) continue; // reported as `note`
        const target = s.notes.find((x) => x.path === entry.path);
        // Byte-identical rewrites are left untouched: no write, no churn.
        if (!target || target.content === entry.content) continue;
        target.content = entry.content;
        target.revision = revision();
        rewritten.push(entry.path);
      }
      rewritten.sort((a, b) => a.localeCompare(b));
      record(s, "file:rename");
      write(s);
      return { ...n, note: n, rewritten };
    },
    async trash(note: Note): Promise<TrashItem> {
      const s = read(),
        n = current(s, note);
      const item = {
        ...n,
        id: revision(),
        deletedAt: new Date().toISOString(),
      };
      s.trash.push(item);
      s.notes = s.notes.filter((x) => x.path !== n.path);
      record(s, "file:trash");
      write(s);
      return item;
    },
    async trashList(): Promise<TrashItem[]> {
      return read().trash;
    },
    async restore(id: string, to?: string): Promise<Note | ChatSession> {
      const s = read(),
        item =
          s.trash.find((t) => t.id === id) ??
          failure(404, "Trash item not found");
      // Trash records route by kind, exactly like the server: chat-session
      // records restore into the chat store and never become notes.
      if (isChatSessionTrashItem(item)) {
        if (to !== undefined)
          failure(
            400,
            "A chat session restores into the chat store; a file target is not accepted",
          );
        return restoreChatSession(item);
      }
      const path = to ?? item.path;
      pathCheck(path, true);
      free(s, path);
      parents(s, path);
      const n = { path, content: item.content, revision: revision() };
      s.notes.push(n);
      s.trash = s.trash.filter((t) => t.id !== id);
      record(s, "file:restore");
      write(s);
      return n;
    },
    async entries(): Promise<Entry[]> {
      const s = read();
      return [
        ...s.folders.map((path) => ({ path, kind: "folder" as const })),
        ...s.notes.map((n) => ({ path: n.path, kind: "file" as const })),
      ];
    },
    async noteAliases(): Promise<NoteAliasEntry[]> {
      return read()
        .notes.map((note) => ({
          path: note.path,
          aliases: readAliases(note.content),
        }))
        .filter((entry) => entry.aliases.length > 0);
    },
    async pinned(path: string): Promise<string[]> {
      pathCheck(path, true);
      return normalizePinnedKeys(pins.get(path));
    },
    async setPinned(path: string, keys: string[]): Promise<string[]> {
      pathCheck(path, true);
      const next = normalizePinnedKeys(keys);
      if (next.length !== keys.length)
        failure(400, "pinned keys must be distinct one-line property keys");
      if (next.length === 0) pins.delete(path);
      else pins.set(path, next);
      return next;
    },
    async note(path: string): Promise<Note> {
      const note =
        read().notes.find((n) => n.path === path) ??
        failure(404, "Note not found");
      const size = utf8Length(note.content);
      if (size > DEMO_NOTE_READ_MAX)
        failure(413, "Note exceeds the demo note read limit", {
          code: "NOTE_TOO_LARGE",
          size,
          limit: DEMO_NOTE_READ_MAX,
        });
      return note;
    },
    async noteMetadata(path: string): Promise<NoteMetadata> {
      const note =
        read().notes.find((n) => n.path === path) ??
        failure(404, "Note not found");
      const size = utf8Length(note.content);
      return {
        path,
        size,
        revision: size <= 1024 * 1024 ? note.revision : null,
        revisionDeferred: size > 1024 * 1024,
        mediaType: "text/markdown",
      };
    },
    async getBacklinks(path: string): Promise<BacklinksResult> {
      pathCheck(path, true);
      // Derived from the demo notes on request — the same on-request build the
      // server performs; nothing is stored. Unknown valid paths stay empty.
      const files = read().notes.map((note) => ({
        path: note.path,
        content: note.content,
      }));
      // `buildBacklinkIndex` reads only the link format: the vault metadata
      // (workspace id, provenance) belongs to the API response, not the index.
      const index = buildBacklinkIndex(files, DEMO_LINKS);
      return index.get(path) ?? { linked: [], unlinked: [] };
    },
    async noteBounded(path: string, maxBytes: number): Promise<Note> {
      if (
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 1 ||
        maxBytes > DEMO_NOTE_READ_MAX
      )
        failure(400, `maxBytes must be between 1 and ${DEMO_NOTE_READ_MAX}`);
      const note =
        read().notes.find((n) => n.path === path) ??
        failure(404, "Note not found");
      // Exact UTF-8 admission before anything encodes the body.
      const size = utf8Length(note.content);
      if (size > maxBytes)
        failure(413, `Note is ${size} bytes, over the ${maxBytes}-byte limit`, {
          code: "NOTE_TOO_LARGE",
          size,
          limit: maxBytes,
        });
      return note;
    },
    async create(
      path: string,
      content = "",
      _workspaceId?: string,
      type?: NoteType,
    ): Promise<Note> {
      pathCheck(path, true);
      if (type !== undefined) {
        if (!isNoteType(type)) failure(400, invalidNoteTypeMessage(type));
        try {
          content = applyTemplateType(content, type);
        } catch (error) {
          failure(400, (error as Error).message);
        }
      }
      const size = utf8Length(content);
      if (size > DEMO_NOTE_READ_MAX)
        failure(413, "Note exceeds the demo note write limit", {
          code: "NOTE_TOO_LARGE",
          size,
          limit: DEMO_NOTE_READ_MAX,
        });
      const s = read();
      free(s, path);
      parents(s, path);
      const note = { path, content, revision: revision() };
      s.notes.push(note);
      record(s, "file:create");
      write(s);
      return note;
    },
    async save(note: Note, content: string): Promise<Note> {
      const size = utf8Length(content);
      if (size > DEMO_NOTE_READ_MAX)
        failure(413, "Note exceeds the demo note write limit", {
          code: "NOTE_TOO_LARGE",
          size,
          limit: DEMO_NOTE_READ_MAX,
        });
      const s = read(),
        current =
          s.notes.find((n) => n.path === note.path) ??
          failure(404, "Note not found");
      if (current.revision !== note.revision)
        failure(409, "Note changed. Reload before retrying.");
      current.content = content;
      current.revision = revision();
      record(s, "file:save");
      write(s);
      return current;
    },
    async workspace(): Promise<Workspace & { dailyPath: string }> {
      return {
        id: "x-canonical",
        name: "Sample X",
        root: "(browser storage — no filesystem)",
        excludes: [".obsidian/**", "node_modules/**"],
        dailyPattern: "Daily/YYYY-MM-DD.md",
        dailyPath: `Daily/${today()}.md`,
      };
    },
    async workspaces(): Promise<Workspace[]> {
      return [
        {
          id: "x-canonical",
          name: "Sample X",
          root: "(browser storage — no filesystem)",
          excludes: [".obsidian/**", "node_modules/**"],
          dailyPattern: "Daily/YYYY-MM-DD.md",
        },
      ];
    },
    async linkSettings(workspaceId?: string): Promise<WorkspaceLinkSettings> {
      if (workspaceId !== undefined && workspaceId !== "x-canonical")
        failure(404, "Workspace not found");
      return {
        workspaceId: "x-canonical",
        ...DEMO_LINKS,
        source: "default",
        detail:
          "The browser demo has no Obsidian vault settings; shortest wikilinks are assumed.",
      };
    },
    async importWorkspace(
      _workspaceId: string,
      _path: string,
    ): Promise<WorkspaceImportResult> {
      return failure(
        501,
        "Import is unavailable in the browser demo: no filesystem is connected.",
      );
    },
    async exportWorkspace(
      _workspaceId: string,
      _path: string,
    ): Promise<WorkspaceExportResult> {
      return failure(
        501,
        "Export is unavailable in the browser demo: no filesystem is connected.",
      );
    },
    async registerWorkspace(_input: {
      path: string;
      name?: string;
      id?: string;
    }): Promise<Workspace> {
      return failure(
        501,
        "Host workspace registration is unavailable in the browser demo: no filesystem is connected.",
      );
    },
    async repositories(_workspaceId: string): Promise<Repository[]> {
      // No host filesystem is connected. An empty list is honest; all
      // registration/clone actions below fail explicitly without fake jobs.
      return [];
    },
    async registerRepository(): Promise<Repository> {
      return failure(
        501,
        "Host repository registration is unavailable in the browser demo: no filesystem is connected.",
      );
    },
    async startClone(): Promise<CloneJob> {
      return failure(
        501,
        "Cloning is unavailable in the browser demo: no host Git process or credentials are connected, and no job was created.",
      );
    },
    async cloneJob(): Promise<CloneJob> {
      return failure(501, "Clone jobs do not exist in the browser demo.");
    },
    async cancelClone(): Promise<CloneJob> {
      return failure(501, "Clone cancellation is unavailable in the browser demo.");
    },
    async retryClone(): Promise<CloneJob> {
      return failure(501, "Clone retry is unavailable in the browser demo.");
    },
    async files(workspaceId: string): Promise<WorkspaceFile[]> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const state = read();
      return [
        ...state.notes.map((note) => ({
          path: note.path,
          kind: "text" as const,
          revision: note.revision,
          size: utf8Length(note.content),
          mediaType: "text/markdown",
        })),
        ...state.files.map(({ content, encoding, ...file }) => ({
          ...file,
          // Derived from stored text; the persisted field is not trusted.
          size: storedBytes({ content, encoding }),
        })),
      ].sort((a, b) => a.path.localeCompare(b.path));
    },
    async filesPage(
      workspaceId: string,
      options: WorkspaceFileListOptions = {},
    ): Promise<WorkspaceFilePage> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const limit = options.limit ?? 100;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500)
        failure(400, "limit must be between 1 and 500");
      const all = await this.files(workspaceId);
      let start = 0;
      if (options.cursor !== undefined) {
        const match = /^demo:(\d+)$/.exec(options.cursor);
        if (!match) failure(400, "Invalid or stale listing cursor");
        start = Number(match[1]);
        if (!Number.isSafeInteger(start) || start > all.length)
          failure(400, "Invalid or stale listing cursor");
      }
      const files = all.slice(start, start + limit);
      const end = start + files.length;
      return {
        files,
        nextCursor: end < all.length ? `demo:${end}` : null,
        warnings: [],
      };
    },
    async file(
      workspaceId: string,
      path: string,
    ): Promise<WorkspaceFileContents> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      const state = read();
      const note = state.notes.find((n) => n.path === path);
      if (note) {
        const noteSize = utf8Length(note.content);
        if (noteSize > DEMO_FILE_READ_MAX)
          failure(413, "File exceeds the demo read limit", {
            code: "FILE_TOO_LARGE",
            size: noteSize,
            limit: DEMO_FILE_READ_MAX,
          });
        const bytes = new TextEncoder().encode(note.content);
        return {
          file: {
            path,
            kind: "text",
            revision: note.revision,
            size: bytes.length,
            mediaType: "text/markdown",
          },
          bytes,
        };
      }
      const fixture = state.files.find((f) => f.path === path);
      if (!fixture) failure(404, "File not found");
      // Derived from stored text, not from the untrusted `size` field.
      const fixtureSize = storedBytes(fixture);
      if (fixtureSize > DEMO_FILE_READ_MAX)
        failure(413, "File exceeds the demo read limit", {
          code: "FILE_TOO_LARGE",
          size: fixtureSize,
          limit: DEMO_FILE_READ_MAX,
        });
      const bytes =
        fixture.encoding === "base64"
          ? decodeBase64(fixture.content)
          : new TextEncoder().encode(fixture.content);
      const { content: _content, encoding: _encoding, ...file } = fixture;
      return { file: { ...file, size: bytes.length }, bytes };
    },
    async fileMetadata(
      workspaceId: string,
      path: string,
    ): Promise<WorkspaceFileMetadata> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      const state = read();
      const note = state.notes.find((n) => n.path === path);
      const fixture = state.files.find((f) => f.path === path);
      if (!note && !fixture) failure(404, "File not found");
      const size = note ? utf8Length(note.content) : storedBytes(fixture!);
      const deferred = size > 4 * 1024 * 1024;
      return {
        path,
        kind: note ? "text" : fixture!.kind,
        size,
        mediaType: note ? "text/markdown" : fixture!.mediaType,
        revision: deferred ? null : note ? note.revision : fixture!.revision,
        revisionDeferred: deferred,
      };
    },
    async fileBounded(
      workspaceId: string,
      path: string,
      maxBytes: number,
    ): Promise<WorkspaceFileContents> {
      // Identity/path first so error precedence matches the legacy reads.
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      if (
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 1 ||
        maxBytes > DEMO_FILE_READ_MAX
      )
        failure(400, `maxBytes must be between 1 and ${DEMO_FILE_READ_MAX}`);
      const state = read();
      const note = state.notes.find((n) => n.path === path);
      const fixture = state.files.find((f) => f.path === path);
      const size = note
        ? utf8Length(note.content)
        : fixture
          ? storedBytes(fixture)
          : null;
      if (size === null) failure(404, "File not found");
      if (size > maxBytes)
        failure(413, `File is ${size} bytes, over the ${maxBytes}-byte limit`, {
          code: "FILE_TOO_LARGE",
          size,
          limit: maxBytes,
        });
      const contents = await this.file(workspaceId, path);
      if (contents.bytes.length > maxBytes)
        failure(
          413,
          `File is ${contents.bytes.length} bytes, over the ${maxBytes}-byte limit`,
          { code: "FILE_TOO_LARGE", size: contents.bytes.length, limit: maxBytes },
        );
      return { ...contents, readLimit: maxBytes };
    },
    async createWorkspaceFile(
      workspaceId: string,
      path: string,
      bytes: Uint8Array,
    ): Promise<WorkspaceFile> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      if (bytes.length > DEMO_FILE_READ_MAX)
        failure(413, "File exceeds the demo write limit", {
          code: "FILE_TOO_LARGE",
          size: bytes.length,
          limit: DEMO_FILE_READ_MAX,
        });
      const state = read();
      if (stateFile(state, path)) failure(409, "Path already exists");
      const kind = isTextBytes(bytes) ? "text" : "binary";
      const file: DemoFile = {
        path,
        kind,
        revision: revision(),
        size: bytes.length,
        mediaType: path.endsWith(".md")
          ? "text/markdown"
          : kind === "text"
            ? "text/plain"
            : "application/octet-stream",
        content:
          kind === "text"
            ? new TextDecoder("utf-8").decode(bytes)
            : encodeBase64(bytes),
        encoding: kind === "text" ? "utf8" : "base64",
      };
      putFile(state, file);
      record(state, "file:create");
      write(state);
      const { content: _content, encoding: _encoding, ...meta } = file;
      return meta;
    },
    async saveWorkspaceFile(
      workspaceId: string,
      path: string,
      revisionValue: string,
      bytes: Uint8Array,
    ): Promise<WorkspaceFile> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      if (bytes.length > DEMO_FILE_READ_MAX)
        failure(413, "File exceeds the demo write limit", {
          code: "FILE_TOO_LARGE",
          size: bytes.length,
          limit: DEMO_FILE_READ_MAX,
        });
      const state = read();
      const existing = stateFile(state, path);
      if (!existing) failure(409, "File no longer exists. Reload before retrying.");
      if (existing.revision !== revisionValue)
        failure(409, "File changed. Reload before retrying.");
      const kind = isTextBytes(bytes) ? "text" : "binary";
      const file: DemoFile = {
        path,
        kind,
        revision: revision(),
        size: bytes.length,
        mediaType: path.endsWith(".md")
          ? "text/markdown"
          : kind === "text"
            ? "text/plain"
            : "application/octet-stream",
        content:
          kind === "text"
            ? new TextDecoder("utf-8").decode(bytes)
            : encodeBase64(bytes),
        encoding: kind === "text" ? "utf8" : "base64",
      };
      putFile(state, file);
      record(state, "file:write");
      write(state);
      const { content: _content, encoding: _encoding, ...meta } = file;
      return meta;
    },
    async snapshots(
      workspaceId: string,
      path?: string,
    ): Promise<Snapshot[]> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      return read()
        .history.filter(
          (snapshot) =>
            path === undefined ||
            snapshot.files.some((file) => file.path === path),
        )
        .map(({ files: _files, folders: _folders, ...snapshot }) => snapshot);
    },
    async createSnapshot(
      workspaceId: string,
      input: { cause: string; label?: string | null; actor?: string },
    ): Promise<Snapshot> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      if (!input || typeof input.cause !== "string" || !input.cause.trim())
        failure(400, "cause is required");
      const state = read();
      const snapshot = record(state, input.cause.trim(), input.label ?? null);
      write(state);
      const { files: _files, folders: _folders, ...meta } = snapshot;
      return meta;
    },
    async snapshotFile(
      workspaceId: string,
      snapshotId: string,
      path: string,
    ): Promise<WorkspaceFileContents> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      const snapshot = findSnapshot(read(), snapshotId);
      const file = snapshot.files.find((entry) => entry.path === path);
      if (!file) failure(404, "File is not present in this snapshot");
      const size = storedBytes(file);
      if (size > DEMO_SNAPSHOT_READ_MAX)
        failure(413, "Snapshot file exceeds the demo read limit", {
          code: "SNAPSHOT_FILE_TOO_LARGE",
          size,
          limit: DEMO_SNAPSHOT_READ_MAX,
        });
      const { content: _content, encoding: _encoding, ...meta } = file;
      const bytes = fileBytes(file);
      return { file: { ...meta, size: bytes.length }, bytes };
    },
    async snapshotFileMetadata(
      workspaceId: string,
      snapshotId: string,
      path: string,
    ): Promise<SnapshotFileMetadata> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      const snapshot = findSnapshot(read(), snapshotId);
      const file = snapshot.files.find((entry) => entry.path === path);
      if (!file) failure(404, "File is not present in this snapshot");
      const { content: _content, encoding: _encoding, ...meta } = file;
      return {
        ...meta,
        size: storedBytes(file),
        snapshotId,
        revisionDeferred: false,
      };
    },
    async snapshotFileBounded(
      workspaceId: string,
      snapshotId: string,
      path: string,
      maxBytes: number,
    ): Promise<WorkspaceFileContents> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      generalPathCheck(path);
      if (
        !Number.isSafeInteger(maxBytes) ||
        maxBytes < 1 ||
        maxBytes > DEMO_SNAPSHOT_READ_MAX
      )
        failure(
          400,
          `maxBytes must be between 1 and ${DEMO_SNAPSHOT_READ_MAX}`,
        );
      const file = findSnapshot(read(), snapshotId).files.find(
        (entry) => entry.path === path,
      );
      if (!file) failure(404, "File is not present in this snapshot");
      const size = storedBytes(file);
      if (size > maxBytes)
        failure(
          413,
          `Snapshot file is ${size} bytes, over the ${maxBytes}-byte limit`,
          {
            code: "SNAPSHOT_FILE_TOO_LARGE",
            size,
            limit: maxBytes,
          },
        );
      const contents = await this.snapshotFile(workspaceId, snapshotId, path);
      if (contents.bytes.length > maxBytes)
        failure(
          413,
          `Snapshot file is ${contents.bytes.length} bytes, over the ${maxBytes}-byte limit`,
          {
            code: "SNAPSHOT_FILE_TOO_LARGE",
            size: contents.bytes.length,
            limit: maxBytes,
          },
        );
      return { ...contents, readLimit: maxBytes };
    },
    async restorePreview(
      workspaceId: string,
      snapshotId: string,
      path?: string,
    ): Promise<RestorePreview> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      if (path !== undefined) generalPathCheck(path);
      const state = read();
      // One immutable policy version drives the whole preview: scope refusal,
      // historical-target refusal, removal filtering and the bound token.
      const policy = readPolicy();
      const includes = policy.includes;
      const snapshot = findSnapshot(state, snapshotId);
      const current = new Map(
        snapshotFiles(state).map((file) => [file.path, file]),
      );
      const currentFolders = new Set(state.folders);
      const snapshotFolders =
        snapshot.folders === undefined ? null : new Set(snapshot.folders);
      const whole = path === undefined;
      const snapshotHasFile =
        !whole && snapshot.files.some((file) => file.path === path);
      const snapshotHasFolder = !whole && (snapshotFolders?.has(path!) ?? false);
      const folderScope =
        !whole &&
        !snapshotHasFile &&
        (snapshotHasFolder || currentFolders.has(path!));
      const exactFile =
        !whole &&
        !folderScope &&
        (snapshotHasFile || current.has(path!));
      if (!whole && !exactFile && !folderScope)
        failure(
          404,
          "That path is not present in the selected snapshot or workspace",
        );
      const target = snapshot.files.filter((file) =>
        whole
          ? true
          : folderScope
            ? file.path === path || file.path.startsWith(path + "/")
            : file.path === path,
      );
      // A signature match is not permission to write now-excluded paths.
      // Historical excluded targets are refused, matching the server manifest
      // admission instead of restoring bytes the current policy hides.
      for (const file of target)
        if (demoExcludedByPolicy(file.path, includes))
          failure(
            409,
            `Snapshot contains ${file.path}, which the recovery policy excludes; refusing restore.`,
          );
      const targetFolders =
        snapshotFolders === null || (!whole && exactFile)
          ? null
          : [...snapshotFolders].filter(
              (folder) =>
                (whole || folder === path || folder.startsWith(path + "/")) &&
                !demoExcludedByPolicy(folder, includes),
            );
      const warnings = [
        "Browser demo restore changes sample fixture bytes only; it is not host Git protection and cannot read or restore host files.",
        "Restore is not atomic across files and never changes tasks, projects, grants or app state.",
      ];
      const changes: RestorePreview["changes"] = [];
      for (const file of target) {
        const before = current.get(file.path);
        if (before?.revision === file.revision) continue;
        let diff: string | null = null;
        if (file.kind === "text") {
          const oldText = before?.kind === "text" ? before.content : "";
          diff = `--- a/${file.path}\n+++ b/${file.path}\n-${oldText}\n+${file.content}\n`;
        } else {
          warnings.push(
            `${file.path} is binary; it will be restored byte-for-byte with no text diff.`,
          );
        }
        changes.push({
          path: file.path,
          action: before ? "change" : "add",
          kind: file.kind,
          entryKind: "file",
          expectedRevision: before?.revision ?? null,
          targetRevision: file.revision,
          diff,
        });
      }
      if (whole)
        for (const file of current.values()) {
          // Currently excluded files are outside restore scope: preserve them.
          if (demoExcludedByPolicy(file.path, includes)) continue;
          if (target.some((entry) => entry.path === file.path)) continue;
          changes.push({
            path: file.path,
            action: "remove",
            kind: file.kind,
            entryKind: "file",
            expectedRevision: file.revision,
            targetRevision: null,
            diff: null,
          });
        }
      else if (folderScope)
        for (const file of current.values()) {
          if (
            !(
              file.path === path ||
              file.path.startsWith(path + "/")
            ) ||
            demoExcludedByPolicy(file.path, includes) ||
            target.some((entry) => entry.path === file.path)
          )
            continue;
          changes.push({
            path: file.path,
            action: "remove",
            kind: file.kind,
            entryKind: "file",
            expectedRevision: file.revision,
            targetRevision: null,
            diff: null,
          });
        }
      else if (target.length === 0) {
        const file = current.get(path!)!;
        changes.push({
          path: file.path,
          action: "remove",
          kind: file.kind,
          entryKind: "file",
          expectedRevision: file.revision,
          targetRevision: null,
          diff: null,
        });
      }
      if (targetFolders !== null) {
        const targetSet = new Set(targetFolders);
        for (const folder of targetFolders)
          if (!currentFolders.has(folder))
            changes.push({
              path: folder,
              action: "add",
              kind: "directory",
              entryKind: "folder",
              expectedRevision: null,
              targetRevision: null,
              diff: null,
            });
        for (const folder of currentFolders)
          if (
            (whole || folder === path || folder.startsWith(path + "/")) &&
            !demoExcludedByPolicy(folder, includes) &&
            !targetSet.has(folder)
          )
            changes.push({
              path: folder,
              action: "remove",
              kind: "directory",
              entryKind: "folder",
              expectedRevision: null,
              targetRevision: null,
              diff: null,
            });
        if (changes.some((change) => change.entryKind === "folder"))
          warnings.push(
            "Directory entries are restored from this snapshot: empty directories are recreated and reviewed extra directories are removed only when empty.",
          );
      }
      changes.sort((a, b) => a.path.localeCompare(b.path));
      const inFolderScope = (entry: string) =>
        folderScope &&
        (entry === path || entry.startsWith(path! + "/"));
      const scopeFiles = folderScope
        ? new Set([...current.keys()].filter(inFolderScope))
        : null;
      const scopeFolders = folderScope
        ? new Set([...currentFolders].filter(inFolderScope))
        : null;
      const token = revision();
      restorePreviews.set(token, {
        workspaceId,
        snapshotId,
        path: path ?? null,
        changes: changes.map((change) => ({
          path: change.path,
          action: change.action,
          entryKind: change.entryKind ?? "file",
          before: change.expectedRevision,
          folderBefore:
            change.entryKind === "folder"
              ? currentFolders.has(change.path)
              : undefined,
        })),
        expected: new Map(
          [...current.values()].map((file) => [file.path, file.revision]),
        ),
        expectedFolders: currentFolders,
        folderStateKnown: targetFolders !== null,
        scopeFiles,
        scopeFolders,
        policy: JSON.stringify({
          signature: policySignature(includes),
          reviewed: policy.reviewed,
        }),
        expiresAt: Date.now() + 5 * 60_000,
      });
      return {
        token,
        snapshotId,
        workspaceId,
        path: path ?? null,
        changes,
        warnings,
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      };
    },
    async applyRestore(
      workspaceId: string,
      token: string,
      confirmWorkspace = false,
    ): Promise<Snapshot> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const preview = restorePreviews.get(token);
      if (!preview || preview.expiresAt < Date.now())
        failure(409, "Restore preview is invalid, expired or already used.");
      if (preview.path === null && confirmWorkspace !== true)
        failure(400, "Whole-workspace restore needs explicit confirmation.");
      const policy = readPolicy();
      if (
        JSON.stringify({
          signature: policySignature(policy.includes),
          reviewed: policy.reviewed,
        }) !== preview.policy
      )
        failure(
          409,
          "The recovery policy changed since this preview; create a new preview.",
        );
      const state = read();
      const snapshot = findSnapshot(state, preview.snapshotId);
      const current = new Map(
        snapshotFiles(state).map((file) => [file.path, file]),
      );
      const currentFolders = new Set(state.folders);
      for (const [path, expected] of preview.expected)
        if ((current.get(path)?.revision ?? null) !== expected)
          failure(409, `${path} changed since this preview.`);
      if (preview.path === null && current.size !== preview.expected.size)
        failure(409, "Workspace files changed since this preview.");
      if (preview.folderStateKnown && preview.path === null) {
        if (
          currentFolders.size !== preview.expectedFolders.size ||
          [...currentFolders].some(
            (folder) => !preview.expectedFolders.has(folder),
          )
        )
          failure(409, "Workspace directories changed since this preview.");
      }
      if (preview.scopeFiles && preview.scopeFolders) {
        const inScope = (entry: string) =>
          entry === preview.path || entry.startsWith(preview.path! + "/");
        const files = [...current.keys()].filter(inScope);
        const folders = [...currentFolders].filter(inScope);
        if (
          files.length !== preview.scopeFiles.size ||
          files.some((path) => !preview.scopeFiles!.has(path)) ||
          folders.length !== preview.scopeFolders.size ||
          folders.some((path) => !preview.scopeFolders!.has(path))
        )
          failure(409, "Restore scope changed since this preview.");
      }
      for (const change of preview.changes) {
        if (
          change.entryKind === "folder" &&
          currentFolders.has(change.path) !== Boolean(change.folderBefore)
        )
          failure(409, `${change.path} changed since this preview.`);
        if (change.entryKind !== "folder") {
          const revision = current.get(change.path)?.revision ?? null;
          if (
            (change.action === "add" && revision !== null) ||
            (change.action !== "add" &&
              revision !== change.before)
          )
            failure(409, `${change.path} changed since this preview.`);
        }
      }
      restorePreviews.delete(token);
      for (const change of preview.changes) {
        if (change.entryKind === "folder") continue;
        if (change.action === "remove") {
          removeFile(state, change.path);
          continue;
        }
        const target = snapshot.files.find((file) => file.path === change.path);
        if (!target) failure(500, "Snapshot file is missing.");
        putFile(state, { ...target });
      }
      const folderChanges = preview.changes.filter(
        (change) => change.entryKind === "folder",
      );
      for (const change of folderChanges
        .filter((entry) => entry.action === "remove")
        .sort((a, b) => b.path.split("/").length - a.path.split("/").length)) {
        const occupied =
          state.notes.some((entry) =>
            entry.path.startsWith(change.path + "/"),
          ) ||
          state.files.some((entry) =>
            entry.path.startsWith(change.path + "/"),
          ) ||
          state.folders.some(
            (folder) =>
              folder !== change.path && folder.startsWith(change.path + "/"),
          );
        if (!occupied)
          state.folders = state.folders.filter(
            (folder) => folder !== change.path,
          );
      }
      for (const change of folderChanges
        .filter((entry) => entry.action === "add")
        .sort((a, b) => a.path.split("/").length - b.path.split("/").length)) {
        const parts = change.path.split("/");
        for (let i = 1; i <= parts.length; i++) {
          const parent = parts.slice(0, i).join("/");
          if (!state.folders.includes(parent)) state.folders.push(parent);
        }
      }
      const applied = record(state, "restore");
      write(state);
      const { files: _files, folders: _folders, ...meta } = applied;
      return meta;
    },
    async purgePreview(workspaceId: string): Promise<HistoryPurgePreview> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const state = read();
      const snapshots = state.history.map(
        ({ files: _files, folders: _folders, ...snapshot }) => snapshot,
      );
      const bytes = new TextEncoder().encode(
        JSON.stringify(state.history),
      ).length;
      const token = revision();
      const expiresAt = Date.now() + 5 * 60_000;
      purgePreviews.set(token, {
        workspaceId,
        snapshots,
        snapshotIds: state.history.map((snapshot) => snapshot.id),
        bytes,
        expiresAt,
      });
      return {
        token,
        workspaceId,
        snapshots,
        headId: state.history[0]?.id ?? null,
        bytes,
        warnings: [
          "Browser demo purge removes sample snapshot records only. Excluding a path affects future capture only; historical fixture bytes are removed together.",
          "No secure-erasure guarantee: browser storage internals or copies may retain bytes. This demo has no off-device backup to erase.",
          "Sample notes, tasks, projects, grants and app state are not deleted by history purge.",
        ],
        expiresAt: new Date(expiresAt).toISOString(),
        secureErase: false,
      };
    },
    async purgeHistory(
      workspaceId: string,
      token: string,
      confirm = false,
    ): Promise<HistoryPurgeResult> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const preview = purgePreviews.get(token);
      if (!preview || preview.expiresAt < Date.now())
        failure(409, "Purge preview is invalid, expired or already used.");
      if (confirm !== true)
        failure(400, "History purge requires explicit confirmation.");
      const state = read();
      const currentIds = state.history.map((snapshot) => snapshot.id);
      if (
        currentIds.length !== preview.snapshotIds.length ||
        currentIds.some((id, index) => id !== preview.snapshotIds[index])
      ) {
        purgePreviews.delete(token);
        failure(
          409,
          "History changed since this preview. Create a new purge preview; no snapshots were removed.",
        );
      }
      purgePreviews.delete(token);
      state.history = [];
      write(state);
      return {
        workspaceId,
        removedSnapshots: preview.snapshots.length,
        bytes: preview.bytes,
        secureErase: false,
        unreachableObjects: true,
        detail: `Removed ${preview.snapshots.length} sample snapshot record(s). No secure-erasure guarantee and no off-device backup erasure.`,
      };
    },
    async recoveryStatus(workspaceId: string): Promise<RecoveryStatus> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      const state = read();
      const usage = state.history.reduce(
        (total, snapshot) =>
          total +
          snapshot.files.reduce((sum, file) => sum + file.size, 0),
        0,
      );
      const policy = policyDto();
      return {
        workspaceId,
        ok: !policy.reviewRequired,
        recoveryRequired: false,
        pending: 0,
        detail: policy.reviewRequired
          ? "Demo policy review is required before any new demo capture."
          : "Browser demo snapshots are stored in this browser only; no host Git protection exists.",
        usage: {
          workspaceId,
          bytes: usage,
          snapshots: state.history.length,
          measured: "reachable-history",
          detail: "Sum of logical snapshot file sizes in browser storage.",
        },
        policy,
        reviewRequired: policy.reviewRequired,
        capture: policy.reviewRequired
          ? {
              state: "review-required",
              detail:
                "Demo policy review is required before protected demo writes.",
            }
          : { state: "ready", detail: "The demo policy is reviewed." },
        history: {
          ok: true,
          detail:
            "Browser demo snapshots are stored in this browser only; no host Git protection exists.",
          version: 1,
          lastScanAt: null,
          lastError: null,
          limitations: policy.limitations,
        },
      };
    },
    async recoveryPolicy(workspaceId: string): Promise<RecoveryPolicy> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      return policyDto();
    },
    async updateRecoveryPolicy(
      workspaceId: string,
      includes: string[],
      acknowledge = true,
    ): Promise<RecoveryPolicy> {
      if (workspaceId !== "x-canonical") failure(404, "Workspace not found");
      // Reading first rejects a corrupt persisted policy instead of
      // overwriting it with fresh include values.
      readPolicy();
      const next = validateDemoIncludes(includes);
      const at = stamp();
      writePolicy({
        includes: next,
        updatedAt: at,
        reviewed: acknowledge === true,
        reviewedAt: acknowledge === true ? at : null,
        signature: acknowledge === true ? policySignature(next) : null,
      });
      return policyDto();
    },
    async authStatus() {
      return { required: false, authenticated: true, user: "Demo visitor" };
    },
    async login() {
      return { required: false, authenticated: true, user: "Demo visitor" };
    },
    async logout() {
      return { required: false, authenticated: true, user: "Demo visitor" };
    },
    async search(query: string) {
      return (await this.searchNotes(query)).hits;
    },
    async searchNotes(
      query: string,
      options: { limit?: number } = {},
    ): Promise<NoteSearchResult> {
      const limit = options.limit ?? 40;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200)
        failure(400, "limit must be between 1 and 200");
      const q = query.trim().toLowerCase();
      const result: NoteSearchResult = {
        scope: "note-contents",
        query: q,
        hits: [],
        truncated: false,
        limit,
        filesScanned: 0,
        bytesRead: 0,
        caps: {
          hits: limit,
          files: DEMO_SEARCH_FILES_MAX,
          fileBytes: DEMO_SEARCH_FILE_BYTES_MAX,
          totalBytes: DEMO_SEARCH_TOTAL_BYTES_MAX,
        },
        warnings: [],
      };
      if (!q) return result;
      for (const note of read().notes) {
        if (result.hits.length >= limit) {
          result.truncated = true;
          break;
        }
        if (result.filesScanned >= DEMO_SEARCH_FILES_MAX) {
          result.truncated = true;
          result.warnings.push({ path: note.path, reason: "scan-budget" });
          break;
        }
        result.filesScanned += 1;
        const bytes = new TextEncoder().encode(note.content).length;
        if (bytes > DEMO_SEARCH_FILE_BYTES_MAX) {
          result.truncated = true;
          result.warnings.push({ path: note.path, reason: "too-large" });
          continue;
        }
        if (result.bytesRead + bytes > DEMO_SEARCH_TOTAL_BYTES_MAX) {
          result.truncated = true;
          result.warnings.push({ path: note.path, reason: "file-budget" });
          break;
        }
        result.bytesRead += bytes;
        const lines = note.content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (result.hits.length >= limit) {
            result.truncated = true;
            break;
          }
          const at = lines[i].toLowerCase().indexOf(q);
          if (at === -1) continue;
          result.hits.push({
            path: note.path,
            line: i + 1,
            snippet: lines[i].slice(Math.max(0, at - 30), at + 110).trim(),
          });
        }
      }
      return result;
    },
    async daily(): Promise<Note> {
      const s = read();
      const path = `Daily/${today()}.md`;
      const found = s.notes.find((n) => n.path === path);
      if (found) return found;
      free(s, path);
      parents(s, path);
      const note = { path, content: `# ${today()}\n\n`, revision: revision() };
      s.notes.push(note);
      record(s, "daily:create");
      write(s);
      return note;
    },
    async agents(): Promise<AgentConfig[]> {
      return chatStore.agents.map((agent) => ({ ...agent }));
    },
    async createAgent(input: AgentCreateRequest): Promise<AgentConfig> {
      const now = stamp();
      const agent: AgentConfig = {
        id: revision(),
        ...validateDemoAgent(input),
        createdAt: now,
        updatedAt: now,
      };
      chatStore.agents.push(agent);
      return { ...agent };
    },
    async updateAgent(
      id: string,
      changes: AgentUpdateRequest,
    ): Promise<AgentConfig> {
      const current =
        chatStore.agents.find((agent) => agent.id === id) ??
        failure(404, "Agent not found");
      // id/createdAt/updatedAt are never patchable; timestamps are store-owned.
      const next: AgentConfig = {
        ...current,
        ...validateDemoAgent({
          name: changes.name ?? current.name,
          driver: changes.driver ?? current.driver,
          model: changes.model ?? current.model,
          baseUrl: changes.baseUrl ?? current.baseUrl,
          systemPrompt: changes.systemPrompt ?? current.systemPrompt,
          playbook: changes.playbook ?? current.playbook,
          tools: changes.tools ?? current.tools,
        }),
        updatedAt: stamp(),
      };
      chatStore.agents = chatStore.agents.map((agent) =>
        agent.id === id ? next : agent,
      );
      return { ...next };
    },
    async deleteAgent(id: string, force = false): Promise<{ id: string }> {
      if (!chatStore.agents.some((agent) => agent.id === id))
        failure(404, "Agent not found");
      const bound = chatStore.sessions.filter(
        (session) => session.agentId === id,
      );
      if (bound.length > 0 && force !== true)
        failure(409, "Agent still has chat sessions", "agent-in-use");
      // ?force=1 removes the agent's sessions (and transcripts) first, each
      // one moving to the trash exactly like an explicit session deletion.
      for (const session of bound) {
        trashChatSession(session);
        chatStore.sessions = chatStore.sessions.filter(
          (entry) => entry.id !== session.id,
        );
        chatStore.messages.delete(session.id);
      }
      chatStore.agents = chatStore.agents.filter((agent) => agent.id !== id);
      return { id };
    },
    async agentKeys(): Promise<AgentKeyStatus[]> {
      // The browser has no environment: presence is honestly reported as
      // unset, and no credential value ever exists here to leak.
      return DEMO_AGENT_DRIVERS.map((driver) => ({
        driver,
        env: KEY_ENV[driver],
        set: false,
      }));
    },
    async chatSessions(): Promise<ChatSession[]> {
      return chatSessionsByActivity().map((session) => ({ ...session }));
    },
    async createChatSession(
      input: ChatSessionCreateRequest,
    ): Promise<ChatSession> {
      const agentId = requiredText(input?.agentId, "agentId");
      const agent =
        chatStore.agents.find((entry) => entry.id === agentId) ??
        failure(404, "Agent not found");
      const now = stamp();
      // Agent name/driver are snapshotted at creation (drift snapshot).
      const session: ChatSession = {
        id: revision(),
        agentId: agent.id,
        agentName: agent.name,
        driver: agent.driver,
        title: "",
        providerThreadId: null,
        createdAt: now,
        updatedAt: now,
      };
      chatStore.sessions.push(session);
      chatStore.messages.set(session.id, []);
      return { ...session };
    },
    async chatSession(id: string): Promise<ChatSessionDetail> {
      const session =
        chatStore.sessions.find((entry) => entry.id === id) ??
        failure(404, "Session not found");
      return {
        session: { ...session },
        messages: [...(chatStore.messages.get(id) ?? [])],
      };
    },
    async updateChatSession(
      id: string,
      changes: ChatSessionUpdateRequest,
    ): Promise<ChatSession> {
      if (typeof changes?.title !== "string")
        failure(400, "title must be text");
      const session =
        chatStore.sessions.find((entry) => entry.id === id) ??
        failure(404, "Session not found");
      session.title = changes.title;
      session.updatedAt = stamp();
      return { ...session };
    },
    async deleteChatSession(id: string): Promise<{ id: string }> {
      const session =
        chatStore.sessions.find((entry) => entry.id === id) ??
        failure(404, "Session not found");
      // Same observable semantics as HTTP: the session and its transcript
      // move to the trash as a kind: "chat-session" record.
      trashChatSession(session);
      chatStore.sessions = chatStore.sessions.filter(
        (entry) => entry.id !== id,
      );
      chatStore.messages.delete(id);
      return { id };
    },
    async createChatTurn(
      sessionId: string,
      message: string,
      clientTurnId: string = crypto.randomUUID(),
      options: { resume?: boolean } = {},
    ): Promise<ChatTurnResponse> {
      // Server order: clientTurnId, message, session, agent, drift, dedupe.
      const turnId = requiredText(clientTurnId, "clientTurnId");
      const text = requiredText(message, "message");
      const session =
        chatStore.sessions.find((entry) => entry.id === sessionId) ??
        failure(404, "Session not found");
      const agent =
        chatStore.agents.find((entry) => entry.id === session.agentId) ??
        failure(404, "Agent not found");
      // Drift is checked before dedupe, exactly like the server.
      if (agent.driver !== session.driver)
        failure(
          409,
          "Agent driver changed since the session started",
          "driver-drift",
        );
      const history = chatStore.messages.get(session.id) ?? [];
      const priorUser = history.find(
        (m) => m.role === "user" && m.clientTurnId === turnId,
      );
      const priorAssistant = history.find(
        (m) => m.role === "assistant" && m.clientTurnId === turnId,
      );
      // A completed turn replays its stored pair, exactly like the server.
      if (priorUser && priorAssistant)
        return { messages: [priorUser, priorAssistant] };
      // An intent-only turn is outcome-unknown: the first send may or may not
      // have committed, so the turn is never dispatched again — not by a
      // duplicate and not by `resume: true`, exactly like the server.
      if (priorUser)
        failure(
          409,
          "This turn is in flight or its outcome is unknown. Retry to resume the same turn.",
          "turn-outcome-unknown",
        );
      const at = stamp();
      // Turn intent persists before the reply, exactly like the server.
      const intent: ChatMessage = {
        id: revision(),
        role: "user",
        content: text,
        model: null,
        toolEvents: [],
        clientTurnId: turnId,
        createdAt: at,
      };
      chatStore.messages.set(session.id, [...history, intent]);
      const canned = cannedDemoTurn(intent.content);
      // model stays null: no model produced any demo message.
      const assistantMsg: ChatMessage = {
        id: revision(),
        role: "assistant",
        content: canned.content,
        model: null,
        toolEvents: [canned.toolEvent],
        clientTurnId: turnId,
        createdAt: at,
      };
      chatStore.messages.set(session.id, [
        ...(chatStore.messages.get(session.id) ?? []),
        assistantMsg,
      ]);
      session.updatedAt = at;
      return { messages: [intent, assistantMsg] };
    },
    async sources(): Promise<SourceStatus[]> {
      const s = read();
      return SOURCE_IDS.map((id) => {
        const stored = s.review.sources[id];
        const pending = s.review.proposals.filter(
          (p) => p.source === id && p.status === "pending",
        ).length;
        const stale =
          stored.lastSyncAt &&
          Date.now() - Date.parse(stored.lastSyncAt) > 86400000;
        return {
          id,
          label:
            id === "hermes-cloud"
              ? "Hermes cloud"
              : id === "hermes-local"
                ? "Hermes local"
                : "Codex CLI",
          state: stored.lastError ? "error" : stale ? "stale" : "ok",
          detail: stored.lastError
            ? stored.lastError
            : "Sample source — demo fixture, no agent or filesystem connection.",
          lastSyncAt: stored.lastSyncAt,
          sessionCount: s.review.sessions.filter((x) => x.source === id).length,
          pendingProposals: pending,
        };
      });
    },
    async sync(source: SourceId | "all" = "all"): Promise<SyncResult[]> {
      const s = read();
      const ids = source === "all" ? SOURCE_IDS : [source];
      const now = stamp();
      for (const id of ids) s.review.sources[id] = { lastSyncAt: now, lastError: null };
      write(s);
      return ids.map((id) => ({
        source: id,
        state: "ok",
        detail:
          "Demo sync replayed the sample sessions. No real agent was read and no new proposal was created.",
        sessionsRead: 0,
        proposalsCreated: 0,
        skipped: s.review.sessions.filter((x) => x.source === id).length,
      }));
    },
    async sessions(source?: SourceId): Promise<SessionSummary[]> {
      return read()
        .review.sessions.filter((x) => !source || x.source === source)
        .sort((a, b) =>
          (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""),
        );
    },
    async session(id: string) {
      const s = read();
      const session =
        s.review.sessions.find((x) => x.id === id) ??
        failure(404, "Session not found");
      return {
        session,
        proposal:
          s.review.proposals.find((p) => p.id === session.proposalId) ?? null,
      };
    },
    async proposals(status?: ProposalStatus): Promise<Proposal[]> {
      return read()
        .review.proposals.filter((p) => !status || p.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async reviewProposal(id: string): Promise<ProposalReview> {
      const s = read();
      const p =
        s.review.proposals.find((x) => x.id === id) ??
        failure(404, "Proposal not found");
      if (p.status === "applied" || p.status === "rejected")
        failure(409, `Proposal already ${p.status}`, {
          code: "already-decided",
          proposal: p,
        });
      if (p.status !== "pending")
        failure(409, "This proposal needs a rebase before it can be approved.", {
          code: "conflict",
          proposal: p,
        });
      const existing = s.notes.find((n) => n.path === p.targetPath) ?? null;
      const stale =
        p.baseRevision === null
          ? existing
            ? "The target note now exists, but this proposal expected to create it. Rebase before approving."
            : null
          : !existing
            ? "The target note no longer exists. Rebase before approving; an append is never converted into a create."
            : existing.revision !== p.baseRevision
              ? "The note changed since this proposal was created. Rebase and review the comparison again."
              : null;
      if (stale)
        failure(409, stale, { code: "conflict", proposal: p });

      const now = Date.now();
      for (const [token, record] of reviewTokens)
        if (record.expiresAt <= now) reviewTokens.delete(token);
      const reviewToken = revision();
      const expiresAt = now + 5 * 60_000;
      reviewTokens.set(reviewToken, {
        proposalId: p.id,
        workspaceId: "x-canonical",
        principal: p.principal,
        targetPath: p.targetPath,
        status: p.status,
        content: p.content,
        expectedExists: existing !== null,
        expectedRevision: existing?.revision ?? null,
        expiresAt,
      });
      return {
        proposal: p,
        current: existing ? { ...existing } : null,
        reviewToken,
        expiresAt: new Date(expiresAt).toISOString(),
      };
    },
    async approveProposal(id: string, reviewToken: string) {
      const s = read();
      const p =
        s.review.proposals.find((x) => x.id === id) ??
        failure(404, "Proposal not found");
      const tokenRecord = reviewTokens.get(reviewToken);
      // One synchronous delete: a second concurrent/queued call cannot reuse it.
      if (tokenRecord) reviewTokens.delete(reviewToken);
      if (!tokenRecord)
        failure(
          409,
          "This approval is invalid, expired or already used. Review the proposal again.",
          { code: "review", proposal: p },
        );
      if (Date.now() >= tokenRecord.expiresAt)
        failure(
          409,
          "This approval expired before it was submitted. Review the proposal again.",
          { code: "review", proposal: p },
        );
      if (
        tokenRecord.workspaceId !== "x-canonical" ||
        tokenRecord.proposalId !== p.id ||
        tokenRecord.principal !== p.principal ||
        tokenRecord.targetPath !== p.targetPath ||
        tokenRecord.status !== p.status ||
        tokenRecord.content !== p.content
      )
        failure(
          409,
          "The proposal changed after it was reviewed. Nothing was written; review it again.",
          { code: "review", proposal: p },
        );
      if (p.status === "applied" || p.status === "rejected")
        failure(409, `Proposal already ${p.status}`, {
          code: "already-decided",
          proposal: p,
        });
      if (p.status !== "pending")
        failure(409, "This proposal needs a rebase before it can be approved.", {
          code: "conflict",
          proposal: p,
        });

      const existing = s.notes.find((n) => n.path === p.targetPath) ?? null;
      const changed =
        tokenRecord.expectedExists !== (existing !== null) ||
        (existing !== null && existing.revision !== tokenRecord.expectedRevision);
      if (changed) {
        p.status = "conflict";
        p.denial = null;
        write(s);
        failure(
          409,
          "The target changed or disappeared after review. Nothing was written; rebase and review the comparison again.",
          { code: "conflict", proposal: p },
        );
      }

      const before = existing?.revision ?? null;
      if (existing) {
        existing.content = existing.content.replace(/\n*$/, "\n") + p.content;
        existing.revision = revision();
        p.appliedRevision = existing.revision;
      } else {
        free(s, p.targetPath);
        parents(s, p.targetPath);
        const note = {
          path: p.targetPath,
          content: p.content,
          revision: revision(),
        };
        s.notes.push(note);
        p.appliedRevision = note.revision;
      }
      p.status = "applied";
      p.decidedAt = stamp();
      p.denial = null;
      addAudit(s, {
        principal: p.principal,
        action: existing ? "append" : "create",
        target: p.targetPath,
        sessionId: p.sessionId,
        grantId: null,
        outcome: "allowed",
        revisionBefore: before,
        revisionAfter: p.appliedRevision,
        detail: `Applied under single-use user approval for proposal ${p.id}; no persistent grant was created (demo).`,
      });
      record(s, `agent:${existing ? "append" : "write"}`);
      write(s);
      return {
        proposal: p,
        outcome: "applied",
        detail: `${existing ? "Appended to" : "Created"} ${p.targetPath} (demo).`,
      };
    },
    async rejectProposal(proposal: Proposal): Promise<Proposal> {
      const s = read();
      const p =
        s.review.proposals.find((x) => x.id === proposal.id) ??
        failure(404, "Proposal not found");
      if (p.status === "applied") failure(409, "An applied proposal cannot be rejected");
      p.status = "rejected";
      p.decidedAt = stamp();
      p.denial = null;
      for (const [token, record] of reviewTokens)
        if (record.proposalId === p.id) reviewTokens.delete(token);
      write(s);
      return p;
    },
    async rebaseProposal(proposal: Proposal): Promise<Proposal> {
      const s = read();
      const p =
        s.review.proposals.find((x) => x.id === proposal.id) ??
        failure(404, "Proposal not found");
      if (p.status === "applied" || p.status === "rejected")
        failure(409, `Proposal already ${p.status}`, {
          code: "already-decided",
          proposal: p,
        });
      const existing = s.notes.find((n) => n.path === p.targetPath) ?? null;
      if ((p.baseRevision !== null) !== (existing !== null)) {
        p.status = "conflict";
        p.denial = null;
        write(s);
        failure(
          409,
          p.baseRevision !== null
            ? "The target note no longer exists; rebasing an append would turn it into a create. Nothing was written."
            : "The target note now exists; rebasing a create would turn it into an append. Nothing was written.",
          { code: "conflict", proposal: p },
        );
      }
      p.baseRevision = existing?.revision ?? null;
      p.status = "pending";
      p.denial = null;
      // Rebase requires a fresh review even when the bytes are unchanged.
      for (const [token, record] of reviewTokens)
        if (record.proposalId === p.id) reviewTokens.delete(token);
      write(s);
      return p;
    },
    async grants(): Promise<Grant[]> {
      return read().review.grants;
    },
    async createGrant(input: {
      principal: string;
      scope: Grant["scope"];
      verbs: Verb[];
      note?: string;
    }): Promise<Grant> {
      if (!/^(user|agent:[a-z0-9-]+:[a-z0-9._-]+)$/.test(input.principal))
        failure(400, "principal must be `user` or `agent:<runtime>:<profile>`");
      const verbs = [...new Set(input.verbs)].filter((v) => VERBS.includes(v));
      if (!verbs.length) failure(400, "verbs must be a nonempty list");
      if (
        input.scope.workspaceId !== "x-canonical" ||
        (!input.scope.globs.length &&
          !input.scope.notePaths.length &&
          !input.scope.sessionId &&
          !input.scope.taskId)
      )
        failure(400, "A grant needs this workspace and a scope");
      const s = read();
      const scope: Grant["scope"] = {
        workspaceId: "x-canonical",
        globs: input.scope.globs,
        notePaths: input.scope.notePaths,
        sessionId: input.scope.sessionId || null,
        taskId: input.scope.taskId || null,
      };
      const grant: Grant = {
        id: revision(),
        principal: input.principal,
        scope,
        verbs,
        createdAt: stamp(),
        revokedAt: null,
        note: input.note ?? "",
      };
      s.review.grants.push(grant);
      addAudit(s, {
        principal: "user",
        action: "grant.create",
        target: input.principal,
        sessionId: scope.sessionId,
        grantId: grant.id,
        outcome: "allowed",
        revisionBefore: null,
        revisionAfter: null,
        detail: `${verbs.join(",")} on ${scope.taskId ? `task ${scope.taskId}` : scope.sessionId ? `session ${scope.sessionId}` : scope.notePaths.length ? scope.notePaths.join(", ") : scope.globs.join(", ")}`,
      });
      write(s);
      return grant;
    },
    async revokeGrant(grant: Grant): Promise<Grant> {
      const s = read();
      const g =
        s.review.grants.find((x) => x.id === grant.id) ??
        failure(404, "Grant not found");
      if (!g.revokedAt) {
        g.revokedAt = stamp();
        addAudit(s, {
          principal: "user",
          action: "grant.revoke",
          target: g.principal,
          sessionId: g.scope.sessionId,
          grantId: g.id,
          outcome: "allowed",
          revisionBefore: null,
          revisionAfter: null,
          detail: g.scope.taskId
            ? `task ${g.scope.taskId}`
            : g.scope.sessionId
              ? `session ${g.scope.sessionId}`
              : g.scope.notePaths.length
                ? g.scope.notePaths.join(", ")
                : g.scope.globs.join(", "),
        });
      }
      write(s);
      return g;
    },
    /**
     * Demo tiers live in memory beside the pins: the sample workspace is not a
     * real vault, so there is nothing for a tier to protect here. The shapes
     * match the server so the panel is exercised against the same contract.
     */
    async agentPolicy(): Promise<AgentPolicy> {
      return demoTierPolicy();
    },
    async setAgentDefaultTier(tier: ApprovalTier): Promise<AgentPolicy> {
      demoTier = tier;
      return demoTierPolicy();
    },
    async createTierRule(input: {
      principal?: string | null;
      scope?: TierRule["scope"];
      tier: ApprovalTier;
      grant?: boolean;
      note?: string;
    }): Promise<TierRule> {
      const order: Record<ApprovalTier, number> = {
        "read-only": 0,
        propose: 1,
        auto: 2,
      };
      if (order[input.tier] > order[demoTier] && input.grant !== true)
        failure(
          400,
          `${input.tier} widens the workspace default (${demoTier}). Only an explicit grant may widen: pass grant: true to record and log it.`,
          { code: "tier-widen-requires-grant" },
        );
      const rule: TierRule = {
        id: revision(),
        principal: input.principal ?? null,
        scope: {
          workspaceId: "x-canonical",
          globs: input.scope?.globs ?? [],
          notePaths: input.scope?.notePaths ?? [],
        },
        tier: input.tier,
        grant: order[input.tier] > order[demoTier],
        createdAt: stamp(),
        note: input.note ?? "",
        revokedAt: null,
      };
      demoTierRules.push(rule);
      return rule;
    },
    async revokeTierRule(rule: TierRule): Promise<TierRule> {
      const found = demoTierRules.find((candidate) => candidate.id === rule.id);
      if (!found) failure(404, "Tier rule not found");
      if (!found.revokedAt) found.revokedAt = stamp();
      return found;
    },
    async audit(limit = 50): Promise<AuditEntry[]> {
      return [...read().review.audit].slice(-limit).reverse();
    },
    async permission(
      principal: string,
      path: string,
      verb: Verb,
      sessionId?: string,
      taskId?: string,
    ): Promise<EffectivePermission> {
      const binding = validateInspection(
        principal,
        path,
        verb,
        sessionId,
        taskId,
      );
      return permission(
        read(),
        principal,
        path,
        verb,
        binding.sessionId,
        binding.taskId,
      );
    },

    /* Inference wiring is a server feature: the browser demo keeps no
     * credentials, route table or MCP connections and never reaches a
     * provider. Every screen method reports that honestly (501). */
    async credentials(): Promise<CredentialSummary[]> {
      return failure(
        501,
        "Providers are unavailable in the browser demo: credential storage lives on the server.",
      );
    },
    async createCredential(): Promise<CredentialSummary> {
      return failure(501, "Providers are unavailable in the browser demo.");
    },
    async updateCredential(): Promise<CredentialSummary> {
      return failure(501, "Providers are unavailable in the browser demo.");
    },
    async deleteCredential(): Promise<{ id: string }> {
      return failure(501, "Providers are unavailable in the browser demo.");
    },
    async credentialModels(): Promise<CredentialModelList> {
      return failure(501, "Model listings are unavailable in the browser demo.");
    },
    async refreshCredentialModels(): Promise<CredentialModelList> {
      return failure(501, "Model listings are unavailable in the browser demo.");
    },
    async startOpenAiPlan(): Promise<OpenAiPlanStart> {
      return failure(
        501,
        "Signing in with ChatGPT is unavailable in the browser demo; run the app against the server.",
      );
    },
    async routes(): Promise<Route[]> {
      return failure(
        501,
        "Routes are unavailable in the browser demo: the route table lives on the server.",
      );
    },
    async createRoute(): Promise<Route> {
      return failure(501, "Routes are unavailable in the browser demo.");
    },
    async updateRoute(): Promise<Route> {
      return failure(501, "Routes are unavailable in the browser demo.");
    },
    async deleteRoute(): Promise<{ id: string }> {
      return failure(501, "Routes are unavailable in the browser demo.");
    },
    async connections(): Promise<McpConnection[]> {
      return failure(
        501,
        "Connections are unavailable in the browser demo: MCP probing runs on the host.",
      );
    },
    async createConnection(): Promise<McpConnection> {
      return failure(501, "Connections are unavailable in the browser demo.");
    },
    async updateConnection(): Promise<McpConnection> {
      return failure(501, "Connections are unavailable in the browser demo.");
    },
    async deleteConnection(): Promise<{ id: string }> {
      return failure(501, "Connections are unavailable in the browser demo.");
    },
    async importHermesPreview(): Promise<HermesImportPreview> {
      return failure(
        501,
        "The Hermes import is unavailable in the browser demo: it parses config on the server.",
      );
    },
    async importHermesApply(): Promise<HermesImportApplyResult> {
      return failure(501, "The Hermes import is unavailable in the browser demo.");
    },
  };
}
