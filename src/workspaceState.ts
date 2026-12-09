/**
 * Per-workspace UI state. One JSON document in browser storage maps workspace
 * id -> the small surface preferences that should survive a reload for that
 * workspace (the Notes document-column / full-width choice). Unknown or
 * blocked storage degrades to an in-memory map — the toggle still works for
 * the session, it just cannot survive a reload.
 *
 * This is the app's workspace state JSON: a single key, read and written whole,
 * with per-workspace entries. Nothing here is server state.
 */

export type WorkspaceUiState = {
  /** Notes document column: true stretches the document across the pane. */
  noteFullWidth?: boolean;
};

const STORAGE_KEY = "***";

type WorkspaceStateDocument = Record<string, WorkspaceUiState>;

/** Session fallback when localStorage is unavailable (blocked storage). */
const memory = new Map<string, WorkspaceUiState>();
let storageBlocked = false;

function readDocument(): WorkspaceStateDocument {
  const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
  if (!raw) return {};
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const document: WorkspaceStateDocument = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      document[key] = value as WorkspaceUiState;
    }
  }
  return document;
}

function writeDocument(document: WorkspaceStateDocument): void {
  globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(document));
}

function keyFor(workspaceId: string | null | undefined): string {
  return workspaceId ? workspaceId : "default";
}

export function readWorkspaceState(
  workspaceId: string | null | undefined,
): WorkspaceUiState {
  const key = keyFor(workspaceId);
  if (storageBlocked) return { ...memory.get(key) };
  try {
    return { ...(readDocument()[key] ?? {}) };
  } catch {
    storageBlocked = true;
    return { ...memory.get(key) };
  }
}

export function writeWorkspaceState(
  workspaceId: string | null | undefined,
  patch: Partial<WorkspaceUiState>,
): WorkspaceUiState {
  const key = keyFor(workspaceId);
  const next = { ...readWorkspaceState(key), ...patch };
  memory.set(key, next);
  if (!storageBlocked) {
    try {
      const document = readDocument();
      document[key] = next;
      writeDocument(document);
    } catch {
      storageBlocked = true;
    }
  }
  return next;
}
