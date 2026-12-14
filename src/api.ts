import type {
  AgentConfig,
  AgentCreateRequest,
  AgentKeyStatus,
  AgentPolicy,
  AgentUpdateRequest,
  ApprovalTier,
  AuditEntry,
  AuthStatus,
  BacklinksResult,
  Calendar,
  CalendarCreateRequest,
  CalendarUpdateRequest,
  ChatSession,
  ChatSessionCreateRequest,
  ChatSessionDetail,
  ChatSessionUpdateRequest,
  ChatTurnResponse,
  CredentialCreateRequest,
  CredentialModelList,
  CredentialSummary,
  CredentialUpdateRequest,
  EffectivePermission,
  Entry,
  Event,
  EventCreateRequest,
  EventExceptionRequest,
  EventListOptions,
  EventType,
  EventTypeCreateRequest,
  EventSplitRequest,
  EventUpdateRequest,
  Grant,
  HermesImportApplyRequest,
  HermesImportApplyResult,
  HermesImportPreview,
  HistoryPurgePreview,
  HistoryPurgeResult,
  ImportCalendarRequest,
  ImportCalendarResult,
  McpConnection,
  McpConnectionCreateRequest,
  Note,
  NoteAliasEntry,
  NoteMetadata,
  OpenAiPlanStart,
  NoteSearchResult,
  Proposal,
  ProposalReview,
  ProposalStatus,
  RestorePreview,
  RecoveryPolicy,
  RecoveryStatus,
  Route,
  RouteCreateRequest,
  RouteUpdateRequest,
  SeriesSplitResult,
  SessionSummary,
  Snapshot,
  SnapshotFileMetadata,
  SourceId,
  SourceStatus,
  SyncResult,
  Task,
  TierRule,
  TrashItem,
  Verb,
  View,
  ViewCreateRequest,
  ViewUpdateRequest,
  ViewVersion,
  Workspace,
  WorkspaceExportResult,
  WorkspaceFile,
  WorkspaceFileContents,
  WorkspaceFileListOptions,
  WorkspaceFileMetadata,
  WorkspaceFilePage,
  WorkspaceImportResult,
  WorkspaceLinkSettings,
  WorkResult,
  Repository,
  CloneJob,
} from "../shared/types";
import { createDemoApi } from "./demo";
import { ApiError } from "./api-error";
import type { NoteType } from "../shared/note-types";
export { ApiError };
/**
 * Demo mode is retired as a shipped path: a build can no longer select sample
 * data (R20, 2026-12-09). `src/demo.ts` survives only as the in-memory API
 * double the tests import directly; nothing in the app reads VITE_DATA_MODE.
 */
export const isDemo = false;

async function handleJsonResponse<T>(response: Response): Promise<T> {
  const invalid = () =>
    new ApiError(
      response.status,
      "API unavailable or invalid response. Start the local API.",
    );
  if (
    !response.headers
      .get("Content-Type")
      ?.toLowerCase()
      .includes("application/json")
  )
    throw invalid();
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw invalid();
  }
  if (data === null || typeof data !== "object") throw invalid();
  if (!response.ok) {
    if (response.status === 401)
      window.dispatchEvent(new Event("agent-os-auth-required"));
    throw new ApiError(
      response.status,
      "error" in data && typeof data.error === "string"
        ? data.error
        : "Request failed",
      data,
    );
  }
  return data as T;
}

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handleJsonResponse<T>(response);
}

/**
 * The notes API keeps the canonical store as its default. Passing a
 * workspace id scopes one request to that registered workspace; omitting it
 * is byte-identical to the pre-workspace request.
 */
function scopedNotesPath(path: string, workspaceId?: string): string {
  if (workspaceId === undefined) return path;
  return (
    path +
    (path.includes("?") ? "&" : "?") +
    "workspace=" +
    encodeURIComponent(workspaceId)
  );
}

function scopedNotesBody<T extends Record<string, unknown>>(
  body: T,
  workspaceId?: string,
): T | (T & { workspace: string }) {
  return workspaceId === undefined ? body : { ...body, workspace: workspaceId };
}

/**
 * T8: starts the OpenAI plan OAuth flow. This one lives at top level (not
 * under /api): the start POST issues the SameSite=Lax handoff cookie that
 * the /oauth/openai/callback redirect later requires, and the two paths are
 * siblings by design. The response carries only the authorize URL — the
 * tokens never leave the server.
 */
async function openAiPlanRequest(
  path: string,
  body: unknown,
): Promise<Response> {
  return fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Byte endpoints are authenticated and never JSON-stringified: the response
 * body stays the exact file bytes, with metadata in response headers.
 */
async function binaryRequest(
  path: string,
  filePath: string,
): Promise<WorkspaceFileContents> {
  const response = await fetch("/api" + path);
  if (!response.ok) {
    if (response.status === 401)
      window.dispatchEvent(new Event("agent-os-auth-required"));
    let message = "Request failed";
    let data: unknown;
    try {
      data = await response.json();
      if (
        data &&
        typeof data === "object" &&
        "error" in data &&
        typeof (data as { error?: unknown }).error === "string"
      )
        message = (data as { error: string }).error;
    } catch {
      // The byte route may fail before producing JSON; keep the status.
    }
    throw new ApiError(response.status, message, data);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const header = (name: string) => response.headers.get(name) ?? "";
  const rawSize = header("x-agent-os-file-size");
  const declaredSize = rawSize ? Number(rawSize) : NaN;
  const rawLimit = header("x-agent-os-read-limit");
  const readLimit = rawLimit ? Number(rawLimit) : NaN;
  return {
    file: {
      path: filePath,
      kind: header("x-agent-os-file-kind") === "binary" ? "binary" : "text",
      revision: header("x-agent-os-file-revision"),
      size:
        Number.isSafeInteger(declaredSize) && declaredSize >= 0
          ? declaredSize
          : bytes.length,
      mediaType:
        header("x-agent-os-file-media-type") ||
        header("content-type").split(";")[0].trim() ||
        "application/octet-stream",
    },
    bytes,
    ...(Number.isSafeInteger(readLimit) && readLimit > 0 ? { readLimit } : {}),
  };
}
function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

export const httpApi = {
  entries: (workspaceId?: string) =>
    request<Entry[]>(scopedNotesPath("/files", workspaceId)),
  note: (path: string, workspaceId?: string) =>
    request<Note>(
      scopedNotesPath("/file?path=" + encodeURIComponent(path), workspaceId),
    ),
  noteMetadata: (path: string, workspaceId?: string) =>
    request<NoteMetadata>(
      scopedNotesPath(
        "/note/meta?path=" + encodeURIComponent(path),
        workspaceId,
      ),
    ),
  noteBounded: (path: string, maxBytes: number, workspaceId?: string) =>
    request<Note>(
      scopedNotesPath(
        "/file?path=" +
          encodeURIComponent(path) +
          "&maxBytes=" +
          String(maxBytes),
        workspaceId,
      ),
    ),
  getBacklinks: (path: string, workspaceId?: string) =>
    request<BacklinksResult>(
      scopedNotesPath(
        "/backlinks?path=" + encodeURIComponent(path),
        workspaceId,
      ),
    ),
  /**
   * Every note's declared frontmatter aliases, for alias-aware link
   * resolution. Only notes that declare one are returned.
   */
  noteAliases: (workspaceId?: string) =>
    request<NoteAliasEntry[]>(
      scopedNotesPath("/note/aliases", workspaceId),
    ),
  create: (path: string, content = "", workspaceId?: string, type?: NoteType) =>
    request<Note>(
      "/files",
      "POST",
      scopedNotesBody(
        { path, content, ...(type === undefined ? {} : { type }) },
        workspaceId,
      ),
    ),
  /**
   * Pinned property keys for one note — UI state in the sidecar, never in the
   * file (spec §5.5, Q2). The server stores them beside the vault.
   */
  pinned: (path: string, workspaceId?: string) =>
    request<string[]>(
      scopedNotesPath(
        "/note/pinned?path=" + encodeURIComponent(path),
        workspaceId,
      ),
    ),
  setPinned: (path: string, keys: string[], workspaceId?: string) =>
    request<string[]>(
      "/note/pinned",
      "PUT",
      scopedNotesBody({ path, keys }, workspaceId),
    ),
  folder: (path: string, workspaceId?: string) =>
    request<Entry>("/folders", "POST", scopedNotesBody({ path }, workspaceId)),
  save: (note: Note, content: string, workspaceId?: string) =>
    request<Note>(
      "/file",
      "PUT",
      scopedNotesBody(
        {
          path: note.path,
          revision: note.revision,
          content,
        },
        workspaceId,
      ),
    ),
  rename: (note: Note, to: string, workspaceId?: string) =>
    request<Note>(
      "/rename",
      "POST",
      scopedNotesBody(
        {
          path: note.path,
          revision: note.revision,
          to,
        },
        workspaceId,
      ),
    ),
  trash: (note: Note) =>
    request<TrashItem>("/trash", "POST", {
      path: note.path,
      revision: note.revision,
    }),
  trashList: () => request<TrashItem[]>("/trash"),
  /** Routes by trash-record kind: file records restore as notes, chat-session records restore into the chat store. */
  restore: (id: string, to?: string) =>
    request<Note | ChatSession>("/restore", "POST", { id, to }),
  tasks: () => request<Task[]>("/tasks"),
  createTask: (title: string, brief: string) =>
    request<Task>("/tasks", "POST", { title, brief }),
  updateTask: (task: Task, changes: Partial<Task>) =>
    request<Task>("/tasks/" + task.id, "PATCH", {
      ...changes,
      revision: task.revision,
    }),
  simulate: (task: Task) =>
    request<WorkResult>("/tasks/" + task.id + "/simulate", "POST", {
      revision: task.revision,
    }),

  /* ---------------------------------------------------------------- *
   * Calendar surface (calendar plan Task 1): calendar and event CRUD,
   * plus the single task due-date write path.
   * ---------------------------------------------------------------- */
  listCalendars: () => request<Calendar[]>("/calendars"),
  createCalendar: (input: CalendarCreateRequest) =>
    request<Calendar>("/calendars", "POST", input),
  /**
   * ICS import (calendar plan Task 6): a file's text or a feed URL becomes
   * (or refreshes) a read-only snapshot calendar; the answer carries the
   * created/updated/skipped row counts beside the calendar row.
   */
  importCalendar: (input: ImportCalendarRequest) =>
    request<ImportCalendarResult>("/calendars/import", "POST", input),
  updateCalendar: (calendar: Calendar, changes: CalendarUpdateRequest) =>
    request<Calendar>(
      "/calendars/" + encodeURIComponent(calendar.id),
      "PATCH",
      { ...changes, revision: calendar.revision },
    ),
  deleteCalendar: (calendar: Calendar) =>
    request<{ id: string }>(
      "/calendars/" + encodeURIComponent(calendar.id),
      "DELETE",
      { revision: calendar.revision },
    ),
  listEvents: (options: EventListOptions = {}) => {
    const query = new URLSearchParams();
    if (options.from !== undefined) query.set("from", options.from);
    if (options.to !== undefined) query.set("to", options.to);
    if (options.calendar !== undefined) query.set("calendar", options.calendar);
    if (options.type !== undefined) query.set("type", options.type);
    if (options.q !== undefined) query.set("q", options.q);
    const suffix = query.toString();
    return request<Event[]>("/events" + (suffix ? "?" + suffix : ""));
  },
  getEvent: (id: string) =>
    request<Event>("/events/" + encodeURIComponent(id)),
  createEvent: (input: EventCreateRequest) =>
    request<Event>("/events", "POST", input),
  updateEvent: (event: Event, changes: EventUpdateRequest) =>
    request<Event>("/events/" + encodeURIComponent(event.id), "PATCH", {
      ...changes,
      revision: event.revision,
    }),
  deleteEvent: (event: Event) =>
    request<{ id: string }>(
      "/events/" + encodeURIComponent(event.id),
      "DELETE",
      { revision: event.revision },
    ),
  /**
   * Series edits (calendar plan Task 8): "this event" excepts one
   * occurrence into a RECURRENCE-ID row on the master's UID; "this and
   * future" splits the series, answering the closed master and the new
   * tail (fresh UID, old-series UNTIL boundary). Both carry the master's
   * revision token.
   */
  createException: (event: Event, input: EventExceptionRequest) =>
    request<Event>(
      "/events/" + encodeURIComponent(event.id) + "/exception",
      "POST",
      { ...input, revision: event.revision },
    ),
  splitSeries: (event: Event, input: EventSplitRequest) =>
    request<SeriesSplitResult>(
      "/events/" + encodeURIComponent(event.id) + "/split",
      "POST",
      { ...input, revision: event.revision },
    ),
  /**
   * The one due-date write path (calendar plan Tasks 1 and 10). Setting,
   * moving or clearing a task's due date also upserts that task's one
   * generated row in the system Deadlines calendar server-side; the answer
   * is the fresh task row, and the calendar's next range fetch shows the
   * moved row. There is no second write: deadline rows are never created,
   * moved or deleted as events.
   */
  setTaskDue: (task: Task, dueAt: string | null, dueAllDay: boolean) =>
    request<Task>("/tasks/" + task.id + "/due", "POST", {
      dueAt,
      dueAllDay,
      revision: task.revision,
    }),

  /* ---------------------------------------------------------------- *
   * Event types (calendar plan Task 5): the stored type vocabulary.
   * The six built-ins seed on first list; delete is the one destructive
   * write and carries the row's revision — a stale or missing token answers
   * 409 without deleting.
   * ---------------------------------------------------------------- */
  listEventTypes: () => request<EventType[]>("/event-types"),
  createEventType: (input: EventTypeCreateRequest) =>
    request<EventType>("/event-types", "POST", input),
  deleteEventType: (type: EventType) =>
    request<{ id: string }>(
      "/event-types/" + encodeURIComponent(type.id),
      "DELETE",
      { revision: type.revision },
    ),

  /* ---------------------------------------------------------------- *
   * Saved views (calendar plan Task 4): named configurations of the
   * calendar renderer with append-only versions. The view's current
   * `version` is the mutation gate — PATCH/DELETE carry it, a stale one
   * answers 409 — and a restore is an ordinary update with an older
   * snapshot's values, which appends the next version.
   * ---------------------------------------------------------------- */
  listViews: () => request<View[]>("/views"),
  createView: (input: ViewCreateRequest) =>
    request<View>("/views", "POST", input),
  updateView: (view: View, changes: ViewUpdateRequest) =>
    request<View>("/views/" + encodeURIComponent(view.id), "PATCH", {
      ...changes,
      version: view.version,
    }),
  deleteView: (view: View) =>
    request<{ id: string }>(
      "/views/" + encodeURIComponent(view.id),
      "DELETE",
      { version: view.version },
    ),
  listViewVersions: (view: View) =>
    request<ViewVersion[]>(
      "/views/" + encodeURIComponent(view.id) + "/versions",
    ),

  workspace: (workspaceId?: string) =>
    request<Workspace & { dailyPath: string }>(
      scopedNotesPath("/workspace", workspaceId),
    ),
  linkSettings: (workspaceId?: string) =>
    request<WorkspaceLinkSettings>(
      workspaceId === undefined
        ? "/workspace/links"
        : "/workspaces/" + encodeURIComponent(workspaceId) + "/links",
    ),
  workspaces: () => request<Workspace[]>("/workspaces"),
  /**
   * Bring a folder into a workspace through the transfer engine (byte-exact
   * copy, preflighted, refusals listed). Import/export is the only place
   * Obsidian and this app meet, so both answer with what they wrote and what
   * they refused rather than throwing on the first conflict.
   */
  importWorkspace: (workspaceId: string, path: string) =>
    request<WorkspaceImportResult>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/import",
      "POST",
      { path },
    ),
  exportWorkspace: (workspaceId: string, path: string) =>
    request<WorkspaceExportResult>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/export",
      "POST",
      { path },
    ),
  registerWorkspace: (input: { path: string; name?: string; id?: string }) =>
    request<Workspace>("/workspaces", "POST", input),
  repositories: (workspaceId: string) =>
    request<Repository[]>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/repositories",
    ),
  registerRepository: (workspaceId: string, path: string) =>
    request<Repository>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/repositories",
      "POST",
      { path },
    ),
  startClone: (workspaceId: string, path: string, url: string) =>
    request<CloneJob>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/clones",
      "POST",
      { path, url },
    ),
  cloneJob: (id: string) =>
    request<CloneJob>("/clones/" + encodeURIComponent(id)),
  cancelClone: (id: string) =>
    request<CloneJob>(
      "/clones/" + encodeURIComponent(id) + "/cancel",
      "POST",
      {},
    ),
  retryClone: (id: string) =>
    request<CloneJob>(
      "/clones/" + encodeURIComponent(id) + "/retry",
      "POST",
      {},
    ),
  files: (workspaceId: string) =>
    request<WorkspaceFile[]>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/files",
    ),
  filesPage: (workspaceId: string, options: WorkspaceFileListOptions = {}) => {
    const query = new URLSearchParams();
    if (options.cursor !== undefined) query.set("cursor", options.cursor);
    if (options.limit !== undefined) query.set("limit", String(options.limit));
    const suffix = query.toString();
    return request<WorkspaceFilePage>(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/files/page" +
        (suffix ? "?" + suffix : ""),
    );
  },
  file: (workspaceId: string, path: string) =>
    binaryRequest(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/file?path=" +
        encodeURIComponent(path),
      path,
    ),
  fileMetadata: (workspaceId: string, path: string) =>
    request<WorkspaceFileMetadata>(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/file/meta?path=" +
        encodeURIComponent(path),
    ),
  fileBounded: (workspaceId: string, path: string, maxBytes: number) =>
    binaryRequest(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/file?path=" +
        encodeURIComponent(path) +
        "&maxBytes=" +
        String(maxBytes),
      path,
    ),
  createWorkspaceFile: (workspaceId: string, path: string, bytes: Uint8Array) =>
    request<WorkspaceFile>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/files",
      "POST",
      { path, content: base64FromBytes(bytes), encoding: "base64" },
    ),
  saveWorkspaceFile: (
    workspaceId: string,
    path: string,
    revision: string,
    bytes: Uint8Array,
  ) =>
    request<WorkspaceFile>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/file",
      "PUT",
      {
        path,
        revision,
        content: base64FromBytes(bytes),
        encoding: "base64",
      },
    ),
  snapshots: (workspaceId: string, path?: string) =>
    request<Snapshot[]>(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/snapshots" +
        (path ? "?path=" + encodeURIComponent(path) : ""),
    ),
  createSnapshot: (
    workspaceId: string,
    input: { cause: string; label?: string | null; actor?: string },
  ) =>
    request<Snapshot>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/snapshots",
      "POST",
      input,
    ),
  snapshotFile: (workspaceId: string, snapshotId: string, path: string) =>
    binaryRequest(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/snapshots/" +
        encodeURIComponent(snapshotId) +
        "/file?path=" +
        encodeURIComponent(path),
      path,
    ),
  snapshotFileMetadata: (
    workspaceId: string,
    snapshotId: string,
    path: string,
  ) =>
    request<SnapshotFileMetadata>(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/snapshots/" +
        encodeURIComponent(snapshotId) +
        "/file/meta?path=" +
        encodeURIComponent(path),
    ),
  snapshotFileBounded: (
    workspaceId: string,
    snapshotId: string,
    path: string,
    maxBytes: number,
  ) =>
    binaryRequest(
      "/workspaces/" +
        encodeURIComponent(workspaceId) +
        "/snapshots/" +
        encodeURIComponent(snapshotId) +
        "/file?path=" +
        encodeURIComponent(path) +
        "&maxBytes=" +
        String(maxBytes),
      path,
    ),
  restorePreview: (workspaceId: string, snapshotId: string, path?: string) =>
    request<RestorePreview>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/restore-preview",
      "POST",
      { snapshotId, ...(path === undefined ? {} : { path }) },
    ),
  applyRestore: (
    workspaceId: string,
    token: string,
    confirmWorkspace = false,
  ) =>
    request<Snapshot>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/restore",
      "POST",
      { token, confirmWorkspace },
    ),
  purgePreview: (workspaceId: string) =>
    request<HistoryPurgePreview>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/purge-preview",
      "POST",
      {},
    ),
  purgeHistory: (workspaceId: string, token: string, confirm = false) =>
    request<HistoryPurgeResult>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/purge",
      "POST",
      { token, confirm },
    ),
  recoveryStatus: (workspaceId: string) =>
    request<RecoveryStatus>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/recovery",
    ),
  recoveryPolicy: (workspaceId: string) =>
    request<RecoveryPolicy>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/recovery/policy",
    ),
  updateRecoveryPolicy: (
    workspaceId: string,
    includes: string[],
    acknowledge = true,
  ) =>
    request<RecoveryPolicy>(
      "/workspaces/" + encodeURIComponent(workspaceId) + "/recovery/policy",
      "PUT",
      { includes, acknowledge },
    ),
  authStatus: () => request<AuthStatus>("/session"),
  login: (password: string) =>
    request<AuthStatus>("/login", "POST", { password }),
  logout: () => request<AuthStatus>("/logout", "POST", {}),
  search: (query: string, workspaceId?: string) =>
    request<{ path: string; line: number; snippet: string }[]>(
      scopedNotesPath("/search?q=" + encodeURIComponent(query), workspaceId),
    ),
  searchNotes: (
    query: string,
    options: { limit?: number } = {},
    workspaceId?: string,
  ) => {
    const queryString = new URLSearchParams({ q: query });
    if (options.limit !== undefined)
      queryString.set("limit", String(options.limit));
    return request<NoteSearchResult>(
      scopedNotesPath("/search/notes?" + queryString.toString(), workspaceId),
    );
  },
  daily: (workspaceId?: string) =>
    request<Note>("/daily", "POST", scopedNotesBody({}, workspaceId)),

  agents: () => request<AgentConfig[]>("/agents"),

  /* ---------------------------------------------------------------- *
   * Inference wiring: credentials, routes, connections and the Hermes
   * import (agent-wiring plan T3/T6/T7/T9). Secrets are never returned
   * by any endpoint — set/unset and a last-four marker only.
   * ---------------------------------------------------------------- */
  credentials: () => request<CredentialSummary[]>("/credentials"),
  createCredential: (input: CredentialCreateRequest) =>
    request<CredentialSummary>("/credentials", "POST", input),
  updateCredential: (id: string, changes: CredentialUpdateRequest) =>
    request<CredentialSummary>(
      "/credentials/" + encodeURIComponent(id),
      "PATCH",
      changes,
    ),
  deleteCredential: (id: string) =>
    request<{ id: string }>("/credentials/" + encodeURIComponent(id), "DELETE"),
  /** Cached /v1/models for the picker; supportsListing false keeps it free-text. */
  credentialModels: (id: string) =>
    request<CredentialModelList>(
      "/credentials/" + encodeURIComponent(id) + "/models",
    ),
  refreshCredentialModels: (id: string) =>
    request<CredentialModelList>(
      "/credentials/" + encodeURIComponent(id) + "/models",
      "POST",
      {},
    ),
  /**
   * T8: OpenAI plan credential — begin "Sign in with ChatGPT" for this
   * label. Returns the OpenAI authorize URL to navigate to.
   */
  startOpenAiPlan: (label: string) =>
    openAiPlanRequest("/oauth/openai/start", { label }).then((response) =>
      handleJsonResponse<OpenAiPlanStart>(response),
    ),
  routes: () => request<Route[]>("/routes"),
  createRoute: (input: RouteCreateRequest) =>
    request<Route>("/routes", "POST", input),
  updateRoute: (id: string, changes: RouteUpdateRequest) =>
    request<Route>("/routes/" + encodeURIComponent(id), "PATCH", changes),
  deleteRoute: (id: string) =>
    request<{ id: string }>("/routes/" + encodeURIComponent(id), "DELETE"),
  connections: () => request<McpConnection[]>("/connections"),
  createConnection: (input: McpConnectionCreateRequest) =>
    request<McpConnection>("/connections", "POST", input),
  /** A token update rides createCredential/updateCredential, never the row. */
  updateConnection: (
    id: string,
    changes: Partial<McpConnectionCreateRequest>,
  ) =>
    request<McpConnection>(
      "/connections/" + encodeURIComponent(id),
      "PATCH",
      changes,
    ),
  deleteConnection: (id: string) =>
    request<{ id: string }>("/connections/" + encodeURIComponent(id), "DELETE"),
  /** Preview only; nothing is written until importHermesApply names items. */
  importHermesPreview: (config: string) =>
    request<HermesImportPreview>("/import/hermes/preview", "POST", { config }),
  importHermesApply: (input: HermesImportApplyRequest) =>
    request<HermesImportApplyResult>("/import/hermes/apply", "POST", input),

  createAgent: (input: AgentCreateRequest) =>
    request<AgentConfig>("/agents", "POST", input),
  updateAgent: (id: string, changes: AgentUpdateRequest) =>
    request<AgentConfig>("/agents/" + encodeURIComponent(id), "PATCH", changes),
  /** Sessions bound to the agent block deletion unless `force` (?force=1). */
  deleteAgent: (id: string, force = false) =>
    request<{ id: string }>(
      "/agents/" + encodeURIComponent(id) + (force ? "?force=1" : ""),
      "DELETE",
    ),
  /** Credential presence only: set/unset booleans, values are never reported. */
  agentKeys: () => request<AgentKeyStatus[]>("/agents/keys"),

  chatSessions: () => request<ChatSession[]>("/chat/sessions"),
  createChatSession: (input: ChatSessionCreateRequest) =>
    request<ChatSession>("/chat/sessions", "POST", input),
  chatSession: (id: string) =>
    request<ChatSessionDetail>("/chat/sessions/" + encodeURIComponent(id)),
  updateChatSession: (id: string, changes: ChatSessionUpdateRequest) =>
    request<ChatSession>(
      "/chat/sessions/" + encodeURIComponent(id),
      "PATCH",
      changes,
    ),
  deleteChatSession: (id: string) =>
    request<{ id: string }>(
      "/chat/sessions/" + encodeURIComponent(id),
      "DELETE",
    ),
  /**
   * One turn: `{ message, clientTurnId }` in, the persisted user/assistant
   * pair out. `clientTurnId` is generated client-side (crypto.randomUUID())
   * when omitted; pass a stable id so a retry replays instead of re-running.
   * An outcome-unknown turn (intent stored, no reply) is never re-dispatched:
   * every repeat returns the typed `turn-outcome-unknown` error, and `resume`
   * is wire-compatibility only (it never re-dispatches).
   */
  createChatTurn: (
    sessionId: string,
    message: string,
    clientTurnId: string = crypto.randomUUID(),
    options: { resume?: boolean } = {},
  ) =>
    request<ChatTurnResponse>(
      "/chat/sessions/" + encodeURIComponent(sessionId) + "/turns",
      "POST",
      {
        message,
        clientTurnId,
        ...(options.resume === true ? { resume: true } : {}),
      },
    ),

  sources: () => request<SourceStatus[]>("/sources"),
  sync: (source: SourceId | "all" = "all") =>
    request<SyncResult[]>("/sync", "POST", { source }),
  sessions: (source?: SourceId) =>
    request<SessionSummary[]>(
      "/sessions" + (source ? "?source=" + encodeURIComponent(source) : ""),
    ),
  session: (id: string) =>
    request<{ session: SessionSummary; proposal: Proposal | null }>(
      "/sessions/" + encodeURIComponent(id),
    ),

  proposals: (status?: ProposalStatus) =>
    request<Proposal[]>(
      "/proposals" + (status ? "?status=" + encodeURIComponent(status) : ""),
    ),
  /** Fresh comparison plus a short-lived, single-use approval token. */
  reviewProposal: (id: string) =>
    request<ProposalReview>(
      "/proposals/" + encodeURIComponent(id) + "/review",
      "POST",
      {},
    ),
  /** Apply exactly the reviewed proposal; a token is never reusable. */
  approveProposal: (id: string, reviewToken: string) =>
    request<{ proposal: Proposal; outcome: string; detail: string }>(
      "/proposals/" + encodeURIComponent(id) + "/approve",
      "POST",
      { reviewToken },
    ),
  rejectProposal: (proposal: Proposal) =>
    request<Proposal>("/proposals/" + proposal.id + "/reject", "POST", {}),
  rebaseProposal: (proposal: Proposal) =>
    request<Proposal>("/proposals/" + proposal.id + "/rebase", "POST", {}),

  grants: () => request<Grant[]>("/grants"),
  createGrant: (input: GrantInput) => request<Grant>("/grants", "POST", input),
  revokeGrant: (grant: Grant) =>
    request<Grant>("/grants/" + grant.id + "/revoke", "POST", {}),

  /** The workspace's agent-write tiers: one default plus narrowing rules. */
  agentPolicy: () => request<AgentPolicy>("/agent-policy"),
  setAgentDefaultTier: (tier: ApprovalTier) =>
    request<AgentPolicy>("/agent-policy", "PUT", { defaultTier: tier }),
  /** A rule that widens the default is refused unless `grant: true` rides along. */
  createTierRule: (input: TierRuleInput) =>
    request<TierRule>("/agent-policy/rules", "POST", input),
  revokeTierRule: (rule: TierRule) =>
    request<TierRule>(
      "/agent-policy/rules/" + rule.id + "/revoke",
      "POST",
      {},
    ),
  audit: (limit = 50) => request<AuditEntry[]>("/audit?limit=" + limit),
  permission: (
    principal: string,
    path: string,
    verb: Verb,
    sessionId?: string,
    taskId?: string,
  ) =>
    request<EffectivePermission>(
      "/permissions?" +
        new URLSearchParams({
          principal,
          path,
          verb,
          ...(sessionId ? { sessionId } : {}),
          ...(taskId ? { taskId } : {}),
        }),
    ),
};

export type GrantInput = {
  principal: string;
  scope: {
    workspaceId: string;
    globs: string[];
    notePaths: string[];
    sessionId: string | null;
    taskId: string | null;
  };
  verbs: Verb[];
  note?: string;
};

/** A tier rule as the panel files it; `grant` opts in to a widening. */
export type TierRuleInput = {
  /** null or omitted means every agent. */
  principal?: string | null;
  scope?: {
    workspaceId: string;
    globs: string[];
    notePaths: string[];
  };
  tier: ApprovalTier;
  /** Required when `tier` is broader than the workspace default. */
  grant?: boolean;
  note?: string;
};

// Resolve browser storage inside operations so blocked storage becomes a visible UI error.
export const api: typeof httpApi = isDemo
  ? createDemoApi({
      getItem: (key) => globalThis.localStorage.getItem(key),
      setItem: (key, value) => globalThis.localStorage.setItem(key, value),
    })
  : httpApi;
