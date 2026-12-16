import { createPortal } from "react-dom";
import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  MoreHorizontal,
  Plus,
  File as FileIcon,
  FileText,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import type {
  Entry,
  Note,
  NoteAliasEntry,
  NoteSearchResult,
  NoteSearchWarning,
  Snapshot,
  TrashItem,
  WorkspaceFile,
  WorkspaceFileContents,
  WorkspaceFileMetadata,
  WorkspaceFileWarning,
  WorkspaceLinkSettings,
} from "../../../shared/types";
import { aliasIndex, type NoteAliasMap } from "../../../shared/notes/links";
import { api, isDemo } from "../../client/api";
import {
  isSafeNotePath,
  readLocation,
  useNotesRailHost,
  useNotesTabsHost,
  usePageStripHost,
  writeLocation,
} from "../../app/navigation";
import { FileHistory } from "./FileHistory";
import {
  emptyNoteNavHistory,
  installNoteNavKeys,
  noteNavBack,
  noteNavForward,
  recordNoteOpen,
  type NoteNavHistory,
} from "../notes/navHistory";
import NoteEditor from "../notes/NoteEditor";
import PageIdentity from "../notes/PageIdentity";
import { SessionsList } from "../chat/SessionsList";
import PageTabs from "../tabs/PageTabs";
import NewPageChooser from "../tabs/NewPageChooser";
import {
  initialTabState,
  tabReducer,
  type TabAction,
  type TabState,
} from "../tabs/tabState";
import PropertiesInspector from "../notes/PropertiesInspector";
import PinnedProperties from "../notes/PinnedProperties";
import MentionsPanel from "../notes/MentionsPanel";
import { collectFrontmatterKeys, parseProps } from "../notes/properties";
import {
  MAX_PINNED_KEYS,
  normalizePinnedKeys,
} from "../../../shared/notes/pins";
import type { NoteType } from "../../../shared/notes/note-types";
import { deriveCreatePath } from "../notes/wikilinkComplete";
import {
  NotePreview,
  resolveObsidianNote,
  resolveObsidianNotePath,
} from "../notes/NotePreview";
import { ConfirmDialog } from "../ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";
import "./x-workspace.css";

type TreeNode = {
  path: string;
  name: string;
  kind: "file" | "folder";
  fileKind?: "note" | "text" | "binary";
  children: TreeNode[];
};

type SearchHit = { path: string; line: number; snippet: string };

type ConfirmState = { kind: "trash"; note: Note };

/**
 * One note's save state. It is keyed by path so a conflict on one note can
 * never freeze another note's debounce or paint a stale footer: the shell
 * only ever shows the state belonging to the note it is displaying.
 */
type NoteSaveState = {
  phase: "idle" | "saving" | "conflict";
  /** When this note last landed on disk in this mount; the footer's clock. */
  savedAt: Date | null;
  /** The last failed write's message (never a 409 — that has its own banner). */
  error: string;
  /** The submitted draft a 409 refused; non-null while the banner is open. */
  conflict: string | null;
};

function cleanSaveState(): NoteSaveState {
  return { phase: "idle", savedAt: null, error: "", conflict: null };
}

type GeneralFile = {
  file: WorkspaceFile;
  /** Workspace that owns these bytes; never inferred from the current list. */
  workspaceId: string;
  bytes: Uint8Array;
  /** Decoded UTF-8 text for editable text files; null for binaries/active files. */
  text: string | null;
  tooLarge: boolean;
  /** Authoritative size/limit behind a too-large state, when the server reported it. */
  limit: { size: number | null; limit: number } | null;
  /** Active formats, binaries, and unloaded metadata stay download-only. */
  downloadOnly: boolean;
  /** True only when bytes were actually read (or written) for this file. */
  bytesLoaded: boolean;
  /** Uniform source newline style, or mixed (mixed is not editable). */
  newline: "lf" | "crlf" | "mixed";
  /** Human-readable reason ordinary text editing is unavailable. */
  editBlocked: string | null;
};

/** Classification facts shared by listing entries, metadata and read headers. */
type FileFacts = {
  path: string;
  kind: "text" | "binary";
  size: number;
  mediaType: string;
  revision?: string | null;
};

const MARKDOWN_PATH = /\.(md|markdown)$/i;
const MAX_TEXT_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** Public note-read ceiling; larger notes open only through the byte API. */
const NOTE_READ_MAX_UI = 8 * 1024 * 1024;
/** Bounded first page of the ordinary-file listing; more loads on request. */
const FILE_PAGE_SIZE = 200;
/** Bounded cache of note paths whose frontmatter keys the panel can suggest. */
const PROPERTY_KEY_CACHE_MAX = 100;
const SAFE_IMAGE_MEDIA = /^image\/(png|jpe?g|gif|webp|avif)$/i;
const ACTIVE_MEDIA =
  /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|application\/xml|text\/xml|text\/javascript|application\/javascript|application\/pdf)$/i;
const ACTIVE_EXTENSION = /\.(html?|xhtml|svg|xml|xsl|xslt|m?js|cjs|pdf)$/i;
const PHONE_QUERY = "(max-width: 760px)";

/** Mirrors the CSS single-pane breakpoint (the same hook TaskBoard uses). */
function usePhoneLayout() {
  const [phone, setPhone] = useState(
    () =>
      typeof window !== "undefined" &&
      !!window.matchMedia?.(PHONE_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const media = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return phone;
}

function isNotePath(path: string): boolean {
  return MARKDOWN_PATH.test(path);
}

function isActiveFormat(file: FileFacts): boolean {
  return ACTIVE_EXTENSION.test(file.path) || ACTIVE_MEDIA.test(file.mediaType);
}

function isSafeImage(file: FileFacts): boolean {
  return (
    file.kind === "binary" &&
    SAFE_IMAGE_MEDIA.test(file.mediaType) &&
    !isActiveFormat(file) &&
    file.size <= MAX_IMAGE_BYTES
  );
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * How long the editor waits after the last keystroke before writing. Long
 * enough that ordinary typing is one write, short enough that a glance away
 * from the page loses nothing.
 */
const NOTE_SAVE_DEBOUNCE_MS = 600;

/** `12:04` — the footer's saved clock, local time, no locale surprises. */
function savedClock(when: Date): string {
  return `${String(when.getHours()).padStart(2, "0")}:${String(
    when.getMinutes(),
  ).padStart(2, "0")}`;
}

function errorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object") {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return status;
  }
  return undefined;
}

/** Only the server's 413 envelope carries an authoritative size and limit. */
function tooLargeDetail(
  error: unknown,
  fallbackLimit: number,
): { size: number | null; limit: number } | null {
  if (errorStatus(error) !== 413) return null;
  const data = (error as { data?: unknown }).data;
  const record =
    data && typeof data === "object"
      ? (data as { size?: unknown; limit?: unknown })
      : {};
  return {
    size:
      typeof record.size === "number" && Number.isFinite(record.size)
        ? record.size
        : null,
    limit:
      typeof record.limit === "number" &&
      Number.isFinite(record.limit) &&
      record.limit > 0
        ? record.limit
        : fallbackLimit,
  };
}

const FILE_WARNING_LABEL: Record<WorkspaceFileWarning["reason"], string> = {
  unreadable: "could not be read",
  unstable: "changed while it was listed",
  "revision-deferred": "is too large for a complete revision hash",
  "classification-sampled": "was classified from a sample",
};

function fileWarningLabel(reason: WorkspaceFileWarning["reason"]): string {
  return FILE_WARNING_LABEL[reason] ?? "could not be listed completely";
}

const SEARCH_WARNING_LABEL: Record<NoteSearchWarning["reason"], string> = {
  "too-large": "too large to scan",
  unreadable: "unreadable",
  "scan-budget": "skipped at the file scan bound",
  "file-budget": "skipped at the byte budget",
};

function searchWarningLabel(reason: NoteSearchWarning["reason"]): string {
  return SEARCH_WARNING_LABEL[reason] ?? "not checked";
}

function linkModeLabel(settings: WorkspaceLinkSettings): string {
  const style = settings.useMarkdownLinks ? "Markdown links" : "wikilinks";
  const format =
    settings.newLinkFormat === "relative"
      ? "source-relative"
      : settings.newLinkFormat === "absolute"
        ? "vault-root"
        : "shortest unique";
  return `${format} ${style}`;
}

function newlineStyle(text: string): "lf" | "crlf" | "mixed" {
  const crlf = text.match(/\r\n/g)?.length ?? 0;
  const lf = text.match(/\n/g)?.length ?? 0;
  const loneCr = text.match(/\r(?!\n)/g)?.length ?? 0;
  if (loneCr > 0 || (crlf > 0 && lf > crlf)) return "mixed";
  return crlf > 0 ? "crlf" : "lf";
}

/**
 * Decode ordinary text without destroying a leading BOM. `ignoreBOM: true`
 * keeps U+FEFF in the string, so TextEncoder reproduces the original EF BB BF
 * bytes on save instead of silently dropping them.
 */
function decodeEditableText(
  bytes: Uint8Array,
): { text: string; newline: "lf" | "crlf" | "mixed" } | null {
  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return { text, newline: newlineStyle(text) };
  } catch {
    return null;
  }
}

/** Reapply the source newline convention after textarea LF normalization. */
function encodeEditableText(
  text: string,
  newline: "lf" | "crlf" | "mixed",
): Uint8Array {
  const normalized = text.replace(/\r\n?/g, "\n");
  const restored =
    newline === "crlf" ? normalized.replace(/\n/g, "\r\n") : normalized;
  return new TextEncoder().encode(restored);
}

function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

/** The page title: the note's file name without its Markdown extension. */
function noteTitle(path: string): string {
  return basename(path).replace(/\.(md|markdown)$/i, "");
}

/** Stable identity for deduplicating reads across workspaces. */
function workspacePathKey(
  workspaceId: string | null,
  path: string | null | undefined,
): string {
  return `${workspaceId ?? ""}\u0000${path ?? ""}`;
}

function decodeURIComponentSafe(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function addFileNode(
  nodes: Map<string, TreeNode>,
  ensureFolder: (path: string) => TreeNode,
  path: string,
  fileKind: "note" | "text" | "binary",
): void {
  if (nodes.has(path)) return;
  const segments = path.split("/");
  const node: TreeNode = {
    path,
    name: segments[segments.length - 1],
    kind: "file",
    fileKind,
    children: [],
  };
  nodes.set(path, node);
  if (segments.length > 1) {
    ensureFolder(segments.slice(0, -1).join("/")).children.push(node);
  }
}

/** Build a real folder tree from note entries and the general file listing. */
function buildTree(entries: Entry[], files: WorkspaceFile[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>();
  const ensureFolder = (path: string): TreeNode => {
    const existing = nodes.get(path);
    if (existing) return existing;
    const segments = path.split("/");
    const node: TreeNode = {
      path,
      name: segments[segments.length - 1],
      kind: "folder",
      children: [],
    };
    nodes.set(path, node);
    if (segments.length > 1) {
      ensureFolder(segments.slice(0, -1).join("/")).children.push(node);
    }
    return node;
  };

  for (const entry of entries) {
    if (entry.kind === "folder") {
      ensureFolder(entry.path);
      continue;
    }
    addFileNode(nodes, ensureFolder, entry.path, "note");
  }
  for (const file of files) {
    addFileNode(
      nodes,
      ensureFolder,
      file.path,
      isNotePath(file.path) ? "note" : file.kind,
    );
  }

  const sort = (list: TreeNode[]): TreeNode[] => {
    list.sort((a, b) =>
      a.kind === b.kind
        ? a.name.localeCompare(b.name)
        : a.kind === "folder"
          ? -1
          : 1,
    );
    for (const node of list) sort(node.children);
    return list;
  };
  return sort([...nodes.values()].filter((node) => !node.path.includes("/")));
}

function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  return nodes.flatMap((node) => {
    if (node.kind === "file") {
      return node.path.toLowerCase().includes(q) ? [node] : [];
    }
    if (node.path.toLowerCase().includes(q)) return [node];
    const children = filterTree(node.children, q);
    return children.length ? [{ ...node, children }] : [];
  });
}

/**
 * The file names already occupying one folder, lower-cased, from the loaded
 * tree inputs (canonical note entries + the ordinary-file listing) — never
 * from disk and never from a filtered view, so a search cannot hide a
 * collision from the generated name.
 */
function namesInFolder(
  entries: Entry[],
  files: WorkspaceFile[],
  folder: string,
): Set<string> {
  const prefix = folder ? `${folder}/` : "";
  const names = new Set<string>();
  const collect = (path: string) => {
    if (!path.startsWith(prefix)) return;
    const rest = path.slice(prefix.length);
    if (!rest || rest.includes("/")) return; // the folder itself, or deeper
    names.add(rest.toLowerCase());
  };
  for (const entry of entries) {
    if (entry.kind === "file") collect(entry.path);
  }
  for (const file of files) collect(file.path);
  return names;
}

/**
 * `Untitled.md`, then `Untitled 2.md`, `Untitled 3.md`… — the first name the
 * folder does not already have. Matching is case-insensitive so no filesystem
 * can read a generated name as an overwrite.
 */
function pickUntitledName(names: Set<string>): string {
  if (!names.has("untitled.md")) return "Untitled.md";
  // At most `names.size` numbered suffixes can collide, so one past it is free.
  for (let n = 2; n <= names.size + 1; n += 1) {
    const candidate = `Untitled ${n}.md`;
    if (!names.has(candidate.toLowerCase())) return candidate;
  }
  return `Untitled ${names.size + 1}.md`;
}

function relativeFrom(
  basePath: string | undefined,
  target: string,
): string | null {
  if (!basePath) return null;
  const parts = basePath.split("/").slice(0, -1);
  for (const segment of target.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!parts.length) return null;
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  const resolved = parts.join("/");
  return isSafeNotePath(resolved) ? resolved : null;
}

/**
 * Resolve an attachment against actual listed workspace files. Relative and
 * root-exact paths win; otherwise a unique path suffix (or basename) is used.
 * Nothing is guessed for an ambiguous or missing path.
 */
function resolveAssetPath(
  source: string,
  currentPath: string | undefined,
  files: WorkspaceFile[],
): string | null {
  const decoded = decodeURIComponentSafe(source.trim());
  if (!decoded || decoded.startsWith("/") || decoded.includes("\\"))
    return null;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(decoded)) return null;
  const exact = (candidate: string) =>
    files.find((file) => file.path === candidate)?.path ?? null;
  const relative = relativeFrom(currentPath, decoded);
  const relativeHit = relative ? exact(relative) : null;
  if (relativeHit) return relativeHit;
  const rootHit = exact(decoded);
  if (rootHit) return rootHit;
  const needle = decoded.toLowerCase();
  const matches = files.filter((file) => {
    const path = file.path.toLowerCase();
    return path === needle || path.endsWith("/" + needle);
  });
  return matches.length === 1 ? matches[0].path : null;
}

function TreeRows({
  nodes,
  depth,
  collapsed,
  filtering,
  selectedPath,
  busy,
  canCreate,
  addMenuPath,
  onOpenAddMenu,
  onCreateNoteIn,
  onCreateFolderIn,
  onToggle,
  onOpen,
}: {
  nodes: TreeNode[];
  depth: number;
  collapsed: Set<string>;
  filtering: boolean;
  selectedPath?: string;
  busy: boolean;
  /** Create affordances render only where canonical notes may be created. */
  canCreate: boolean;
  /** The folder whose add-menu is open; its menu renders on that row. */
  addMenuPath: string | null;
  /** Radix reports open/close; the parent keeps which folder is open. */
  onOpenAddMenu: (folderPath: string, open: boolean) => void;
  onCreateNoteIn: (folder: string) => void;
  onCreateFolderIn: (folder: string) => void;
  onToggle: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  return (
    <>
      {nodes.map((node) => {
        if (node.kind === "folder") {
          const expanded = filtering || !collapsed.has(node.path);
          return (
            <div className="tree-branch" key={node.path}>
              <div className="tree-folder-row">
                <button
                  type="button"
                  className="tree-folder"
                  style={{ paddingLeft: `${8 + depth * 14}px` }}
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Collapse" : "Expand"} folder ${node.path}`}
                  onClick={() => {
                    if (!filtering) onToggle(node.path);
                  }}
                >
                  {expanded ? (
                    <ChevronDown size={13} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={13} aria-hidden="true" />
                  )}
                  {expanded ? (
                    <FolderOpen size={14} aria-hidden="true" />
                  ) : (
                    <Folder size={14} aria-hidden="true" />
                  )}
                  <span>{node.name}</span>
                </button>
                {canCreate && (
                  <DropdownMenu
                    open={addMenuPath === node.path}
                    onOpenChange={(open) => onOpenAddMenu(node.path, open)}
                  >
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="tree-folder-add"
                        aria-label={`Add inside ${node.path}`}
                        title={`Add inside ${node.path}`}
                        disabled={busy}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      className="rail-add-menu"
                      aria-label={`Add inside ${node.path}`}
                      align="end"
                    >
                      <DropdownMenuItem asChild>
                        <button
                          type="button"
                          onClick={() => onCreateNoteIn(node.path)}
                        >
                          New note
                        </button>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <button
                          type="button"
                          onClick={() => onCreateFolderIn(node.path)}
                        >
                          New folder
                        </button>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {expanded && (
                <div role="group" aria-label={`${node.path} contents`}>
                  <TreeRows
                    nodes={node.children}
                    depth={depth + 1}
                    collapsed={collapsed}
                    filtering={filtering}
                    selectedPath={selectedPath}
                    busy={busy}
                    canCreate={canCreate}
                    addMenuPath={addMenuPath}
                    onOpenAddMenu={onOpenAddMenu}
                    onCreateNoteIn={onCreateNoteIn}
                    onCreateFolderIn={onCreateFolderIn}
                    onToggle={onToggle}
                    onOpen={onOpen}
                  />
                  {/* Every expanded folder's children end with the same
                      list-footer create row: click creates an auto-named
                      note inside THIS folder. The reveal is scoped to the
                      folder's own subtree via CSS. */}
                  {canCreate && (
                    <div className="rail-create-row rail-create-row--in-folder">
                      <button
                        type="button"
                        className="rail-create"
                        aria-label="New note"
                        title="New note"
                        disabled={busy}
                        onClick={() => onCreateNoteIn(node.path)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        <span className="rail-create-label">New note</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }
        const selected = selectedPath === node.path;
        return (
          <button
            type="button"
            className={
              "file-row tree-file tree-file--" +
              (node.fileKind ?? "note") +
              (selected ? " selected" : "")
            }
            key={node.path}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => onOpen(node.path)}
            disabled={busy}
            title={node.path}
            aria-label={node.path}
            aria-current={selected ? "page" : undefined}
          >
            {node.fileKind === "binary" ? (
              <FileIcon size={14} aria-hidden="true" />
            ) : (
              <FileText size={14} aria-hidden="true" />
            )}
            <span className="file-name">{node.name}</span>
            {node.fileKind && node.fileKind !== "note" && (
              <span className="file-kind-badge">{node.fileKind}</span>
            )}
          </button>
        );
      })}
    </>
  );
}

/**
 * Bounded note read: authoritative metadata first, then the public note-read
 * ceiling. A note above it is reported without buffering its bytes.
 */
async function readNoteBounded(notePath: string): Promise<{
  note: Note | null;
  limited: { size: number | null; limit: number } | null;
}> {
  if (typeof api.noteMetadata === "function") {
    const meta = await api.noteMetadata(notePath);
    if (meta.size > NOTE_READ_MAX_UI)
      return {
        note: null,
        limited: { size: meta.size, limit: NOTE_READ_MAX_UI },
      };
  }
  try {
    const next =
      typeof api.noteBounded === "function"
        ? await api.noteBounded(notePath, NOTE_READ_MAX_UI)
        : await api.note(notePath);
    return { note: next, limited: null };
  } catch (error) {
    const over = tooLargeDetail(error, NOTE_READ_MAX_UI);
    if (over) return { note: null, limited: over };
    throw error;
  }
}

/**
 * A pane's own persistent editor (Task 16). Every pane keeps one mounted for
 * its whole life: the editor instance and its undo history survive focus
 * moves — focus only swaps the surrounding machinery (heading, toolbar,
 * save, history) into the pane. The focused pane's chrome renders around this
 * component in the leaf; this component owns the document.
 *
 * Reads mirror the focused editor's workspace gate exactly: a Markdown path
 * goes through the canonical note API only under the same scoping `openPath`
 * applies (the canonical workspace, or an un-adopted Notes surface); every
 * other case — foreign-workspace paths included — reads through the
 * workspace-scoped file route. A background pane never reads another
 * workspace's bytes through the canonical note API.
 */
type PaneSource =
  | { kind: "note"; path: string; content: string; revision: string }
  | {
      kind: "file";
      path: string;
      workspaceId: string;
      text: string;
      revision: string;
    }
  | { kind: "info"; path: string; title: string; detail: string }
  | { kind: "error"; path: string; message: string };

/**
 * A completed rename, shared with every pane body: a pane whose path the
 * rename rewrote carries its retained source to the new identity instead of
 * refetching — see the reconciliation in `PaneBody`. `content`/`revision` are
 * the SERVER's returned authoritative moved bytes: a move can rewrite the
 * note's own outgoing links (the moved-note pass), so the retained copy is
 * never carried byte-stale. `seq` makes each rename consume-once per pane, so
 * a stale rename can never re-apply to an unrelated later path change.
 */
type PaneRename = {
  from: string;
  to: string;
  seq: number;
  content: string;
  revision: string;
};

/** One pane's read of one path under the focused editor's workspace gate. */
async function readPaneSource(
  path: string,
  canonicalWorkspaceId: string | null,
  currentWorkspaceId: string | null,
): Promise<PaneSource> {
  const noteApiIsScoped =
    canonicalWorkspaceId !== null
      ? currentWorkspaceId === canonicalWorkspaceId
      : currentWorkspaceId === null;
  if (isNotePath(path) && noteApiIsScoped) {
    const read = await readNoteBounded(path);
    if (read.note) {
      return {
        kind: "note",
        path,
        content: read.note.content,
        revision: read.note.revision,
      };
    }
    return {
      kind: "info",
      path,
      title: "Note too large to open",
      detail: `This note is above the ${formatSize(NOTE_READ_MAX_UI)} note-read limit, so no bytes were fetched. Open it with another tool or reduce it on disk.`,
    };
  }
  // The workspace-scoped file route — the focused editor's fail-closed path
  // for foreign workspaces and non-note files.
  if (typeof api.file !== "function") {
    throw new Error("This workspace does not expose file bytes.");
  }
  let workspaceId = currentWorkspaceId;
  if (!workspaceId) {
    const workspace = await api.workspace();
    workspaceId = workspace.id;
  }
  // Authoritative metadata decides kind and bound before any byte read —
  // the focused editor's refusal contract, mirrored exactly.
  let metadata: WorkspaceFileMetadata | null = null;
  if (typeof api.fileMetadata === "function") {
    metadata = await api.fileMetadata(workspaceId, path);
  }
  const readLimit =
    metadata?.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
  if (
    metadata &&
    (isActiveFormat(metadata) ||
      (metadata.kind === "binary" && !isSafeImage(metadata)))
  ) {
    return {
      kind: "info",
      path,
      title: "Download only",
      detail:
        "This file has no inline pane preview. Use the focused pane to download or inspect it.",
    };
  }
  if (metadata && metadata.size > readLimit) {
    return {
      kind: "info",
      path,
      title: "Preview limit reached",
      detail: `This file is above the ${formatSize(readLimit)} read limit enforced for this read. Download it from the focused pane instead.`,
    };
  }
  let contents: WorkspaceFileContents;
  try {
    contents =
      typeof api.fileBounded === "function"
        ? await api.fileBounded(workspaceId, path, readLimit)
        : await api.file(workspaceId, path);
  } catch (error) {
    const over = tooLargeDetail(error, readLimit);
    if (over) {
      return {
        kind: "info",
        path,
        title: "Preview limit reached",
        detail: `This file is above the ${formatSize(MAX_TEXT_BYTES)} read limit enforced for this read. Download it from the focused pane instead.`,
      };
    }
    throw error;
  }
  const file = contents.file;
  const active = isActiveFormat(file);
  const limit = file.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
  if (file.kind === "binary" || active || file.size > limit) {
    return {
      kind: "info",
      path,
      title: "Download only",
      detail:
        "This file has no inline pane preview. Use the focused pane to download or inspect it.",
    };
  }
  const decoded = decodeEditableText(contents.bytes);
  if (file.kind !== "text" || !decoded) {
    return {
      kind: "info",
      path,
      title: "Text editing unavailable",
      detail:
        "This text file could not be decoded losslessly. Download it from the focused pane instead.",
    };
  }
  return {
    kind: "file",
    path,
    workspaceId,
    text: decoded.text,
    revision: file.revision,
  };
}

function PaneBody({
  path,
  focused,
  preview,
  historyOpen,
  regionAllowed,
  committedNote,
  canonicalWorkspaceId,
  currentWorkspaceId,
  notePaths,
  linkSettings,
  noteAliases,
  rename,
  onOpenNote,
  machineryDraft,
  onMachineryEdit,
  onOwnEdit,
  onEdited,
  onEditorBlur,
  onEditorSave,
  historySlot,
  previewSlot,
}: {
  path: string | null;
  focused: boolean;
  /** The focused pane's Edit/Preview mode (machinery-owned). */
  preview: boolean;
  /** The focused pane's History mode (machinery-owned). */
  historyOpen: boolean;
  /** The focused machinery is showing this pane's document region. */
  regionAllowed: boolean;
  /** The machinery's committed note when it holds this pane's path. */
  committedNote: Note | null;
  canonicalWorkspaceId: string | null;
  currentWorkspaceId: string | null;
  notePaths: readonly string[];
  /** Alias → note paths for the same namespace (`notePaths`). */
  noteAliases?: NoteAliasMap;
  linkSettings: WorkspaceLinkSettings | null;
  /** The last completed rename, for retained-source reconciliation. */
  rename?: PaneRename | null;
  onOpenNote: (path: string) => void;
  /**
   * The focused machinery's editor text. Non-null only while the machinery
   * holds this pane's committed note; then the editor is controlled by it
   * (frontmatter tools, preview and the editor must not diverge).
   */
  machineryDraft: string | null;
  /** Mirror editor changes back to the machinery's editor state. */
  onMachineryEdit: (next: string) => void;
  /** Publish an UNCONTROLLED pane edit's text so the machinery can seed the
   *  document if its pane is focused again. */
  onOwnEdit: (path: string, next: string) => void;
  /** Called after each uncontrolled edit (the machinery clears its message). */
  onEdited: (next: string) => void;
  /** The editor lost focus: the surface's save point. */
  onEditorBlur?: () => void;
  /** ⌘S / Ctrl-S in the editor: flush the pending draft now. */
  onEditorSave?: () => void;
  historySlot?: ReactNode;
  previewSlot?: ReactNode;
}) {
  const [known, setKnown] = useState<PaneSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [internalPreview, setInternalPreview] = useState(false);

  // Rename reconciliation, done during render (React's derived-state
  // pattern: adjust state when a prop changes) so the carried identity is in
  // place BEFORE `source` is derived and before any effect runs — the pane's
  // editor keeps its instance and content across the rename, and the scoped
  // read below stays quiet (`known.path === path`) instead of refetching the
  // note the rename just moved. The carried source is the SERVER's returned
  // authoritative bytes (`rename.content`/`rename.revision`): a move can
  // rewrite the note's own outgoing links (the moved-note pass), so the
  // retained copy is never carried byte-stale. The editing layer resets with
  // this carried base: text typed while the rename was pending is dropped in
  // favour of the moved bytes. Any other path change still drops the source
  // and reads afresh. `anchor` tracks the path `known` was rendered for plus
  // the last rename this pane consumed (a fresh pane starts past every
  // rename that predates it, and each rename is consumed once per pane), so
  // a stale rename can never carry an unrelated later change.
  const [anchor, setAnchor] = useState<{
    path: string | null;
    renameSeq: number;
  }>({ path, renameSeq: rename?.seq ?? 0 });
  if (anchor.path !== path) {
    const carried =
      rename != null &&
      rename.seq !== anchor.renameSeq &&
      rename.from !== rename.to &&
      anchor.path === rename.from &&
      path === rename.to &&
      known !== null &&
      known.path === rename.from;
    setAnchor({
      path,
      renameSeq: rename ? rename.seq : anchor.renameSeq,
    });
    if (carried && rename) {
      setKnown((prev) => {
        if (!prev || prev.path !== rename.from) return prev;
        return prev.kind === "note"
          ? {
              kind: "note",
              path: rename.to,
              content: rename.content,
              revision: rename.revision,
            }
          : { ...prev, path: rename.to };
      });
    }
  }
  // A rename is consumed for this pane even when it matched nothing here:
  // after it lands, the rename can never re-apply to a later path change.
  useEffect(() => {
    if (!rename) return;
    setAnchor((prev) =>
      prev.renameSeq === rename.seq ? prev : { ...prev, renameSeq: rename.seq },
    );
  }, [rename]);

  const committedForPath =
    committedNote && committedNote.path === path ? committedNote : null;

  // Adopt the machinery's committed bytes for this path (fresh after saves
  // and re-reads) so the editor's fallback never regresses to a stale copy.
  useEffect(() => {
    if (!committedForPath) return;
    const committed = committedForPath;
    setKnown((prev) =>
      prev &&
      prev.kind === "note" &&
      prev.path === committed.path &&
      prev.content === committed.content &&
      prev.revision === committed.revision
        ? prev
        : {
            kind: "note",
            path: committed.path,
            content: committed.content,
            revision: committed.revision,
          },
    );
  }, [committedForPath]);

  // The pane's own scoped read when nobody holds bytes for this path yet
  // (background panes, and fresh panes before the focused load lands).
  useEffect(() => {
    if (!path) {
      setKnown(null);
      setLoading(false);
      return;
    }
    if (committedForPath) return;
    // The focused machinery owns this path without a document region (a
    // general file, a note limit, a failed read): nothing to render here.
    if (focused && !regionAllowed) return;
    // Already loaded for this path — keep it across focus moves.
    if (known?.path === path) return;
    let live = true;
    setLoading(true);
    void (async () => {
      try {
        const source = await readPaneSource(
          path,
          canonicalWorkspaceId,
          currentWorkspaceId,
        );
        if (!live) return;
        setKnown((prev) => (prev && prev.path !== path ? prev : source));
      } catch (error) {
        if (!live) return;
        setKnown((prev) =>
          prev && prev.path !== path
            ? prev
            : {
                kind: "error",
                path,
                message:
                  (error as Error).message ||
                  "This note could not be loaded here.",
              },
        );
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [
    path,
    committedForPath,
    focused,
    regionAllowed,
    canonicalWorkspaceId,
    currentWorkspaceId,
  ]);

  // The committed bytes behind this pane's editor. `known` is kept fresh from
  // the machinery's committed note and the pane's own scoped read, so the
  // value is stable across focus moves (the undo-critical invariant).
  const source: PaneSource | null = committedForPath
    ? {
        kind: "note",
        path: committedForPath.path,
        content: committedForPath.content,
        revision: committedForPath.revision,
      }
    : known && known.path === path
      ? known
      : null;
  const noteSource = source?.kind === "note" ? source : null;
  const fileSource = source?.kind === "file" ? source : null;

  /* Editing state is per-document local state with no draft store: without a
   * save path nothing is retained across selections, so a document change
   * (a repoint, a scoped read, a rename carry, a reconcile) reseeds the
   * editor from its committed bytes. The adjustment happens during render
   * (React's derived-state pattern, like the rename anchor above) so the
   * editor never renders stale or empty text one commit early. */
  const [ownNote, setOwnNote] = useState<{
    stamp: string | null;
    text: string;
  }>({
    stamp: null,
    text: "",
  });
  /* While the focused machinery holds this pane's committed note, the
   * machinery owns the document text (frontmatter tools, preview and the
   * editor share one value): the editor is controlled by the machinery's
   * state and mirrors every change back through `onMachineryEdit`. A
   * background pane — or the transient window before the machinery's note
   * lands — edits its own copy. Computed before the reseed below: when the
   * machinery controls the document, the pane's retained copy must follow it,
   * not the committed bytes a save just superseded (text typed during a save
   * must never be reseeded away). */
  const controlledNoteDraft =
    focused && machineryDraft !== null && !!committedForPath && !!noteSource
      ? machineryDraft
      : null;
  const noteStamp = noteSource
    ? `${noteSource.path}\u0000${noteSource.content}`
    : null;
  if (noteStamp !== ownNote.stamp) {
    setOwnNote({
      stamp: noteStamp,
      text: noteSource ? (controlledNoteDraft ?? noteSource.content) : "",
    });
  }
  const ownNoteDraft = ownNote.stamp === noteStamp ? ownNote.text : "";

  const [ownFile, setOwnFile] = useState<{
    stamp: string | null;
    text: string;
  }>({
    stamp: null,
    text: "",
  });
  const fileStamp = fileSource
    ? `${fileSource.path}\u0000${fileSource.text}`
    : null;
  if (fileStamp !== ownFile.stamp) {
    setOwnFile({
      stamp: fileStamp,
      text: fileSource ? fileSource.text : "",
    });
  }
  const ownFileDraft = ownFile.stamp === fileStamp ? ownFile.text : "";

  // While the focused machinery holds this pane's committed note, the
  // machinery owns the document text (see `controlledNoteDraft` above).
  const noteDraft = noteSource ? (controlledNoteDraft ?? ownNoteDraft) : "";
  const fileDraft = fileSource ? ownFileDraft : "";

  // On acquiring control, hand the pane's retained text to the machinery
  // (switching focus reset the machinery's state to the committed bytes) so a
  // document keeps its text when its pane is focused away and back. A fresh
  // document identity first reseeds the pane's own text above, so the adopt
  // is a no-op for a repointed or reconciled document.
  const adoptedControlStamp = useRef<string | null>(null);
  const controlling = controlledNoteDraft !== null;
  useEffect(() => {
    if (!controlling) {
      adoptedControlStamp.current = null;
      return;
    }
    if (adoptedControlStamp.current === noteStamp) return;
    adoptedControlStamp.current = noteStamp;
    if (ownNoteDraft !== controlledNoteDraft) {
      onMachineryEdit(ownNoteDraft);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controlling, noteStamp]);

  const showPreview = (focused ? preview : internalPreview) && !!noteSource;
  const showHistory = focused && historyOpen;
  // A retained document always keeps its editor mounted and visible: a null
  // global note (an empty focused pane, an in-flight focus-switch load) only
  // means the machinery contributes no chrome — it must never unmount the
  // pane's editor and destroy its undo history.
  const showRegion = focused ? regionAllowed || !!source : !!source;

  return (
    <>
      {focused ? null : (
        <div className="pane-secondary-head">
          <h3>{path ?? "Empty"}</h3>
        </div>
      )}
      {focused || !noteSource ? null : (
        <div
          className="segmented pane-secondary-modes"
          role="group"
          aria-label="Pane note mode"
        >
          <button
            type="button"
            className={!internalPreview ? "selected" : ""}
            aria-pressed={!internalPreview}
            onClick={() => setInternalPreview(false)}
          >
            Edit
          </button>
          <button
            type="button"
            className={internalPreview ? "selected" : ""}
            aria-pressed={internalPreview}
            onClick={() => setInternalPreview(true)}
          >
            Preview
          </button>
        </div>
      )}
      {showRegion && showHistory ? (
        (historySlot ?? null)
      ) : showRegion && showPreview ? (
        (previewSlot ?? (
          <NotePreview
            content={noteDraft}
            currentPath={path ?? undefined}
            onOpenNote={onOpenNote}
            resolveNotePath={(target, context) =>
              resolveObsidianNotePath(
                target,
                notePaths,
                context.currentPath,
                linkSettings,
                noteAliases,
              )
            }
          />
        ))
      ) : showRegion && noteSource ? (
        <NoteEditor
          value={noteDraft}
          currentPath={path ?? undefined}
          noteNames={notePaths}
          noteAliases={noteAliases}
          linkSettings={linkSettings}
          onOpenNote={onOpenNote}
          onBlur={onEditorBlur}
          onSaveRequest={onEditorSave}
          onChange={(next) => {
            setOwnNote({ stamp: noteStamp, text: next });
            onEdited(next);
            if (controlledNoteDraft !== null) onMachineryEdit(next);
            else if (noteSource) onOwnEdit(noteSource.path, next);
          }}
        />
      ) : /* One owner for document content in a focused pane: the persistent
       * Markdown editor above belongs to the pane, but general files,
       * limit cards and error cards are owned by the focused machinery
       * (which holds the download/save/limit toolchain) and must never
       * double with PaneBody's retained copies. */
      showRegion && fileSource && !focused ? (
        <textarea
          className="markdown-editor text-file-editor"
          aria-label="Text file editor"
          spellCheck={false}
          value={fileDraft}
          onChange={(e) => {
            setOwnFile({ stamp: fileStamp, text: e.target.value });
            onEdited(e.target.value);
            if (fileSource) onOwnEdit(fileSource.path, e.target.value);
          }}
        />
      ) : showRegion && source?.kind === "info" && !focused ? (
        <div className="general-file" role="note">
          <h3>{source.title}</h3>
          <p>{source.detail}</p>
        </div>
      ) : showRegion && source?.kind === "error" && !focused ? (
        <div className="pane-secondary-body" role="alert">
          <p>{source.message}</p>
        </div>
      ) : focused ? null : loading ? (
        <p className="pane-secondary-body muted" role="status">
          Loading note…
        </p>
      ) : path ? (
        <p className="pane-secondary-body muted">Nothing is open here.</p>
      ) : (
        <p className="pane-secondary-body muted">This pane has no open note.</p>
      )}
    </>
  );
}

export function XWorkspace({
  requestedPath,
  selectedWorkspaceId,
  revealPath,
  onOpened,
  onTogglePanel,
  reportDirty,
  registerLeaveFlush,
  active = true,
  tabState: tabStateProp,
  dispatchTab: dispatchTabProp,
}: {
  requestedPath?: string | null;
  /** Opens the shell panel from the phone note dock (the strip is hidden). */
  onTogglePanel?: () => void;
  /**
   * Reports whether the editor holds text that is not on disk yet (dirty or
   * mid-write). The shell owns the leave guard, so it must know before it
   * navigates a surface away.
   */
  reportDirty?: (dirty: boolean) => void;
  /**
   * Registers the save-before-leave hook. The shell awaits it before it
   * replays a guarded tab action, so a pending draft lands on disk before
   * the page or surface goes away.
   */
  registerLeaveFlush?: (flush: (() => Promise<void>) | null) => void;
  /**
   * True when Notes is the visible surface. The explorer is shell furniture,
   * so its create actions (Today's note / New note / New folder) only render
   * where they cannot duplicate another surface's own action.
   */
  active?: boolean;
  /**
   * The open page set and its reducer dispatch, owned by the shell (App) so
   * the strip icons, deep links and this component's openers all act on the
   * ONE tab state. Optional: a surface rendered without the shell (tests)
   * falls back to its own reducer instance and works unchanged.
   */
  tabState?: TabState;
  dispatchTab?: (action: TabAction) => void;
  /**
   * Shell-selected registered workspace for the Notes surface. When set to a
   * workspace other than the canonical notes workspace, the tree is built only
   * from that workspace's general-file listing; notes/trash/search stay tied
   * to the canonical workspace and are not presented as the selected one.
   */
  selectedWorkspaceId?: string | null;
  /** A directory to reveal (focused subtree) instead of a file to open. */
  revealPath?: string | null;
  onOpened?: () => void;
}) {
  // The shell sidebar hosts the file tree on desktop; a surface rendered
  // without the shell (tests) or in the phone layout keeps it inline.
  const railHost = useNotesRailHost();
  // The panel header hosts the view tabs on desktop; same inline fallback.
  const tabsHost = useNotesTabsHost();
  // The content area hosts the universal page strip on desktop: the strip
  // must ride over EVERY page — including the surface pages the workspace
  // renders behind — so the shell's fixed slot receives it by portal. Phone
  // and shell-less renders keep it inline above the editor.
  const pageStripHost = usePageStripHost();
  const phone = usePhoneLayout();
  const [entries, setEntries] = useState<Entry[]>([]),
    [trash, setTrash] = useState<TrashItem[]>([]),
    [noteAliases, setNoteAliases] = useState<NoteAliasEntry[]>([]),
    // Pinned property keys for the open note: UI state read from and written
    // to the sidecar (spec §5.5, Q2) — the note's bytes never hold a pin.
    [pinnedKeys, setPinnedKeys] = useState<string[]>([]),
    [note, setNote] = useState<Note | null>(null),
    [generalFile, setGeneralFile] = useState<GeneralFile | null>(null),
    [workspaceId, setWorkspaceId] = useState<string | null>(
      selectedWorkspaceId ?? null,
    ),
    [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]),
    [filesCursor, setFilesCursor] = useState<string | null>(null),
    [filesWarnings, setFilesWarnings] = useState<WorkspaceFileWarning[]>([]),
    [filesRetry, setFilesRetry] = useState<{
      cursor: string | null;
      append: boolean;
    } | null>(null),
    [filesLoadingMore, setFilesLoadingMore] = useState(false),
    [noteLimit, setNoteLimit] = useState<{
      path: string;
      size: number | null;
      limit: number;
    } | null>(null),
    [linkSettings, setLinkSettings] = useState<WorkspaceLinkSettings | null>(
      null,
    ),
    [linkSettingsError, setLinkSettingsError] = useState(""),
    [linkSettingsStatus, setLinkSettingsStatus] = useState<
      "loading" | "ready" | "error" | "unsupported"
    >("loading"),
    [view, setView] = useState<"files" | "trash" | "sessions">("files"),
    [preview, setPreview] = useState(false),
    [query, setQuery] = useState(""),
    [directoryFilter, setDirectoryFilter] = useState<string | null>(null),
    [contentQuery, setContentQuery] = useState(""),
    [contentHits, setContentHits] = useState<SearchHit[]>([]),
    [contentMeta, setContentMeta] = useState<NoteSearchResult | null>(null),
    [contentError, setContentError] = useState(""),
    [searching, setSearching] = useState(false),
    [form, setForm] = useState<"note" | "folder" | "rename" | null>(null),
    [path, setPath] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [collapsed, setCollapsed] = useState<Set<string>>(() => new Set()),
    [historyOpen, setHistoryOpen] = useState(false),
    [historyTarget, setHistoryTarget] = useState<{
      id: string;
      name: string;
    } | null>(null),
    [historyError, setHistoryError] = useState(""),
    [historyLoading, setHistoryLoading] = useState(false),
    [mobilePane, setMobilePane] = useState<"files" | "editor">("files"),
    [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // The open pages behind the center area (one strip, one page visible at a
  // time). Tabs are shell-owned when the shell is present; a shell-less
  // render (tests) keeps its own reducer so every opener still exercises the
  // same model. shortcut: the open tab set is not persisted across reloads —
  // per-workspace restore (resolve-once, retry-once, then drop) is task 6.
  const [internalTabs, internalDispatch] = useReducer(
    tabReducer,
    undefined,
    initialTabState,
  );
  const tabState = tabStateProp ?? internalTabs;
  const dispatchTab = dispatchTabProp ?? internalDispatch;
  // The last completed rename, handed to the page body so the open note can
  // carry its retained source (loaded bytes and identity) to the new path
  // instead of dropping its editor for a refetch. `seq` is consumed once per
  // rename, so a stale rename can never re-apply to an unrelated later path
  // change of the same shape.
  const paneRenameSeqRef = useRef(0);
  const [paneRename, setPaneRename] = useState<PaneRename | null>(null);
  // Async flows (trash, close-then-follow) read the tab state through a ref
  // so a mid-flight completion can never act on a stale render's snapshot.
  const tabStateRef = useRef(tabState);
  tabStateRef.current = tabState;
  /* Editing state is per-document render-derived state with no draft store:
   * without a save path nothing is retained across selections, so opening or
   * reconciling a document resets the editor to its committed bytes, and the
   * machinery mirrors every controlled pane edit back into this state (the
   * frontmatter tools and preview share the pane editor's text). The
   * adjustment during render keeps the chrome from rendering a stale
   * document one commit early. A document's pane keeps its own text while
   * the pane exists; the machinery seeds a newly focused document from that
   * retained text (`paneOwnTextRef`) so the controlled editor value never
   * swaps and CodeMirror's undo history survives focus round-trips. */
  const paneOwnTextRef = useRef(new Map<string, string>());
  // The single note-actions menu (the ⋯ in the note heading): open/closed.
  // The menu content is a shadcn DropdownMenu at ≥760px and a bottom Sheet
  // below 760px — the shape follows the same matchMedia hook as the layout.
  const [noteActionsOpen, setNoteActionsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [createMenu, setCreateMenu] = useState(false);
  // The folder row whose hover "+" menu is open (path; null = none).
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  // Path-keyed record of the ⋯ menu's "Add property" item being used on a
  // note with no properties: it mounts the panel with the add form open (the
  // same flow the panel's own button drives). Keyed by path so a pending
  // first-property flow can never leak into, or write through, another note.
  const [addPropertyRequest, setAddPropertyRequest] = useState<string | null>(
    null,
  );
  const [draftState, setDraftState] = useState<{
    path: string | null;
    content: string | null;
    text: string;
  }>({ path: null, content: null, text: "" });
  if (note) {
    if (draftState.path !== note.path || draftState.content !== note.content) {
      setDraftState({
        path: note.path,
        content: note.content,
        text:
          draftState.path === note.path
            ? note.content
            : (paneOwnTextRef.current.get(note.path) ?? note.content),
      });
    }
  } else if (draftState.path !== null) {
    setDraftState({ path: null, content: null, text: "" });
  }
  const draft =
    draftState.path === (note?.path ?? null) &&
    draftState.content === (note?.content ?? null)
      ? draftState.text
      : "";
  function setDraft(text: string) {
    if (!note) return;
    // Synchronous mirror: a blur in the same tick as the keystroke must see
    // the new text even though React has not committed the state update yet.
    draftRef.current = text;
    setDraftState((prev) =>
      prev.path === note.path && prev.content === note.content
        ? { ...prev, text }
        : prev,
    );
    paneOwnTextRef.current.set(note.path, text);
  }
  /* The write path (plan task 2). The editor's text is a draft against the
   * note's committed bytes; every flush sends that draft with the revision
   * the read returned. Three triggers share one function — a 600ms trailing
   * debounce, the editor's blur, and a route change — so no entry point can
   * invent a write that skips the revision. */
  const draftReady =
    !!note &&
    draftState.path === note.path &&
    draftState.content === note.content;
  const dirty = draftReady && draft !== note.content;
  const [saveStates, setSaveStates] = useState<Record<string, NoteSaveState>>(
    {},
  );
  const saveStatesRef = useRef(saveStates);
  saveStatesRef.current = saveStates;
  /** The write in flight per note; a second flush waits instead of racing. */
  const inflightRef = useRef(new Map<string, Promise<Note | null>>());
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const draftReadyRef = useRef(draftReady);
  draftReadyRef.current = draftReady;

  /**
   * The save state the footer and the banner read. Only the note on screen
   * has one; a conflict on another path is invisible here and never blocks
   * this note's writes.
   */
  function stateFor(path: string | null | undefined): NoteSaveState {
    return (path ? saveStatesRef.current[path] : undefined) ?? cleanSaveState();
  }

  function updateSaveState(path: string, patch: Partial<NoteSaveState>) {
    setSaveStates((prev) => {
      const current = prev[path] ?? cleanSaveState();
      const next = { ...current, ...patch };
      if (
        next.phase === "idle" &&
        next.savedAt === null &&
        !next.error &&
        next.conflict === null
      ) {
        if (!(path in prev)) return prev;
        const copy = { ...prev };
        delete copy[path];
        return copy;
      }
      return { ...prev, [path]: next };
    });
  }

  /** True right now, not as of the last render: a blur may arrive before
   *  React commits the keystroke that made the draft dirty. */
  function dirtyNow(): boolean {
    const current = noteRef.current;
    return (
      !!current && draftReadyRef.current && draftRef.current !== current.content
    );
  }

  function conflictFor(path: string): string | null {
    return saveStatesRef.current[path]?.conflict ?? null;
  }

  /**
   * Adopt a server write: the response's revision becomes the new baseline,
   * while text typed during the request stays the live draft (and the next
   * debounce sends it on the new revision).
   */
  function adoptSaved(path: string, saved: Note, submitted: string) {
    if (noteRef.current?.path !== path) return;
    const newer =
      draftRef.current !== submitted ? draftRef.current : saved.content;
    draftRef.current = newer;
    setDraftState({ path: saved.path, content: saved.content, text: newer });
    paneOwnTextRef.current.set(saved.path, newer);
    setNote(saved);
  }

  /**
   * Write the pending draft, if there is one. Returns the note as it stands
   * on disk after the write, the current note when nothing needed writing,
   * or null when the write did not land (a 409 or a failure is on screen).
   *
   * `force` is the blur / leave / rename contract: it waits for any write in
   * flight and then flushes whatever is newer, so leaving never loses the
   * last keystroke. `debounce` only waits — the re-armed timer owns the next
   * turn, so ordinary typing cannot turn into a write storm.
   */
  async function flushSave(
    mode: "debounce" | "force" = "debounce",
  ): Promise<Note | null> {
    // The write we may build on. It starts from the rendered note and moves
    // to the server's returned note after an awaited write, because React may
    // not have committed that response into `noteRef` yet.
    let baseline = noteRef.current;
    for (;;) {
      if (!baseline) return null;
      // A page switch while this flush was waiting means the editor now owns
      // another document; this draft must not be written onto it.
      if (noteRef.current?.path !== baseline.path) return null;
      if (conflictFor(baseline.path)) return null;
      const pending = inflightRef.current.get(baseline.path);
      if (pending) {
        const landed = await pending;
        if (!landed) return null;
        if (mode === "debounce") return landed;
        baseline = landed;
        continue;
      }
      if (!draftReadyRef.current) return baseline;
      const submitted = draftRef.current;
      if (submitted === baseline.content) return baseline;
      // The one invariant of this path: no revision, no write.
      if (!baseline.revision) {
        updateSaveState(baseline.path, {
          phase: "idle",
          error:
            "This note was read without a revision, so nothing was written. Reload the note to retry.",
        });
        return null;
      }
      updateSaveState(baseline.path, { phase: "saving", error: "" });
      const path = baseline.path;
      const noteForWrite = baseline;
      const run = (async (): Promise<Note | null> => {
        try {
          const saved = await api.save(noteForWrite, submitted);
          adoptSaved(path, saved, submitted);
          updateSaveState(path, {
            phase: "idle",
            savedAt: new Date(),
            error: "",
            conflict: null,
          });
          return saved;
        } catch (e) {
          if (errorStatus(e) === 409) {
            updateSaveState(path, {
              phase: "conflict",
              conflict: submitted,
              error: "",
            });
          } else {
            updateSaveState(path, {
              phase: "idle",
              error:
                (e as Error)?.message ||
                "Saving failed. Your draft is still here.",
            });
          }
          return null;
        } finally {
          inflightRef.current.delete(path);
        }
      })();
      inflightRef.current.set(path, run);
      return await run;
    }
  }
  const flushSaveRef = useRef(flushSave);
  flushSaveRef.current = flushSave;

  /**
   * The trailing debounce. It re-arms on every keystroke and after a save
   * that landed under newer typing (the committed content changed, so the
   * draft is dirty again on the fresh revision).
   */
  const activeSaveState = note ? stateFor(note.path) : cleanSaveState();
  const savePhase = activeSaveState.phase;
  const savedAt = activeSaveState.savedAt;
  const saveError = activeSaveState.error;
  const saveConflict = activeSaveState.conflict;
  useEffect(() => {
    if (!dirty || saveConflict !== null) return;
    const timer = window.setTimeout(() => {
      void flushSaveRef.current("debounce");
    }, NOTE_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, draft, note?.path, note?.content, saveConflict]);

  /**
   * Resolve a 409: reload takes the disk bytes (the draft is discarded on
   * purpose), overwrite re-reads for the fresh revision and re-sends the
   * draft on it. Both keep the draft on screen until the user chooses.
   */
  async function resolveSaveConflict(mode: "reload" | "overwrite") {
    const current = noteRef.current;
    const open = current ? conflictFor(current.path) : null;
    if (!current || open === null) return;
    const path = current.path;
    updateSaveState(path, { phase: "saving", error: "" });
    try {
      let fresh: Note;
      try {
        fresh = await api.note(path);
      } catch (error) {
        // The note vanished from disk while the draft was open. Overwriting
        // is creating it again, through the same create path an empty note
        // uses; Reload simply gives up on the draft as it always did.
        if (errorStatus(error) !== 404 || mode === "reload") throw error;
        const submitted = draftRef.current;
        // Recreating is a create only while nothing is there. If the file came
        // back between the failed read and this line, the honest write is a
        // save on its fresh revision, not a refusal the user cannot answer.
        let written: Note;
        try {
          written = await api.create(path, submitted);
        } catch (createError) {
          if (errorStatus(createError) !== 409) throw createError;
          written = await api.save(await api.note(path), submitted);
        }
        adoptSaved(path, written, submitted);
        updateSaveState(path, {
          phase: "idle",
          savedAt: new Date(),
          conflict: null,
          error: "",
        });
        return;
      }
      if (noteRef.current?.path !== path) {
        updateSaveState(path, { phase: "idle", conflict: null });
        return;
      }
      if (mode === "reload") {
        setDraftState({
          path: fresh.path,
          content: fresh.content,
          text: fresh.content,
        });
        draftRef.current = fresh.content;
        paneOwnTextRef.current.set(fresh.path, fresh.content);
        setNote(fresh);
        updateSaveState(path, {
          phase: "idle",
          conflict: null,
          error: "",
        });
        return;
      }
      if (!fresh.revision) {
        updateSaveState(path, {
          phase: "conflict",
          error:
            "This note still has no revision, so it cannot be overwritten safely.",
        });
        return;
      }
      const submitted = draftRef.current;
      const saved = await api.save(fresh, submitted);
      adoptSaved(path, saved, submitted);
      updateSaveState(path, {
        phase: "idle",
        savedAt: new Date(),
        conflict: null,
        error: "",
      });
    } catch (e) {
      updateSaveState(path, {
        phase: "conflict",
        error:
          errorStatus(e) === 409
            ? "The note changed again while overwriting. Your draft is still here."
            : (e as Error)?.message || "The conflict could not be resolved.",
      });
    }
  }

  /**
   * Flush before a flow that rewrites or moves the file (rename, trash):
   * acting on a stale revision would either fail or drop the draft.
   */
  async function settleDraft(): Promise<Note | null> {
    const current = noteRef.current;
    if (!current) return null;
    if (conflictFor(current.path)) return null;
    return flushSave("force");
  }

  /* The shell's leave guard reads this: text not yet on disk (including a
   * write still in flight) is what a departure must not silently drop. */
  const unsaved = dirty || savePhase === "saving" || saveConflict !== null;
  const reportDirtyRef = useRef(reportDirty);
  reportDirtyRef.current = reportDirty;
  useEffect(() => {
    reportDirtyRef.current?.(unsaved);
  }, [unsaved]);
  useEffect(() => {
    return () => reportDirtyRef.current?.(false);
  }, []);
  /* Closing or reloading the window is a departure too: the browser's own
   * prompt is the only synchronous one available, and the draft is already
   * in the DB-free draft state above. */
  useEffect(() => {
    if (!unsaved) return;
    const block = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", block);
    return () => window.removeEventListener("beforeunload", block);
  }, [unsaved]);
  useEffect(() => {
    const flush = () => {
      void flushSaveRef.current("force");
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);
  /* The shell's leave guard awaits this before it replays a guarded tab
   * action; it must be the force path so a write already in flight is
   * followed by the last keystroke instead of being abandoned. */
  const registerLeaveFlushRef = useRef(registerLeaveFlush);
  registerLeaveFlushRef.current = registerLeaveFlush;
  useEffect(() => {
    registerLeaveFlushRef.current?.(async () => {
      await flushSaveRef.current("force");
    });
    return () => registerLeaveFlushRef.current?.(null);
  }, []);
  // Canonical identity is captured once discovery succeeds; null means it is
  // not yet positively established and canonical note APIs must fail closed
  // for an explicitly selected workspace.
  const canonicalWorkspaceIdRef = useRef<string | null>(null);
  const textFile: GeneralFile | null =
    generalFile && generalFile.file.kind === "text" ? generalFile : null;
  const [fileDraftState, setFileDraftState] = useState<{
    path: string | null;
    content: string | null;
    text: string;
  }>({ path: null, content: null, text: "" });
  if (textFile) {
    const committed = textFile.text ?? "";
    if (
      fileDraftState.path !== textFile.file.path ||
      fileDraftState.content !== committed
    ) {
      setFileDraftState({
        path: textFile.file.path,
        content: committed,
        text:
          fileDraftState.path === textFile.file.path
            ? committed
            : (paneOwnTextRef.current.get(textFile.file.path) ?? committed),
      });
    }
  } else if (fileDraftState.path !== null) {
    setFileDraftState({ path: null, content: null, text: "" });
  }
  const fileDraft =
    fileDraftState.path === (textFile?.file.path ?? null) &&
    fileDraftState.content === (textFile?.text ?? null)
      ? fileDraftState.text
      : "";
  function setFileDraft(text: string) {
    if (!textFile) return;
    setFileDraftState((prev) =>
      prev.path === textFile.file.path && prev.content === textFile.text
        ? { ...prev, text }
        : prev,
    );
    paneOwnTextRef.current.set(textFile.file.path, text);
  }
  const localPathRef = useRef<string | null>(null);
  const localWorkspaceIdRef = useRef<string | null>(null);
  const activePath = note?.path ?? generalFile?.file.path;
  const activePathRef = useRef<string | undefined>(activePath);
  activePathRef.current = activePath;
  const noteRef = useRef<Note | null>(note);
  noteRef.current = note;
  // Pins are per note and live in the sidecar (spec §5.5, Q2). A note switch
  // re-reads them, clearing first so the previous note's stack never paints on
  // the new page; the `live` flag keeps a slow answer for the old note from
  // landing on the new one. API doubles without the route surface no pins.
  const pinnedPath = note?.path ?? null;
  useEffect(() => {
    setPinnedKeys([]);
    if (!pinnedPath || typeof api.pinned !== "function") return;
    let live = true;
    void api
      .pinned(pinnedPath)
      .then((keys) => {
        if (live) setPinnedKeys(normalizePinnedKeys(keys));
      })
      .catch(() => {
        if (live) setPinnedKeys([]);
      });
    return () => {
      live = false;
    };
  }, [pinnedPath]);

  /**
   * Pin or unpin one key. The stack updates optimistically (it is UI state and
   * the server answers with the normalized list); a failed sidecar write puts
   * the old list back and names the error. Past MAX_PINNED_KEYS a new pin is a
   * no-op, matching the disabled control.
   */
  function togglePinned(key: string): void {
    const path = noteRef.current?.path;
    if (!path || typeof api.setPinned !== "function") return;
    const wasPinned = pinnedKeys.includes(key);
    if (!wasPinned && pinnedKeys.length >= MAX_PINNED_KEYS) return;
    const previous = pinnedKeys;
    const next = wasPinned
      ? pinnedKeys.filter((pinned) => pinned !== key)
      : normalizePinnedKeys([...pinnedKeys, key]);
    setPinnedKeys(next);
    void api
      .setPinned(path, next)
      .then((saved) => {
        if (noteRef.current?.path === path) setPinnedKeys(saved);
      })
      .catch((error) => {
        setPinnedKeys(previous);
        setError((error as Error).message);
      });
  }
  const generalRef = useRef<GeneralFile | null>(generalFile);
  generalRef.current = generalFile;
  const selectionRef = useRef(0);
  const pendingRef = useRef(0);
  const workspaceIdRef = useRef<string | null>(workspaceId);
  workspaceIdRef.current = workspaceId;
  const selectedWorkspaceIdRef = useRef<string | null>(
    selectedWorkspaceId ?? null,
  );
  selectedWorkspaceIdRef.current = selectedWorkspaceId ?? null;
  // Marks the workspace whose files have actually finished loading. Shell file
  // requests wait for this so a non-default destination never opens through
  // the canonical notes API first.
  const [workspaceReadyId, setWorkspaceReadyId] = useState<string | null>(null);
  // True once the initial mount-time discovery/adoption attempt has settled.
  const [workspaceSettled, setWorkspaceSettled] = useState(false);
  const [listingState, setListingState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [listingError, setListingError] = useState("");
  const [discoveryError, setDiscoveryError] = useState("");
  const listingRequestRef = useRef(0);
  const workspaceGenerationRef = useRef(0);
  // Canonical note entries, trash and content search belong to the canonical
  // workspace only. A shell-selected foreign workspace is browsed through its
  // own general-file listing, never by mixing in default-workspace notes.
  const foreignWorkspace =
    !!workspaceId &&
    (canonicalWorkspaceIdRef.current === null ||
      workspaceId !== canonicalWorkspaceIdRef.current);
  const workspaceFilesRef = useRef<WorkspaceFile[]>(workspaceFiles);
  workspaceFilesRef.current = workspaceFiles;
  const assetUrlsRef = useRef(new Map<string, string>());
  const assetPendingRef = useRef(new Set<string>());
  const editorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const selectionIdentityRef = useRef(0);
  const requestedPathRef = useRef<string | null | undefined>(requestedPath);
  requestedPathRef.current = requestedPath;
  // Prevents a workspace-ready rerender from starting a second open for the
  // same external request while the first one is still in flight.
  const requestedAttemptRef = useRef<string | null>(null);
  // The note open history behind Ctrl/Cmd+[ / ]. The stack itself is pure
  // (`notes/navHistory.ts`); it lives in a ref so recording a view change is
  // render-free, and the move handler is mirrored through a ref so the
  // keybindings never hold a stale guard/closure.
  const navHistoryRef = useRef<NoteNavHistory>(emptyNoteNavHistory());
  const moveNoteNavRef = useRef<(direction: "back" | "forward") => void>(
    () => {},
  );
  const rootRef = useRef<HTMLElement | null>(null);
  const mountedRef = useRef(true);
  const mobileReturnFocusRef = useRef<HTMLElement | null>(null);
  const [, bumpAssets] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    mountedRef.current = true;
    const root = rootRef.current;
    const observer =
      root && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            if (root?.closest("[hidden],[inert]")) {
              // Surface departure invalidates every in-flight selection even if
              // the user later returns before a response arrives.
              selectionRef.current += 1;
            }
          })
        : null;
    observer?.observe(document.body, {
      attributes: true,
      subtree: true,
      attributeFilter: ["hidden", "inert"],
    });
    return () => {
      // A late continuation must never select or navigate for an unmounted
      // Notes surface. Tokens are also invalidated so reads are discarded.
      observer?.disconnect();
      mountedRef.current = false;
      selectionRef.current += 1;
    };
  }, []);

  /**
   * App keeps Notes mounted but hidden/inert when another surface is active.
   * Background completions may retain their disk result, but must not select
   * a note or dispatch navigation for a surface the user already left.
   */
  function surfaceIsActive(): boolean {
    if (!mountedRef.current) return false;
    const root = rootRef.current;
    if (!root) return false;
    return !root.closest("[hidden],[inert]");
  }

  useEffect(() => {
    if (mobilePane !== "editor") return;
    const heading = editorHeadingRef.current;
    if (!heading) return;
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [activePath, mobilePane]);

  // The document-column preference was the last workspace UI state; Notes
  // always opens in the reading column now.
  // The note open history is workspace-scoped. Adopting a workspace (the
  // shell can switch Notes to a cloned/registered workspace while it stays
  // mounted) starts a fresh history, so Back can never open a path recorded
  // under a different workspace's tree.
  useEffect(() => {
    navHistoryRef.current = emptyNoteNavHistory();
  }, [workspaceId]);

  // Ctrl/Cmd+[ and Ctrl/Cmd+] walk the note open history. Notes stays mounted
  // behind other surfaces, so the binding is gated on it being the active one.
  useEffect(
    () =>
      installNoteNavKeys({
        onBack: () => moveNoteNavRef.current("back"),
        onForward: () => moveNoteNavRef.current("forward"),
        enabled: () => surfaceIsActive(),
      }),
    [],
  );

  // The ⋯ menu is two shapes of one set of items: a shadcn DropdownMenu at
  // ≥760px (Radix supplies arrows, typeahead, Escape and focus return) and a
  // bottom Sheet below (a focus-trapped dialog, Escape closes it). The sheet
  // is a plain button list, not a Radix menu, so it keeps the old behaviour of
  // focusing its first item on open.
  const noteActionsFirstRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!noteActionsOpen || !phone) return;
    noteActionsFirstRef.current?.focus();
  }, [noteActionsOpen, phone]);

  useEffect(() => {
    return () => {
      for (const url of assetUrlsRef.current.values()) {
        if (
          url.startsWith("blob:") &&
          typeof URL.revokeObjectURL === "function"
        ) {
          URL.revokeObjectURL(url);
        }
      }
      assetUrlsRef.current.clear();
    };
  }, []);

  async function refresh() {
    const [e, t, a] = await Promise.all([
      api.entries(),
      api.trashList(),
      // Alias metadata is additive: an adapter that cannot answer it (an old
      // server, a test double) leaves path-only resolution in place instead
      // of failing the whole refresh.
      typeof api.noteAliases === "function"
        ? api.noteAliases().catch(() => [] as NoteAliasEntry[])
        : ([] as NoteAliasEntry[]),
    ]);
    setEntries(e);
    setTrash(t);
    setNoteAliases(a);
  }
  useEffect(() => {
    void loadWorkspace();
    void loadLinkSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A shell-selected workspace can change while Notes stays mounted (for
  // example, browsing a newly cloned folder). Adopt it through the same
  // general-file listing used on mount; never retarget the canonical note APIs.
  useEffect(() => {
    const canonical = canonicalWorkspaceIdRef.current;
    const target = selectedWorkspaceId ?? canonical;
    if (!target || workspaceIdRef.current === target) return;
    void adoptWorkspace(target, canonical);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWorkspaceId]);
  /**
   * The reader adopts the workspace's actual `.obsidian/app.json` link format
   * when the API exposes it. Until that authoritative read succeeds the format
   * is unknown: unqualified links stay inert instead of being guessed, and a
   * failed read is retryable here rather than silently treated as the default.
   */
  async function loadLinkSettings() {
    if (typeof api.linkSettings !== "function") {
      setLinkSettingsStatus("unsupported");
      return;
    }
    setLinkSettingsStatus("loading");
    try {
      const settings = await api.linkSettings();
      if (!mountedRef.current) return;
      setLinkSettings(settings);
      setLinkSettingsError("");
      setLinkSettingsStatus("ready");
    } catch (error) {
      if (!mountedRef.current) return;
      setLinkSettings(null);
      setLinkSettingsError(
        (error as Error).message || "link settings are unavailable",
      );
      setLinkSettingsStatus("error");
    }
  }

  // Content search is deliberately separate from the path filter: one narrows
  // the tree, the other looks inside note text and reports its own failures.
  useEffect(() => {
    const q = contentQuery.trim();
    if (foreignWorkspace || q.length < 2) {
      setContentHits([]);
      setContentMeta(null);
      setContentError("");
      setSearching(false);
      return;
    }
    let live = true;
    setSearching(true);
    setContentError("");
    setContentMeta(null);
    const timer = setTimeout(() => {
      const run: Promise<void> =
        typeof api.searchNotes === "function"
          ? api.searchNotes(q).then((result) => {
              if (!live) return;
              setContentHits(result.hits);
              setContentMeta(result);
            })
          : // Legacy adapters expose only hit arrays; no completeness claim.
            api.search(q).then((hits) => {
              if (!live) return;
              setContentHits(hits);
              setContentMeta(null);
            });
      run
        .catch((e: Error) => {
          if (!live) return;
          setContentHits([]);
          setContentError(e.message || "Content search failed");
        })
        .finally(() => {
          if (live) setSearching(false);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentQuery, foreignWorkspace]);

  // The history target is fetched lazily: Notes visits that never open the
  // history view make no snapshot-workspace request at all.
  useEffect(() => {
    if (!historyOpen || historyTarget || historyLoading || historyError) return;
    void loadHistoryTarget();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyOpen]);

  async function action(fn: () => Promise<void>) {
    const generation = workspaceGenerationRef.current;
    pendingRef.current += 1;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      // A failure from an older workspace activation must not surface in the
      // newly selected workspace.
      if (workspaceGenerationRef.current === generation) {
        setError((e as Error).message);
      }
    } finally {
      pendingRef.current = Math.max(0, pendingRef.current - 1);
      if (
        pendingRef.current === 0 &&
        workspaceGenerationRef.current === generation
      ) {
        setBusy(false);
      }
    }
  }

  function beginSelection(): number {
    selectionRef.current += 1;
    return selectionRef.current;
  }

  function selectionCurrent(token: number): boolean {
    return selectionRef.current === token;
  }

  /**
   * Visible record identity, separate from navigation eligibility. Surface
   * departure invalidates late navigation but does not select another record.
   */
  function beginSelectionIdentity(): number {
    selectionIdentityRef.current += 1;
    return selectionIdentityRef.current;
  }

  function selectionIdentityCurrent(token: number): boolean {
    return selectionIdentityRef.current === token;
  }

  /**
   * Keep the shell's URL selection in sync without editing App. The owner
   * workspace is written explicitly so a canonical note never keeps a foreign
   * workspace id (or vice versa) from whatever happened to be in the URL.
   * `force` runs the write even while the workspace surface is hidden behind
   * another page — the strip's create lands a note page whose tab is active
   * by the time the write matters, and the URL must follow it.
   */
  function syncUrl(
    notePath?: string,
    replace = false,
    ownerWorkspaceId?: string | null,
    force = false,
  ) {
    if (!surfaceIsActive() && !force) return;
    const current = readLocation(new URL(window.location.href));
    const owner =
      ownerWorkspaceId === undefined ? current.workspaceId : ownerWorkspaceId;
    const before = window.location.href;
    localPathRef.current = notePath ?? null;
    localWorkspaceIdRef.current = owner ?? null;
    writeLocation(
      {
        surface: "Notes",
        ...(owner ? { workspaceId: owner } : {}),
        ...(notePath ? { path: notePath } : {}),
      },
      replace,
    );
    if (window.location.href !== before) {
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }

  /** Record a note view change in the Ctrl/Cmd+[ / ] note open history. */
  function recordNoteView(path: string) {
    navHistoryRef.current = recordNoteOpen(navHistoryRef.current, path);
  }

  /**
   * A note view change actually landed on screen (post-read, post-selection
   * and surface guards). Ordinary opens record; history moves commit their
   * cursor ONLY here, so a failed read or an invalidated pending navigation
   * leaves the stack exactly where it was. A pane focus switch is not an
   * open: it records nothing (the history records the focused pane's opens).
   */
  function noteLanded(
    path: string,
    options?: {
      fromNavHistory?: boolean;
      switchFocus?: boolean;
      onLanded?: (path: string) => void;
    },
  ) {
    if (options?.fromNavHistory) {
      options.onLanded?.(path);
    } else if (!options?.switchFocus) {
      recordNoteView(path);
    }
  }

  /**
   * Back/forward through the recorded note opens. The stack moves only when
   * the reopened target lands on screen (`onLanded`); the reopened target is
   * marked `fromNavHistory` so it never records a fresh entry.
   */
  function moveNoteNav(direction: "back" | "forward") {
    const move =
      direction === "back"
        ? noteNavBack(navHistoryRef.current)
        : noteNavForward(navHistoryRef.current);
    if (!move) return;
    void openPath(move.path, {
      fromNavHistory: true,
      onLanded: () => {
        navHistoryRef.current = move.history;
      },
    });
  }
  moveNoteNavRef.current = moveNoteNav;

  async function openPath(
    targetPath: string,
    options?: {
      keepHistory?: boolean;
      fromNavHistory?: boolean;
      onLanded?: (path: string) => void;
      /**
       * A pane focus switch loads the pane's note without touching the nav
       * history; the pane keeps its own editing state across focus moves.
       */
      switchFocus?: boolean;
    },
  ) {
    // A route change is a save point: issue and await the pending write for
    // the note being left BEFORE the read for the next page starts, so the
    // draft can never be orphaned by the switch.
    if (dirtyNow()) await flushSave("force");
    const token = beginSelection();
    beginSelectionIdentity();
    setDirectoryFilter(null);
    const canonicalId = canonicalWorkspaceIdRef.current;
    const currentId = workspaceIdRef.current;
    // The Markdown note API is canonical-relative. With a positively known
    // canonical identity only an equal current workspace may use it. When
    // discovery failed, only an un-adopted Notes surface (no workspace id) may
    // use canonical notes; any adopted workspace fails closed to its file route.
    const noteApiIsScoped =
      canonicalId !== null ? currentId === canonicalId : currentId === null;
    await action(async () => {
      if (isNotePath(targetPath) && noteApiIsScoped) {
        setNoteLimit(null);
        const read = await readNoteBounded(targetPath);
        if (!selectionCurrent(token)) return;
        if (!surfaceIsActive()) return;
        if (!read.note) {
          // Over the note-read ceiling: show the authoritative size and limit
          // instead of an editor whose bytes were never read.
          setNote(null);
          setGeneralFile(null);
          setPreview(false);
          setForm(null);
          setView("files");
          setHistoryOpen(false);
          setMobilePane("editor");
          setNoteLimit({
            path: targetPath,
            size: read.limited?.size ?? null,
            limit: read.limited?.limit ?? NOTE_READ_MAX_UI,
          });
          syncUrl(targetPath, false, canonicalId ?? undefined);
          dispatchTab({
            type: "openOrFocus",
            ref: { kind: "note", path: targetPath },
          });
          noteLanded(targetPath, options);
          return;
        }
        const next = read.note;
        // A rename answered this read with its recorded redirect (spec
        // §1/Q17): the loader follows it ONCE. The pending tab is renamed in
        // place and the URL is replaced rather than pushed, so Back cannot
        // bounce between the old path and its redirect.
        const followedMove = next.path !== targetPath;
        if (followedMove) {
          dispatchTab({ type: "rename", from: targetPath, to: next.path });
        }
        setNote(next);
        setGeneralFile(null);
        setPreview(false);
        setForm(null);
        setView("files");
        setMobilePane("editor");
        if (!options?.keepHistory) setHistoryOpen(false);
        syncUrl(next.path, followedMove, canonicalId ?? undefined);
        dispatchTab({
          type: "openOrFocus",
          ref: { kind: "note", path: next.path },
        });
        noteLanded(next.path, options);
        return;
      }
      setNoteLimit(null);

      let id = currentId;
      if (!id) {
        // Deep links can ask for a general file before the mount-time
        // workspace lookup finishes. Resolve once here instead of failing.
        try {
          const workspace = await api.workspace();
          id = workspace.id;
          setWorkspaceId(id);
          setHistoryTarget({ id, name: workspace.name });
          void loadWorkspaceFiles(id);
        } catch (e) {
          throw new Error(
            (e as Error).message ||
              "Workspace files are unavailable: no workspace is registered.",
          );
        }
      }
      if (typeof api.file !== "function") {
        throw new Error("This workspace does not expose file bytes.");
      }
      if (!id) {
        throw new Error("Workspace files are unavailable.");
      }
      // Authoritative metadata decides kind and bound before any byte read;
      // the listing is only a fallback for adapters without metadata.
      const declared = workspaceFilesRef.current.find(
        (file) => file.path === targetPath,
      );
      let metadata: WorkspaceFileMetadata | null = null;
      if (typeof api.fileMetadata === "function") {
        metadata = await api.fileMetadata(id, targetPath);
      }
      const descriptor: FileFacts | null = metadata ?? declared ?? null;
      const asWorkspaceFile = (): WorkspaceFile => ({
        path: descriptor?.path ?? targetPath,
        kind: descriptor?.kind ?? "text",
        size: descriptor?.size ?? 0,
        mediaType: descriptor?.mediaType ?? "application/octet-stream",
        revision: declared?.revision ?? metadata?.revision ?? "",
      });
      const readLimit =
        descriptor?.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;

      if (
        descriptor &&
        (isActiveFormat(descriptor) ||
          (descriptor.kind === "binary" && !isSafeImage(descriptor)))
      ) {
        // Active formats and ordinary binaries are download-only: never read
        // unbounded bytes into the page just to say there is no preview.
        if (!selectionCurrent(token)) return;
        if (!surfaceIsActive()) return;
        setNote(null);
        setGeneralFile({
          file: asWorkspaceFile(),
          workspaceId: id,
          bytes: new Uint8Array(),
          text: null,
          tooLarge: false,
          limit: null,
          downloadOnly: true,
          bytesLoaded: false,
          newline: "lf",
          editBlocked: null,
        });
        setPreview(false);
        setForm(null);
        setHistoryOpen(false);
        setView("files");
        setMobilePane("editor");
        syncUrl(descriptor.path, false, id);
        return;
      }
      if (descriptor && descriptor.size > readLimit) {
        if (!selectionCurrent(token)) return;
        if (!surfaceIsActive()) return;
        setNote(null);
        setGeneralFile({
          file: asWorkspaceFile(),
          workspaceId: id,
          bytes: new Uint8Array(),
          text: null,
          tooLarge: true,
          limit: { size: descriptor.size, limit: readLimit },
          downloadOnly: false,
          bytesLoaded: false,
          newline: "lf",
          editBlocked: null,
        });
        setPreview(false);
        setForm(null);
        setHistoryOpen(false);
        setView("files");
        setMobilePane("editor");
        syncUrl(descriptor.path, false, id);
        return;
      }

      let contents: WorkspaceFileContents;
      try {
        contents =
          typeof api.fileBounded === "function"
            ? await api.fileBounded(id, targetPath, readLimit)
            : await api.file(id, targetPath);
      } catch (error) {
        const over = tooLargeDetail(error, readLimit);
        if (!over) throw error;
        if (!selectionCurrent(token)) return;
        if (!surfaceIsActive()) return;
        setNote(null);
        setGeneralFile({
          file: asWorkspaceFile(),
          workspaceId: id,
          bytes: new Uint8Array(),
          text: null,
          tooLarge: true,
          limit: over,
          downloadOnly: false,
          bytesLoaded: false,
          newline: "lf",
          editBlocked: null,
        });
        setPreview(false);
        setForm(null);
        setHistoryOpen(false);
        setView("files");
        setMobilePane("editor");
        syncUrl(targetPath, false, id);
        return;
      }
      if (!selectionCurrent(token)) return;
      if (!surfaceIsActive()) return;
      const active = isActiveFormat(contents.file);
      const limit =
        contents.file.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
      const tooLarge = contents.file.size > limit;
      const decoded =
        contents.file.kind === "text" && !tooLarge && !active
          ? decodeEditableText(contents.bytes)
          : null;
      const mixedNewlines = decoded?.newline === "mixed";
      const text = decoded && !mixedNewlines ? decoded.text : null;
      setNote(null);
      setGeneralFile({
        file: contents.file,
        workspaceId: id,
        bytes: contents.bytes,
        text,
        tooLarge,
        limit: tooLarge ? { size: contents.file.size, limit } : null,
        downloadOnly:
          active ||
          (contents.file.kind === "binary" && !isSafeImage(contents.file)),
        bytesLoaded: true,
        newline: decoded?.newline ?? "lf",
        editBlocked: mixedNewlines
          ? "This file mixes LF and CRLF line endings, so the text editor cannot preserve its exact bytes."
          : null,
      });
      setPreview(false);
      setForm(null);
      setHistoryOpen(false);
      setView("files");
      setMobilePane("editor");
      syncUrl(contents.file.path, false, id);
      setWorkspaceFiles((current) =>
        current.some((file) => file.path === contents.file.path)
          ? current
          : [...current, contents.file],
      );
    });
  }

  function requestOpen(targetPath: string) {
    void openPath(targetPath);
  }

  /** The explorer is shared by every surface: opening from it enters Notes. */
  function openFromExplorer(targetPath: string) {
    const current = readLocation(new URL(window.location.href));
    if (current.surface !== "Notes") {
      writeLocation({
        surface: "Notes",
        ...(current.workspaceId ? { workspaceId: current.workspaceId } : {}),
        path: targetPath,
      });
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    requestOpen(targetPath);
  }

  // The daily-note block stays server-side: POST /api/daily and the
  // Daily/YYYY-MM-DD.md convention. No rail control calls it since the
  // "Today's note" button was removed; restoring one is a single api.daily()
  // call here.

  /**
   * Snapshots are addressed by workspace id while the Notes API is
   * workspace-relative, so the canonical notes workspace is read once, the
   * first time the history view opens, straight from the existing API.
   */
  async function loadHistoryTarget() {
    const generation = workspaceGenerationRef.current;
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const current = canonicalWorkspaceIdRef.current ?? workspaceIdRef.current;
      const workspace = current
        ? { id: current, name: historyTarget?.name ?? current }
        : await api.workspace();
      if (workspaceGenerationRef.current !== generation) return;
      if (!canonicalWorkspaceIdRef.current) {
        canonicalWorkspaceIdRef.current = workspace.id;
      }
      workspaceIdRef.current = workspace.id;
      setWorkspaceId(workspace.id);
      setHistoryTarget({ id: workspace.id, name: workspace.name });
      await loadWorkspaceFiles(workspace.id);
      if (workspaceGenerationRef.current === generation) {
        setWorkspaceReadyId(workspace.id);
      }
    } catch (e) {
      if (workspaceGenerationRef.current === generation) {
        setHistoryError((e as Error).message || "Workspace unavailable");
      }
    } finally {
      setHistoryLoading(false);
    }
  }

  async function loadWorkspace() {
    const generation = workspaceGenerationRef.current;
    let canonicalId: string | null = null;
    let canonicalName = "";
    let discoveryFailure = "";
    try {
      const workspace = await api.workspace();
      canonicalId = workspace.id;
      canonicalName = workspace.name;
      canonicalWorkspaceIdRef.current = workspace.id;
      setDiscoveryError("");
    } catch (e) {
      // A failed lookup never authorizes the canonical note API for an
      // explicitly selected workspace; it only falls back to that workspace's
      // general-file route.
      discoveryFailure =
        (e as Error).message ||
        "The canonical Notes workspace could not be discovered.";
      setDiscoveryError(discoveryFailure);
    }
    if (workspaceGenerationRef.current !== generation) {
      // A newer selection already adopted a workspace while discovery was in
      // flight; do not overwrite it.
      setWorkspaceSettled(true);
      setLoading(false);
      return;
    }
    const selected = selectedWorkspaceIdRef.current;
    const target =
      selected !== null && selected !== canonicalId
        ? selected
        : (canonicalId ?? null);
    try {
      if (target !== null && target !== canonicalId) {
        await adoptWorkspace(target, canonicalId);
      } else if (target !== null) {
        workspaceIdRef.current = target;
        setWorkspaceId(target);
        setHistoryTarget({ id: target, name: canonicalName });
        try {
          await refresh();
        } catch (e) {
          if (
            workspaceGenerationRef.current === generation &&
            workspaceIdRef.current === target
          ) {
            setEntries([]);
            setTrash([]);
            setError((e as Error).message);
          }
        }
        if (workspaceGenerationRef.current !== generation) return;
        await loadWorkspaceFiles(target);
        if (
          workspaceGenerationRef.current === generation &&
          workspaceIdRef.current === target
        ) {
          setWorkspaceReadyId(target);
        }
      } else {
        // No selected workspace and no discovered canonical identity: keep the
        // canonical Notes tree usable, but do not acknowledge a file listing.
        try {
          await refresh();
        } catch (e) {
          if (workspaceGenerationRef.current === generation) {
            setEntries([]);
            setTrash([]);
            setError((e as Error).message);
          }
        }
        if (workspaceGenerationRef.current === generation) {
          setWorkspaceReadyId(null);
        }
      }
    } finally {
      setWorkspaceSettled(true);
      setLoading(false);
    }
  }

  /**
   * Adopt a shell-selected workspace as a full activation transition. The old
   * editor, form, confirmation, preview and history are detached and every
   * outstanding read/command token is invalidated.
   */
  async function adoptWorkspace(id: string, canonicalId: string | null) {
    workspaceGenerationRef.current += 1;
    const generation = workspaceGenerationRef.current;
    beginSelection();
    beginSelectionIdentity();
    pendingRef.current = 0;
    setBusy(false);
    // Make immediate async continuations observe the detached editor.
    noteRef.current = null;
    generalRef.current = null;
    activePathRef.current = undefined;
    paneOwnTextRef.current.clear();
    localPathRef.current = null;
    localWorkspaceIdRef.current = null;
    requestedAttemptRef.current = null;
    setNote(null);
    // The open page set is NOT reset here (it lives in the shell now): the
    // adoption retargets the notes machinery's listing, it does not navigate.
    // Wiping the tabs would also flip the shell's visible page behind the
    // active tab's back — the model's only navigation. Pages that no longer
    // resolve under a future per-workspace restore are dropped by task 6's
    // resolve-then-drop rule instead.
    setGeneralFile(null);
    setNoteLimit(null);
    setPreview(false);
    setForm(null);
    setConfirm(null);
    setHistoryOpen(false);
    setHistoryError("");
    setError("");
    setMessage("");
    setView("files");
    setDirectoryFilter(null);
    setQuery("");
    setFolderMenu(null);
    workspaceIdRef.current = id;
    setWorkspaceId(id);
    setHistoryTarget({
      id,
      name: historyTarget?.id === id ? historyTarget.name : id,
    });
    setWorkspaceFiles([]);
    workspaceFilesRef.current = [];
    setFilesCursor(null);
    setFilesWarnings([]);
    setFilesRetry(null);
    setFilesLoadingMore(false);
    setListingError("");
    setListingState("loading");
    if (canonicalId !== null && id === canonicalId) {
      try {
        await refresh();
      } catch (e) {
        if (workspaceGenerationRef.current === generation) {
          setEntries([]);
          setTrash([]);
          setError((e as Error).message);
        }
      }
    } else {
      setEntries([]);
      setTrash([]);
    }
    await loadWorkspaceFiles(id);
    setWorkspaceSettled(true);
    setLoading(false);
    if (workspaceGenerationRef.current === generation) {
      setWorkspaceReadyId(id);
    }
  }

  /**
   * Bounded first page of the ordinary-file listing, or one explicit
   * continuation. The request is bound to the workspace it was issued for: a
   * completion that arrives after the surface adopted another workspace is
   * dropped, and a failed first page is an error with retry, never an empty or
   * stale-success listing.
   */
  async function loadWorkspaceFiles(
    id: string,
    options: { cursor?: string | null; append?: boolean } = {},
  ): Promise<boolean> {
    const append = options.append === true;
    const token = ++listingRequestRef.current;
    const isCurrent = () =>
      token === listingRequestRef.current && workspaceIdRef.current === id;
    if (workspaceIdRef.current === id) {
      if (append) setFilesLoadingMore(true);
      else setListingState("loading");
      setListingError("");
    }
    try {
      if (typeof api.filesPage === "function") {
        const result = await api.filesPage(id, {
          ...(options.cursor ? { cursor: options.cursor } : {}),
          limit: FILE_PAGE_SIZE,
        });
        if (!isCurrent()) return false;
        setWorkspaceFiles((current: WorkspaceFile[]) => {
          const merged = append ? [...current, ...result.files] : result.files;
          const seen = new Set<string>();
          return merged.filter((file) => {
            if (seen.has(file.path)) return false;
            seen.add(file.path);
            return true;
          });
        });
        setFilesCursor(result.nextCursor ?? null);
        setFilesWarnings((current: WorkspaceFileWarning[]) => {
          const merged = append
            ? [...current, ...result.warnings]
            : result.warnings;
          const seen = new Set<string>();
          return merged.filter((warning) => {
            const key = `${warning.path}:${warning.reason}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
        });
        setFilesRetry(null);
      } else if (typeof api.files === "function") {
        const all = await api.files(id);
        if (!isCurrent()) return false;
        setWorkspaceFiles(all);
        setFilesCursor(null);
        setFilesWarnings([]);
        setFilesRetry(null);
      } else {
        throw new Error("This workspace does not expose a file listing.");
      }
      setListingState("ready");
      setListingError("");
      return true;
    } catch (e) {
      if (isCurrent()) {
        // Keep the failed request's cursor and append mode so retrying a
        // continuation appends instead of silently restarting at page one. A
        // failed first page is unavailable, not empty: never leave the previous
        // workspace's files, or an "empty workspace" claim, in place.
        setFilesRetry({ cursor: options.cursor ?? null, append });
        setListingError(
          (e as Error).message || "Workspace files are unavailable.",
        );
        if (!append) {
          setWorkspaceFiles([]);
          workspaceFilesRef.current = [];
          setFilesCursor(null);
          setFilesWarnings([]);
          setListingState("error");
        }
      }
      return false;
    } finally {
      if (isCurrent()) setFilesLoadingMore(false);
    }
  }

  /** Retry the request that failed, with its own cursor and append mode. */
  function retryListing() {
    const id = workspaceIdRef.current;
    if (!id) return;
    void loadWorkspaceFiles(id, filesRetry ?? { cursor: null });
  }

  /** Deliberate continuation: the next bounded page, appended in place. */
  function loadMoreFiles() {
    const id = workspaceIdRef.current;
    if (!id || !filesCursor || filesLoadingMore) return;
    void loadWorkspaceFiles(id, { cursor: filesCursor, append: true });
  }

  /**
   * A successful restore only reconciles the editor when the same note is
   * still selected. It never navigates: the selection and URL stay wherever
   * the user actually went while apply was in flight. The editor resets to
   * the restored bytes.
   */
  /**
   * Reconciliation reads use the same bounded note read as the editor. The
   * metadata probe is deliberately re-run for every reconcile: a target that
   * grew past the limit or disappeared during the restore is refused before
   * any byte request, not discovered by buffering it.
   */
  async function readNoteForReconcile(notePath: string): Promise<Note> {
    const read = await readNoteBounded(notePath);
    if (!read.note) {
      const size = read.limited?.size;
      const limit = read.limited?.limit ?? NOTE_READ_MAX_UI;
      throw new Error(
        size === null || size === undefined
          ? `Note is over the ${limit}-byte note-read limit`
          : `Note is ${size} bytes, over the ${limit}-byte note-read limit`,
      );
    }
    return read.note;
  }

  /**
   * Canonical note reconciliation is only valid when the current workspace is
   * positively the canonical one. Checking the live refs (not the rendered
   * `foreignWorkspace`) closes the transition window where the shell already
   * changed the selected workspace but the surface has not re-rendered yet.
   */
  function canonicalWorkspaceIsCurrent(): boolean {
    const canonical = canonicalWorkspaceIdRef.current;
    return canonical !== null && workspaceIdRef.current === canonical;
  }

  /** Live-ref mirror of `foreignWorkspace` for async canonical-only commands. */
  function foreignWorkspaceNow(): boolean {
    const canonical = canonicalWorkspaceIdRef.current;
    return (
      workspaceIdRef.current !== null &&
      (canonical === null || workspaceIdRef.current !== canonical)
    );
  }

  async function handleRestored(_snapshot: Snapshot, info: { path?: string }) {
    const restoredPath = info.path;
    if (!restoredPath) return;
    if (!canonicalWorkspaceIsCurrent()) return;
    if (noteRef.current?.path !== restoredPath) return;
    const token = selectionRef.current;
    let next: Note;
    try {
      next = await readNoteForReconcile(restoredPath);
    } catch {
      return;
    }
    if (!selectionCurrent(token) || noteRef.current?.path !== restoredPath) {
      return;
    }
    setNote(next);
  }

  /** Reconcile the editor with the restored bytes after an uncertain apply. */
  async function handleRestoreUncertain(restoredPath?: string) {
    const target = restoredPath ?? noteRef.current?.path;
    if (!target || noteRef.current?.path !== target) return;
    if (!canonicalWorkspaceIsCurrent()) return;
    const token = selectionRef.current;
    let next: Note;
    try {
      next = await readNoteForReconcile(target);
    } catch {
      return;
    }
    if (!selectionCurrent(token) || noteRef.current?.path !== target) return;
    setNote(next);
  }

  function openHistory() {
    setPreview(false);
    setHistoryOpen(true);
  }

  function begin(kind: "note" | "folder" | "rename", folderPrefix?: string) {
    // Canonical note/folder creation is never offered for a selected foreign
    // workspace, including from the empty-editor shortcut or keyboard.
    if (foreignWorkspace) return;
    if (kind === "rename") {
      if (!note) return;
      setForm(kind);
      setPath(note.path);
      setError("");
      setMobilePane("editor");
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      mobileReturnFocusRef.current = document.activeElement;
    }
    setForm(kind);
    // A folder-scoped "New folder" opens the form pre-filled with that
    // folder's path prefix; the user completes the name.
    setPath(
      kind === "folder" && folderPrefix
        ? `${folderPrefix.replace(/\/+$/, "")}/`
        : "",
    );
    setError("");
    // Creation forms live in the editor pane; reveal that pane on phones
    // instead of rendering an unreachable form behind the focused file rail.
    setMobilePane("editor");
  }

  /**
   * Create-on-link: an unresolved wikilink in the preview asks "Create
   * note?" and reuses this surface's create-note form, pre-filled with the
   * destination the link itself expects — derived from the target exactly as
   * typed, this note's path and the vault's authoritative link settings
   * (`deriveCreatePath`: `[[Foo]]` under relative settings from
   * `Folder/Bar.md` creates `Folder/Foo.md`; `[[../Foo]]` is contained to the
   * workspace root). Submitting creates the note at that path (the existing
   * `submit()` flow) and navigates to it — so the clicked wikilink, the new
   * note's backlink, already points at it and the source text needs no
   * rewrite. A target with no derivable destination (unknown settings for an
   * unqualified name, or traversal out of the workspace) is refused instead
   * of guessed.
   */
  function createFromLink(target: string) {
    if (foreignWorkspace || foreignWorkspaceNow()) return;
    const name = target.trim();
    if (!name) return;
    const currentPath = noteRef.current?.path ?? activePathRef.current;
    const settings = linkSettingsStatus === "ready" ? linkSettings : null;
    const derived = deriveCreatePath(
      name,
      currentPath,
      settings,
      notePaths,
      aliasMap,
    );
    if (!derived) {
      // Ambiguity is not absence: refuse visibly rather than create a note
      // the original link would still not resolve to.
      const reason = settings
        ? resolveObsidianNote(name, notePaths, currentPath, settings, aliasMap)
            .reason
        : "missing";
      setError(
        reason === "ambiguous"
          ? `Cannot create “${name}”: that name already matches more than one note, so the link would stay ambiguous.`
          : reason === "resolved"
            ? `Cannot create “${name}”: a note already resolves to this link.`
            : settings
              ? `Cannot create “${name}” from here: the target would leave the workspace.`
              : `Cannot create “${name}”: the vault's Obsidian link settings are not known yet, so an unqualified link could point at a different note.`,
      );
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      mobileReturnFocusRef.current = document.activeElement;
    }
    setForm("note");
    setPath(derived);
    setError("");
    setMessage("");
    setMobilePane("editor");
  }

  function returnToFiles() {
    setForm(null);
    setMobilePane("files");
    const target = mobileReturnFocusRef.current;
    if (target && document.contains(target)) {
      window.setTimeout(() => target.focus(), 0);
    }
  }

  function closeForm() {
    setForm(null);
    if (!noteRef.current && !generalRef.current) {
      setMobilePane("files");
      const target = mobileReturnFocusRef.current;
      if (target && document.contains(target)) {
        window.setTimeout(() => target.focus(), 0);
      }
    }
  }

  // Deep links, browser back/forward and Review requests all arrive as a
  // requestedPath.
  useEffect(() => {
    if (!requestedPath) {
      requestedAttemptRef.current = null;
      return;
    }
    if (!workspaceSettled) return;
    // A shell-selected workspace must finish loading before a path may be
    // resolved; otherwise a destination would be requested from the canonical
    // workspace first and silently browse the wrong files.
    const expectedWorkspace =
      selectedWorkspaceId ?? canonicalWorkspaceIdRef.current;
    if (expectedWorkspace && workspaceReadyId !== expectedWorkspace) return;
    const requestWorkspace =
      selectedWorkspaceId ?? canonicalWorkspaceIdRef.current;
    const activeOwner = noteRef.current
      ? canonicalWorkspaceIdRef.current
      : (generalRef.current?.workspaceId ?? null);
    const localSame =
      requestedPath === localPathRef.current &&
      (requestWorkspace === null ||
        localWorkspaceIdRef.current === null ||
        requestWorkspace === localWorkspaceIdRef.current);
    const activeSame =
      requestedPath === activePathRef.current &&
      (requestWorkspace === null ||
        activeOwner === null ||
        requestWorkspace === activeOwner);
    if (localSame || activeSame) {
      onOpened?.();
      return;
    }
    const requestIdentity = workspacePathKey(requestWorkspace, requestedPath);
    if (requestedAttemptRef.current === requestIdentity) {
      onOpened?.();
      return;
    }
    // A cloned-folder deep link is a directory, not a file. Reveal its subtree
    // instead of asking a byte endpoint to read a directory as a file. Wait for
    // a real listing; a failed listing is an error with retry, never an empty
    // success or a guessed file read.
    if (!isNotePath(requestedPath) && listingState !== "ready") {
      return;
    }
    const normalized = requestedPath.replace(/\/+$/, "");
    const files = workspaceFilesRef.current;
    const exactFile = files.some(
      (file: WorkspaceFile) => file.path === requestedPath,
    );
    const directoryPrefix =
      normalized.length > 0 &&
      files.some((file: WorkspaceFile) =>
        file.path.startsWith(normalized + "/"),
      );
    if (!isNotePath(requestedPath) && !exactFile && directoryPrefix) {
      requestedAttemptRef.current = requestIdentity;
      localPathRef.current = null;
      localWorkspaceIdRef.current = null;
      setView("files");
      setDirectoryFilter(normalized || null);
      setQuery("");
      setMobilePane("files");
      onOpened?.();
      return;
    }
    requestedAttemptRef.current = requestIdentity;
    // An external request to the file already open is not a reload.
    localPathRef.current = null;
    localWorkspaceIdRef.current = null;
    let live = true;
    void openPath(requestedPath).finally(() => {
      if (live) onOpened?.();
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    requestedPath,
    selectedWorkspaceId,
    workspaceReadyId,
    workspaceSettled,
    listingState,
  ]);

  // The repository utility hands the shell an actual workspace-relative folder.
  // Reveal that subtree in the selected workspace's listing without pretending
  // the folder itself is a readable file.
  useEffect(() => {
    if (!revealPath || !workspaceSettled) return;
    if (selectedWorkspaceId && workspaceReadyId !== selectedWorkspaceId) return;
    if (listingState !== "ready") return;
    const normalized = revealPath === "." ? "" : revealPath.replace(/\/+$/, "");
    localPathRef.current = null;
    localWorkspaceIdRef.current = null;
    setView("files");
    setDirectoryFilter(normalized || null);
    setQuery("");
    setMobilePane("files");
    onOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    revealPath,
    selectedWorkspaceId,
    workspaceReadyId,
    workspaceSettled,
    listingState,
  ]);

  async function submit() {
    if (foreignWorkspace || foreignWorkspaceNow()) {
      setError(
        "Canonical note creation is unavailable while browsing this workspace.",
      );
      return;
    }
    const generation = workspaceGenerationRef.current;
    const token = beginSelection();
    const identity = selectionIdentityRef.current;
    const destination = path;
    const renameSource = form === "rename" ? note : null;
    await action(async () => {
      if (form === "rename") {
        if (!renameSource) return;
        // Renaming a note whose draft is not on disk would move the OLD
        // bytes and then reconcile the draft away: write first, or stop.
        const settled = await settleDraft();
        if (!settled) return;
        const old = settled;
        const renamed = await api.rename(old, destination);
        const requestedOther =
          !!requestedPathRef.current && requestedPathRef.current !== old.path;
        // Rename reconciliation across panes runs INDEPENDENT of foreground
        // navigation: every pane displaying the old path follows the rename —
        // a retained pane left identifying as the old path would 404 on
        // activation ("Note not found") — and each such pane body carries its
        // retained source to the new identity (PaneBody) on the SERVER's
        // returned authoritative bytes (the moved-note pass may rewrite the
        // note's own links). No navigation is implied: only paths that
        // matched the rename move.
        dispatchTab({ type: "rename", from: old.path, to: renamed.path });
        setPaneRename({
          from: old.path,
          to: renamed.path,
          seq: (paneRenameSeqRef.current += 1),
          content: renamed.content,
          revision: renamed.revision,
        });
        const sameIdentity =
          workspaceGenerationRef.current === generation &&
          selectionIdentityCurrent(identity) &&
          noteRef.current?.path === old.path &&
          (selectedWorkspaceIdRef.current === null ||
            workspaceIdRef.current === canonicalWorkspaceIdRef.current) &&
          !requestedOther;
        const foreground =
          sameIdentity && selectionCurrent(token) && surfaceIsActive();
        if (sameIdentity) {
          // Reconcile the mounted editor to the renamed identity even after
          // surface departure. This changes no URL and emits no navigation.
          setNote(renamed);
          setPreview(false);
          setHistoryOpen(false);
        }
        if (foreground) {
          syncUrl(
            renamed.path,
            true,
            canonicalWorkspaceIdRef.current ?? undefined,
          );
          setMessage(isDemo ? "Renamed in browser" : "Renamed on disk");
        }
      } else if (form === "folder") {
        // A folder-scoped "New folder" arrives with a trailing slash pre-fill;
        // folders are stored without one.
        await api.folder(destination.replace(/\/+$/, ""));
        if (
          workspaceGenerationRef.current !== generation ||
          !selectionCurrent(token) ||
          !surfaceIsActive()
        ) {
          return;
        }
        setMessage(
          isDemo ? "Folder created in browser" : "Folder created on disk",
        );
        setMobilePane("files");
      } else {
        const created = await api.create(destination);
        if (!landCreatedNote(created, generation, token)) {
          if (!surfaceIsActive()) setForm(null);
          return;
        }
      }
      setForm(null);
      // Keep `busy` scoped to the mutation itself: an ordinary post-create
      // refresh must not leave a spinner up while the editor is already live.
      if (workspaceGenerationRef.current === generation) {
        void refresh().catch((e) => setError((e as Error).message));
      }
    });
  }

  /**
   * Land the server's created note exactly the way the note form always did:
   * open it in the focused editor, sync the URL, record the nav-history
   * entry. Shared by the immediate create paths (header `+`, the create rows,
   * the folder menus) and the note form (create-from-link). Returns false
   * when the creation must be dropped (a newer selection/generation — or the
   * surface went inactive, unless the create comes from the strip's `+`,
   * whose new tab is active and therefore visible even while the notes page
   * was not the shell's projection a moment ago).
   */
  function landCreatedNote(
    created: Note,
    generation: number,
    token: number,
    options?: { fromActiveTab?: boolean },
  ): boolean {
    if (
      workspaceGenerationRef.current !== generation ||
      !selectionCurrent(token)
    ) {
      return false;
    }
    if (!surfaceIsActive() && !options?.fromActiveTab) return false;
    setNote(created);
    dispatchTab({
      type: "openOrFocus",
      ref: { kind: "note", path: created.path },
    });
    setNoteLimit(null);
    beginSelectionIdentity();
    setGeneralFile(null);
    setPreview(false);
    setHistoryOpen(false);
    setMobilePane("editor");
    syncUrl(
      created.path,
      false,
      canonicalWorkspaceIdRef.current ?? undefined,
      options?.fromActiveTab,
    );
    // The created note is a note view change like any other, so Back from
    // it returns to where the create was triggered. The unresolved-path
    // CLICK behind the create-from-link form records nothing — it only
    // opened that form.
    recordNoteView(created.path);
    setMessage(isDemo ? "Created in browser" : "Created on disk");
    return true;
  }

  /**
   * Create a note in ONE click: generate `Untitled.md`, `Untitled 2.md`, …
   * from the loaded vault (never an existing name), create it, and open it in
   * the editor. No path form. The server's create also refuses to overwrite,
   * so the generated name and the API agree on "never overwrite". A create
   * from the strip's `+` (`fromActiveTab`) is explicit intent in the current
   * page context: it lands even while the notes page was hidden behind
   * another page's tab.
   */
  async function createNoteImmediate(
    folder: string,
    options?: { fromActiveTab?: boolean; type?: NoteType },
  ) {
    if (foreignWorkspace || foreignWorkspaceNow()) {
      setError(
        "Canonical note creation is unavailable while browsing this workspace.",
      );
      return;
    }
    const target = folder.trim().replace(/\/+$/, "");
    const name = pickUntitledName(
      namesInFolder(entries, workspaceFiles, target),
    );
    const destination = target ? `${target}/${name}` : name;
    if (!isSafeNotePath(destination)) {
      setError("That location cannot hold a new note.");
      return;
    }
    // Opening a new page is a route change: flush the note being left first.
    if (dirtyNow()) await flushSave("force");
    const generation = workspaceGenerationRef.current;
    const token = beginSelection();
    await action(async () => {
      const created = await api.create(
        destination,
        "",
        undefined,
        options?.type,
      );
      if (!landCreatedNote(created, generation, token, options)) return;
      if (workspaceGenerationRef.current === generation) {
        void refresh().catch((e) => setError((e as Error).message));
      }
    });
  }

  /** The folder row's hover "+": one menu per tree. Radix owns open/close and
      reports both through onOpenChange; the state stays "which folder", so the
      same shape survives Escape, outside clicks and item selection. Opening a
      folder menu closes the rail Create menu (the two "+" menus stay mutually
      exclusive, so "New note"/"New folder" can never duplicate accessible
      names in the tree at once). */
  function setFolderAddMenu(folderPath: string, open: boolean) {
    if (open) setCreateMenu(false);
    setFolderMenu((current) =>
      open ? folderPath : current === folderPath ? null : current,
    );
  }

  /** "New note" in a folder menu: create immediately inside that folder. */
  function createNoteInFolder(folder: string) {
    setFolderMenu(null);
    void createNoteImmediate(folder);
  }

  /** "New folder" in a folder menu: the form, scoped to that folder. */
  function newFolderInFolder(folder: string) {
    setFolderMenu(null);
    begin("folder", folder);
  }

  function switchView(next: "files" | "trash" | "sessions") {
    if (next === "files") {
      setView("files");
      return;
    }
    setFolderMenu(null);
    if (next === "sessions") {
      // Sessions is a read-only feed: it replaces the list, not the open note.
      setView("sessions");
      setMobilePane("files");
      return;
    }
    if (foreignWorkspace || foreignWorkspaceNow()) return;
    beginSelectionIdentity();
    setView("trash");
    // The list is all a rail switch owns: the open page, its tab and the
    // machinery are untouched (D1 — switching rail lists cleared the main
    // pane; the tab model makes the main pane the active tab's, not the
    // list's). Only the form is closed: it belongs to the list flow.
    setForm(null);
    setError("");
    setMobilePane("files");
  }

  function cancelConfirm() {
    setConfirm(null);
  }

  function confirmTrash() {
    const current = confirm;
    if (!current || current.kind !== "trash") return;
    setConfirm(null);
    const target = current.note;
    if (foreignWorkspaceNow()) return;
    const token = selectionRef.current;
    const generation = workspaceGenerationRef.current;
    void action(async () => {
      // Trashing on a stale revision would leave the unsaved draft behind in
      // a note that is already in the trash: write it first, or stop. Only
      // the note the dialog displayed may be settled — a later selection is
      // a different note and its draft must not ride along.
      const isOpenTarget = noteRef.current?.path === target.path;
      const settled = isOpenTarget ? await settleDraft() : null;
      if (isOpenTarget && !settled) return;
      await api.trash(isOpenTarget && settled ? settled : target);
      const ownerIsCurrent =
        workspaceGenerationRef.current === generation &&
        (selectedWorkspaceIdRef.current === null ||
          workspaceIdRef.current === canonicalWorkspaceIdRef.current);
      if (
        ownerIsCurrent &&
        selectionCurrent(token) &&
        noteRef.current?.path === target.path
      ) {
        beginSelectionIdentity();
        setNote(null);
        setNoteLimit(null);
        setPreview(false);
        setHistoryOpen(false);
        // The trashed note was an open page: its tab closes like any strip
        // close — the neighbour (if any) loads through the switch-focus
        // path, else the strip empties. `followActiveTab` re-syncs the URL.
        const trashedTab = tabStateRef.current.tabs.find(
          (tab) => tab.ref.kind === "note" && tab.ref.path === target.path,
        );
        if (trashedTab) closeTabById(trashedTab.id);
        if (surfaceIsActive()) {
          if (!trashedTab) {
            syncUrl(
              undefined,
              true,
              canonicalWorkspaceIdRef.current ?? undefined,
            );
          }
          setMessage("Moved to trash");
        }
      }
      if (workspaceGenerationRef.current === generation) {
        await refresh();
      }
    });
  }

  function objectUrlFor(
    key: string,
    bytes: Uint8Array,
    mediaType: string,
  ): string {
    const cached = assetUrlsRef.current.get(key);
    if (cached) return cached;
    let url: string;
    if (
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function"
    ) {
      try {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        url = URL.createObjectURL(
          new Blob([copy.buffer as ArrayBuffer], { type: mediaType }),
        );
      } catch {
        url = `data:${mediaType};base64,${base64FromBytes(bytes)}`;
      }
    } else {
      url = `data:${mediaType};base64,${base64FromBytes(bytes)}`;
    }
    assetUrlsRef.current.set(key, url);
    return url;
  }

  /**
   * Authenticated attachment resolver: the browser never guesses a URL. Bytes
   * are read through `api.file` (cookie-authenticated in HTTP mode) and turned
   * into an object URL. Only existing, safe raster images are eligible.
   */
  function resolveAssetUrl(
    source: string,
    context: { currentPath?: string },
  ): string | null {
    const files = workspaceFilesRef.current;
    const path = resolveAssetPath(source, context.currentPath, files);
    if (!path) return null;
    const meta = files.find((file) => file.path === path);
    const id = noteRef.current
      ? canonicalWorkspaceIdRef.current
      : workspaceIdRef.current;
    if (!meta || !id || !isSafeImage(meta) || typeof api.file !== "function") {
      return null;
    }
    const key = `${id}\u0000${path}@${meta.revision}`;
    const cached = assetUrlsRef.current.get(key);
    if (cached) return cached;
    if (assetPendingRef.current.has(key)) return null;
    assetPendingRef.current.add(key);
    const read =
      typeof api.fileBounded === "function"
        ? api.fileBounded(id, path, MAX_IMAGE_BYTES)
        : api.file(id, path);
    void read
      .then((contents) => {
        if (!mountedRef.current) return;
        if (!isSafeImage(contents.file)) return;
        objectUrlFor(key, contents.bytes, contents.file.mediaType);
        bumpAssets();
      })
      .catch(() => {
        // Leave the explicit "Image unavailable" placeholder in place.
      })
      .finally(() => {
        assetPendingRef.current.delete(key);
      });
    return null;
  }

  function downloadHref(file: WorkspaceFile): string | null {
    const open = generalRef.current;
    const ownerWorkspaceId =
      open && open.file.path === file.path ? open.workspaceId : workspaceId;
    if (!isDemo && ownerWorkspaceId) {
      return (
        "/api/workspaces/" +
        encodeURIComponent(ownerWorkspaceId) +
        "/file?path=" +
        encodeURIComponent(file.path)
      );
    }
    if (open && open.file.path === file.path && open.bytesLoaded) {
      return objectUrlFor(
        `${ownerWorkspaceId ?? ""}\u0000${file.path}@${file.revision}:download`,
        open.bytes,
        file.mediaType || "application/octet-stream",
      );
    }
    return null;
  }

  const visibleEntries: Entry[] = foreignWorkspace ? [] : entries;
  const visibleTrash: TrashItem[] = foreignWorkspace ? [] : trash;
  // A repository destination is an exact folder subtree, not a case-insensitive
  // substring search. Free-text filtering stays separate in `query`.
  const scopedEntries = directoryFilter
    ? visibleEntries.filter(
        (entry) =>
          entry.path === directoryFilter ||
          entry.path.startsWith(directoryFilter + "/"),
      )
    : visibleEntries;
  const scopedFiles = directoryFilter
    ? workspaceFiles.filter(
        (file: WorkspaceFile) =>
          file.path === directoryFilter ||
          file.path.startsWith(directoryFilter + "/"),
      )
    : workspaceFiles;
  // Header count: files by definition, folders derived from the paths so the
  // number matches the tree even when the listing is paginated.
  const counts = useMemo(() => {
    const dirs = new Set<string>();
    for (const file of scopedFiles) {
      const parts = file.path.split("/");
      parts.pop();
      let prefix = "";
      for (const part of parts) {
        prefix = prefix ? `${prefix}/${part}` : part;
        dirs.add(prefix);
      }
    }
    return { files: scopedFiles.length, dirs: dirs.size };
  }, [scopedFiles]);
  const tree = buildTree(scopedEntries, scopedFiles);
  const visibleTree = filterTree(tree, query);
  const filtering = query.trim().length > 0;
  const notePaths = useMemo(
    () =>
      Array.from(
        new Set([
          ...scopedEntries
            .filter((entry) => entry.kind === "file" && isNotePath(entry.path))
            .map((entry) => entry.path),
          ...scopedFiles
            .filter((file) => isNotePath(file.path))
            .map((file) => file.path),
        ]),
      ),
    [scopedEntries, scopedFiles],
  );
  /**
   * The workspace's frontmatter aliases, as one resolution index. `NotePreview`
   * and the editor's decorations/completion both receive it, so an alias link
   * resolves — and an alias target refuses create-on-link — everywhere the
   * same path list is used.
   */
  const aliasMap: NoteAliasMap = useMemo(
    () => aliasIndex(noteAliases),
    [noteAliases],
  );
  const activeFile: WorkspaceFile | null = note
    ? null
    : (generalFile?.file ?? null);
  // Property-key discovery for the panel: a bounded cache of the frontmatter
  // keys observed in note contents this surface has actually loaded (open and
  // reconciled notes, plus the trash listing which carries full contents).
  // This is vault-key discovery over the notes actually seen client-side —
  // capped at PROPERTY_KEY_CACHE_MAX paths so it cannot grow without bound —
  // not a vault-wide scan: a true one needs a bulk listing with contents,
  // which the API does not expose. `vaultKeys` stays the seam where such a
  // listing plugs in without touching the panel.
  const propertyKeysCacheRef = useRef(new Map<string, string[]>());
  useEffect(() => {
    if (!note) return;
    const cache = propertyKeysCacheRef.current;
    cache.delete(note.path);
    cache.set(
      note.path,
      parseProps(note.content).props.map((prop) => prop.key),
    );
    while (cache.size > PROPERTY_KEY_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }, [note]);
  const vaultPropertyKeys = useMemo(() => {
    const keys = new Set(
      collectFrontmatterKeys(trash.map((item) => item.content)),
    );
    for (const seen of propertyKeysCacheRef.current.values()) {
      for (const key of seen) keys.add(key);
    }
    return [...keys].sort();
  }, [trash, note]);
  // The properties panel renders only when the note actually has one or more
  // frontmatter properties. A note without any has no panel; its property
  // entry point is the ⋯ menu's "Add property" item (menu JSX below), which
  // starts the first-property flow above.
  const noteProps = useMemo(() => parseProps(draft), [draft]);
  const noteHasProperties = noteProps.props.length > 0;
  const notePropsReadonly = noteProps.refusal !== undefined;
  const firstPropertyFlow =
    note !== null && addPropertyRequest === note.path && !noteHasProperties;
  const generalTooLarge = generalFile?.tooLarge === true;
  const tooLargeSize = generalFile?.limit?.size ?? activeFile?.size ?? null;
  const tooLargeLimit =
    generalFile?.limit?.limit ??
    (activeFile?.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES);
  const activeDownloadHref = activeFile ? downloadHref(activeFile) : null;
  const demoBytesUnavailable =
    isDemo && !!activeFile && !(generalFile?.bytesLoaded ?? false);
  const demoDownloadUnavailable =
    demoBytesUnavailable && activeDownloadHref === null;
  const downloadInstruction = demoDownloadUnavailable
    ? "This browser demo did not load these bytes, so download is unavailable."
    : "Use Download to open the exact authenticated bytes.";

  /**
   * Detach the machinery's document. Closing onto an empty strip shows the
   * empty state — never another tab's note.
   */
  function detachSelection() {
    beginSelection();
    beginSelectionIdentity();
    setNote(null);
    setGeneralFile(null);
    setNoteLimit(null);
    setPreview(false);
    setForm(null);
    setHistoryOpen(false);
    setError("");
    setMessage("");
    syncUrl(undefined, true, workspaceIdRef.current);
  }

  /**
   * Declarative follow: the active tab always drives the machinery, whatever
   * the activation source was — a strip tab click, the shell's strip icons
   * launching a page, a deep link, or the neighbour rule after a close. A
   * note tab loads its page (switchFocus — no nav-history entry) unless the
   * requestedPath mechanism is already opening exactly that path; any other
   * page — a surface home (Kanban/Chat, the notes home) or a session
   * the machinery does not render — detaches the document instead of keeping
   * the previous page's. The first run is boot: the machinery starts with
   * nothing open and no tab is active, so it only acts on later changes (a
   * boot detach would invalidate a deep link's in-flight open).
   */
  const followedTabIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const id = tabState.activeId;
    if (followedTabIdRef.current === id) return;
    const firstRun = followedTabIdRef.current === undefined;
    followedTabIdRef.current = id;
    if (firstRun) return;
    const tab =
      tabStateRef.current.tabs.find((candidate) => candidate.id === id) ?? null;
    if (!tab || tab.ref.kind !== "note") {
      detachSelection();
      return;
    }
    if (
      tab.ref.path !== activePathRef.current &&
      requestedPathRef.current !== tab.ref.path
    ) {
      void openPath(tab.ref.path, { switchFocus: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabState.activeId]);

  /** Activate a tab: the follow effect loads or detaches behind it. */
  function activateTab(id: string) {
    dispatchTab({ type: "activate", id });
  }

  /**
   * Close a tab from the strip. The reducer activates the neighbour; the
   * follow effect loads (or detaches) the page that takes over.
   */
  function closeTabById(id: string) {
    dispatchTab({ type: "closeTab", id });
  }

  /**
   * The strip's `+`: the same one-click create as the rail — an auto-named
   * note at the workspace root that opens on the editor through the
   * immediate-create path, appending its own tab. With tabs as the app's
   * navigation it works over every page: the new tab becomes active, so the
   * projection flips the shell back to the notes page that the create lands
   * in.
   */
  function newTabFromStrip() {
    void createNoteImmediate("", { fromActiveTab: true });
  }

  /**
   * The empty chooser's "Open page" (task 5): the notes list takes the panel
   * and its file filter takes the focus — the same flow as the note dock's
   * find button (view to files, search field open, focus lands after the
   * field mounts). Two landing attempts: the field's autoFocus fires first,
   * then a second pass reasserts after Radix's close-time focus return has
   * put the caret back on the menu trigger (the same dual-pass login uses).
   */
  function openChooserList() {
    switchView("files");
    setMobilePane("files");
    setSearchOpen(true);
    const focusFilter = () => document.getElementById("note-filter")?.focus();
    window.setTimeout(focusFilter, 0);
    window.setTimeout(focusFilter, 60);
  }

  // The ⋯ menu's items, in order, shared by both shapes: a shadcn DropdownMenu
  // at ≥760px and a bottom Sheet below 760px. The shape never changes the
  // tools. Every item closes the menu before acting, exactly like the custom
  // menu it replaces — clicking a menu item must never re-open the menu.
  const closeNoteActions = () => setNoteActionsOpen(false);
  const noteActionItems: {
    label: string;
    className?: string;
    disabled?: boolean;
    title?: string;
    run: () => void;
  }[] = note
    ? [
        {
          label: "Edit",
          run: () => {
            closeNoteActions();
            setPreview(false);
            setHistoryOpen(false);
          },
        },
        {
          label: "Preview",
          run: () => {
            closeNoteActions();
            setPreview(true);
            setHistoryOpen(false);
          },
        },
        {
          label: "History",
          run: () => {
            closeNoteActions();
            openHistory();
          },
        },
        {
          label: "Rename / move",
          disabled: busy,
          run: () => {
            closeNoteActions();
            begin("rename");
          },
        },
        // Notes without frontmatter properties have no properties panel; this
        // item is their add-property entry point. It opens the inspector's
        // add form directly, and once a property exists the panel itself
        // takes over (its own "+ Add property" button). Read-only frontmatter
        // keeps the item visible but blocked, like the panel's trigger.
        ...(!noteHasProperties
          ? [
              {
                label: "Add property",
                disabled: notePropsReadonly,
                title: notePropsReadonly
                  ? `Read-only: ${noteProps.refusal}`
                  : "",
                run: () => {
                  closeNoteActions();
                  setAddPropertyRequest(note.path);
                },
              },
            ]
          : []),
        {
          label: "Move to trash",
          className: "danger-quiet",
          disabled: busy,
          run: () => {
            closeNoteActions();
            setConfirm({ kind: "trash", note });
          },
        },
      ]
    : [];

  // The ⋯ trigger is the same button for both shapes; the wrapping primitive
  // (DropdownMenu at ≥760px, Sheet below) owns open/close and keeps
  // aria-expanded and aria-haspopup honest.
  const noteActionsTrigger = (
    <button
      type="button"
      className="note-actions-trigger"
      aria-label="Note actions"
      title="Note actions"
    >
      <MoreHorizontal size={16} aria-hidden="true" />
    </button>
  );

  // The one visible page. The active tab's page is what the content area
  // renders; the machinery's own document — the open note, an ordinary file,
  // a read limit — wins while it lasts because the machinery holds the only
  // editor in the workspace, and a note tab's page covers the window before
  // its first read lands.
  const activeTab =
    tabState.tabs.find((tab) => tab.id === tabState.activeId) ?? null;
  const machineryPath =
    note?.path ?? generalFile?.file.path ?? noteLimit?.path ?? null;
  const pageBodyPath =
    machineryPath ??
    (activeTab?.ref.kind === "note" ? activeTab.ref.path : null);

  const editorAbove = (
    <>
      {error && (
        <div role="alert" className="notice error">
          {error}{" "}
          {activePath && (
            <button disabled={busy} onClick={() => void openPath(activePath)}>
              {isDemo ? "Reload from browser" : "Reload from disk"}
            </button>
          )}
        </div>
      )}
      {message && (
        <div role="status" className="notice success">
          {message}
        </div>
      )}
      {form && (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {form !== "rename" && (
            <button
              type="button"
              className="mobile-back"
              onClick={returnToFiles}
            >
              ← Files
            </button>
          )}
          <label>
            {form === "note"
              ? "Note path"
              : form === "folder"
                ? "Folder path"
                : "New path"}
            <input
              autoFocus
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={form === "folder" ? "Inbox" : "Inbox/note.md"}
              required
            />
          </label>
          <div className="button-row">
            <button className="primary" disabled={busy}>
              {form === "note"
                ? "Create note"
                : form === "folder"
                  ? "Create folder"
                  : "Apply rename"}
            </button>
            <button type="button" onClick={closeForm}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {/* The page chrome follows the open page, not the rail list: the active
          tab's page renders whatever the panel list shows on the side. */}
      {noteLimit ? (
        <>
          <div className="editor-heading">
            <div className="editor-title">
              <button
                type="button"
                className="mobile-back"
                onClick={() => setMobilePane("files")}
              >
                ← Files
              </button>
              <h2 ref={editorHeadingRef}>{noteLimit.path}</h2>
              <span className="micro">Read limit</span>
            </div>
          </div>
          <div className="general-file general-file--limited" role="status">
            <h3>Note too large to open</h3>
            <p>
              {noteLimit.size === null
                ? "This note is larger than the bounded note read."
                : `This note is ${formatSize(noteLimit.size)}.`}{" "}
              It is above the {formatSize(noteLimit.limit)} note-read limit, so
              no bytes were fetched and nothing was truncated. Open it with
              another tool or reduce it on disk.
            </p>
          </div>
        </>
      ) : note ? (
        // Obsidian order: tools above the page, then cover, title, metadata
        // (.note-chrome sets the order so the markup stays in reading order).
        <div className="note-chrome">
          {/* Phone dock (hidden ≥760px): the strip is hidden while a note is
              open, so this pill is the navigation — back to the list, search,
              new note, word count, and the panel. */}
          <div className="note-dock">
            <button
              type="button"
              aria-label="Back to files"
              onClick={() => setMobilePane("files")}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Find notes"
              onClick={() => {
                setMobilePane("files");
                window.setTimeout(
                  () => document.getElementById("note-filter")?.focus(),
                  0,
                );
              }}
            >
              <Search size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Quick new note"
              onClick={() => void createNoteImmediate("")}
              disabled={busy}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <span className="note-dock-count">
              {(draft.trim()
                ? draft.trim().split(/\s+/).length
                : 0
              ).toLocaleString()}{" "}
              words
            </span>
            <button
              type="button"
              aria-label="Open panel"
              onClick={() => onTogglePanel?.()}
            >
              <Menu size={16} aria-hidden="true" />
            </button>
          </div>
          {!historyOpen && (
            // The key is namespaced per chrome slot: two siblings keyed with
            // the bare note path collide (React's duplicate-key warning and
            // unsupported dup-key reconciliation on every chrome render).
            <PageIdentity
              key={`identity:${note.path}`}
              noteKey={note.path}
              value={draft}
              onChange={(next) => {
                setDraft(next);
                setMessage("");
              }}
              resolveCover={(source) =>
                resolveAssetUrl(source, { currentPath: note.path })
              }
            />
          )}
          <div className="editor-heading">
            <div className="editor-title">
              <button
                type="button"
                className="mobile-back"
                onClick={() => setMobilePane("files")}
              >
                ← Files
              </button>
              <h2
                ref={editorHeadingRef}
                aria-label={note.path}
                title={note.path}
              >
                {noteTitle(note.path)}
              </h2>
              {/* One menu, two shadcn shapes: a DropdownMenu at ≥760px, a
                  bottom Sheet below (Radix dialog, portalled to the body — the
                  phone heading is sticky+blurred and would otherwise become a
                  fixed-position containing block). The primitive owns
                  placement, keyboard, dismissal and focus return. */}
              {phone ? (
                <Sheet onOpenChange={setNoteActionsOpen}>
                  <SheetTrigger asChild>{noteActionsTrigger}</SheetTrigger>
                  <SheetContent
                    side="bottom"
                    showCloseButton={false}
                    className="note-actions-sheet"
                  >
                    <SheetTitle className="sr-only">Note actions</SheetTitle>
                    <div
                      className="note-actions-menu"
                      role="menu"
                      aria-label="Note actions"
                    >
                      {noteActionItems.map((item, index) => (
                        <button
                          key={item.label}
                          ref={index === 0 ? noteActionsFirstRef : undefined}
                          type="button"
                          role="menuitem"
                          className={item.className}
                          disabled={item.disabled}
                          title={item.title}
                          onClick={item.run}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </SheetContent>
                </Sheet>
              ) : (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    {noteActionsTrigger}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    className="note-menu-pop"
                    aria-label="Note actions"
                    align="end"
                  >
                    {noteActionItems.map((item) => (
                      <DropdownMenuItem
                        key={item.label}
                        asChild
                        disabled={item.disabled}
                      >
                        <button
                          type="button"
                          className={item.className}
                          disabled={item.disabled}
                          title={item.title}
                          onClick={item.run}
                        >
                          {item.label}
                        </button>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          {/* Pinned properties are UI state from the sidecar (spec §5.5, Q2):
              up to four keys render as a stack above the body, always visible,
              while the inspector below keeps the rest. */}
          {!historyOpen && (
            <PinnedProperties
              value={draft}
              pinned={pinnedKeys}
              onChange={(next) => {
                setDraft(next);
                setMessage("");
              }}
              onUnpin={togglePinned}
            />
          )}
          {/* Properties belong on the page only when the note actually has
              one or more frontmatter properties. A note without any mounts
              the panel only for the ⋯ menu's first-property flow, which opens
              the add form; the flow ends (panel hidden again by the keying
              and the empty gate) when the note still has no properties. */}
          {!historyOpen && (noteHasProperties || firstPropertyFlow) && (
            <PropertiesInspector
              key={`properties:${note.path}`}
              noteKey={note.path}
              value={draft}
              onChange={(next) => {
                setDraft(next);
                setMessage("");
              }}
              vaultKeys={vaultPropertyKeys}
              startWithAddForm={firstPropertyFlow}
              onAddFormClosed={() => setAddPropertyRequest(null)}
              pinned={pinnedKeys}
              onTogglePin={togglePinned}
            />
          )}
        </div>
      ) : generalFile && activeFile ? (
        <>
          <div className="editor-heading">
            <div className="editor-title">
              <button
                type="button"
                className="mobile-back"
                onClick={() => setMobilePane("files")}
              >
                ← Files
              </button>
              <h2 ref={editorHeadingRef}>{activeFile.path}</h2>
              <span className="micro">
                {activeFile.kind === "binary"
                  ? "Binary · local disk"
                  : generalFile.downloadOnly
                    ? "Text · download only"
                    : "Text · local disk"}{" "}
                · {formatSize(activeFile.size)} ·{" "}
                {activeFile.mediaType || "application/octet-stream"}
              </span>
            </div>
          </div>
          <div className="editor-toolbar">
            {activeDownloadHref && (
              <a
                className="download-link"
                href={activeDownloadHref}
                download={basename(activeFile.path)}
                rel="noopener noreferrer"
              >
                Download
              </a>
            )}
            {demoDownloadUnavailable && (
              <span className="download-unavailable muted" role="note">
                Download unavailable: this browser demo did not load these
                bytes, so nothing can be exported.
              </span>
            )}
          </div>
          {generalTooLarge ? (
            <div className="general-file general-file--limited" role="status">
              <h3>Preview limit reached</h3>
              <p>
                This file is{" "}
                {tooLargeSize === null
                  ? "larger than the read bound"
                  : formatSize(tooLargeSize)}
                , above the {formatSize(tooLargeLimit)} limit enforced for this
                read. Notes previews and edits text up to{" "}
                {formatSize(MAX_TEXT_BYTES)} and images up to{" "}
                {formatSize(MAX_IMAGE_BYTES)}.{" "}
                {demoDownloadUnavailable
                  ? "This browser demo did not load the bytes, so download is unavailable; nothing was truncated in place."
                  : "Download the exact file instead; nothing was truncated in place."}
              </p>
            </div>
          ) : generalFile.downloadOnly ? (
            <div className="general-file" role="note">
              <h3>Download only</h3>
              <p>
                {isActiveFormat(activeFile)
                  ? "This format can execute or navigate in a browser, so it is never previewed or edited inline."
                  : "This binary file has no inline preview."}{" "}
                {downloadInstruction}
              </p>
            </div>
          ) : generalFile.editBlocked ? (
            <div className="general-file" role="note">
              <h3>Text editing unavailable</h3>
              <p>
                {generalFile.editBlocked} {downloadInstruction}
              </p>
            </div>
          ) : activeFile.kind === "binary" ? (
            isSafeImage(activeFile) && generalFile.bytes.byteLength > 0 ? (
              <div className="general-file">
                <img
                  className="binary-image"
                  src={objectUrlFor(
                    `${activeFile.path}@${activeFile.revision}`,
                    generalFile.bytes,
                    activeFile.mediaType,
                  )}
                  alt={basename(activeFile.path)}
                />
                <p className="muted">
                  Authenticated bytes · {formatSize(activeFile.size)}
                </p>
              </div>
            ) : (
              <div className="general-file" role="note">
                <h3>Download only</h3>
                <p>
                  This binary file has no inline preview. {downloadInstruction}
                </p>
              </div>
            )
          ) : generalFile.text === null ? (
            <div className="general-file" role="note">
              <h3>Text editing unavailable</h3>
              <p>
                This text file could not be decoded losslessly.{" "}
                {downloadInstruction}
              </p>
            </div>
          ) : (
            <textarea
              className="markdown-editor text-file-editor"
              aria-label="Text file editor"
              spellCheck={false}
              value={fileDraft}
              onChange={(e) => {
                setFileDraft(e.target.value);
                setMessage("");
              }}
            />
          )}
        </>
      ) : (
        // No document: a blank page (Notion's new page, Obsidian's empty
        // pane), never a marketing card or a create-first-note call to action.
        // With NOTHING open at all the blank carries the page chooser (task
        // 5): New page / Open page / Terminal — the three ways a first page
        // arrives. With a page open somewhere (the notes-home tab, say) the
        // old quiet hint stands.
        !form &&
        !pageBodyPath && (
          <div className="note-blank">
            <h2 className="note-blank-title">Untitled</h2>
            {tabState.tabs.length === 0 ? (
              <NewPageChooser
                onNewPage={newTabFromStrip}
                onOpenPage={openChooserList}
              />
            ) : (
              <p className="note-blank-hint">
                Open a note from the sidebar, or press ⌘K to create one.
              </p>
            )}
          </div>
        )
      )}
    </>
  );

  /**
   * The focused pane's document region slots (Task 16): the editor instance
   * itself lives in `PaneBody` and survives focus moves; the history panel
   * and the rich preview slot in around it while the pane is focused.
   */
  const noteHistorySection = note ? (
    <section className="note-history" aria-label="Note history">
      {historyTarget ? (
        <FileHistory
          key={note.path}
          workspaceId={historyTarget.id}
          workspaceName={historyTarget.name}
          path={note.path}
          onRestored={handleRestored}
          onRestoreUncertain={handleRestoreUncertain}
        />
      ) : historyError ? (
        <div className="history-unavailable" role="alert">
          <p>History is unavailable: {historyError}</p>
          <button
            type="button"
            onClick={() => void loadHistoryTarget()}
            disabled={historyLoading}
          >
            Try again
          </button>
        </div>
      ) : (
        <p className="history-loading" role="status">
          Connecting to workspace history…
        </p>
      )}
    </section>
  ) : null;

  const notePreviewSlot = note ? (
    <>
      <div className="link-format-note" role="note">
        {linkSettingsStatus === "ready" && linkSettings
          ? linkSettings.source === "obsidian"
            ? `Links resolve with this workspace's Obsidian settings: ${linkModeLabel(linkSettings)}.`
            : `No Obsidian settings were found; links resolve with the documented defaults (${linkModeLabel(linkSettings)}).`
          : linkSettingsStatus === "error"
            ? `Obsidian link settings are unavailable (${linkSettingsError}); unqualified links stay inert, only ./ ../ and / links resolve.`
            : linkSettingsStatus === "unsupported"
              ? "This workspace does not expose Obsidian link settings; unqualified links stay inert, only ./ ../ and / links resolve."
              : "Checking this workspace's Obsidian link settings; unqualified links stay inert until the format is known."}
        {linkSettingsStatus === "error" && (
          <button
            type="button"
            className="link-settings-retry"
            onClick={() => void loadLinkSettings()}
          >
            Retry link settings
          </button>
        )}
      </div>
      <NotePreview
        content={draft}
        currentPath={note.path}
        onOpenNote={requestOpen}
        onCreateNote={createFromLink}
        resolveNotePath={(target, context) =>
          resolveObsidianNotePath(
            target,
            notePaths,
            context.currentPath,
            linkSettingsStatus === "ready" ? linkSettings : null,
            aliasMap,
          )
        }
        resolveAssetUrl={resolveAssetUrl}
      />
    </>
  ) : null;

  // The footer's one line. `saving…` outranks the dirty state because the
  // write in flight is the answer to "is my text safe yet"; a conflict is
  // still unsaved text (the banner says why). Every value belongs to the note
  // on screen — another note's conflict or clock never leaks here.
  // The banner claims "your edit was not saved", so it may only be shown while
  // there IS an unsaved edit. Keying it on the flag alone leaves it up after a
  // successful write-back (a vanished note recreated through Overwrite), where
  // the draft and the file agree again.
  const conflictOpen =
    !!note && saveConflict !== null && (dirty || savePhase === "saving");
  const saveLabel = !note
    ? ""
    : savePhase === "saving"
      ? "saving…"
      : dirty
        ? "● Unsaved changes"
        : savedAt
          ? `saved · ${savedClock(savedAt)}`
          : "✓ On disk";

  /**
   * One page visible at a time: the active tab's page fills the content area
   * with exactly the machinery and body a focused pane had — the editor
   * instance, the draft, the preview toggle, properties and the ⋯ menu all
   * behave as before. The pane split tree in `notes/paneState.ts` stays in
   * the codebase but is no longer rendered: split panes are dormant pending
   * a split-pane decision (see the strip's commit and AGENTS notes).
   */
  const pageBody = (
    <section className="page-body" data-tab-id={activeTab?.id ?? "none"}>
      {editorAbove}
      <PaneBody
        path={pageBodyPath}
        focused
        preview={preview}
        historyOpen={historyOpen}
        regionAllowed={!noteLimit && !!note}
        committedNote={note && note.path === pageBodyPath ? note : null}
        canonicalWorkspaceId={canonicalWorkspaceIdRef.current}
        currentWorkspaceId={workspaceIdRef.current}
        notePaths={notePaths}
        noteAliases={aliasMap}
        linkSettings={linkSettingsStatus === "ready" ? linkSettings : null}
        rename={paneRename}
        onOpenNote={requestOpen}
        machineryDraft={draft}
        onMachineryEdit={setDraft}
        onOwnEdit={(path, next) => {
          paneOwnTextRef.current.set(path, next);
        }}
        onEdited={() => setMessage("")}
        onEditorBlur={() => {
          void flushSave();
        }}
        onEditorSave={() => {
          void flushSave("force");
        }}
        historySlot={historyOpen ? noteHistorySection : null}
        previewSlot={notePreviewSlot}
      />
      {note && !historyOpen && (
        <>
          {conflictOpen && (
            <div
              className="save-conflict"
              role="alert"
              aria-label="Save conflict"
            >
              <p>
                This note changed on disk, so your edit was not saved. Your
                draft is still here.
              </p>
              <div className="save-conflict-actions">
                <button
                  type="button"
                  disabled={savePhase === "saving"}
                  onClick={() => void resolveSaveConflict("reload")}
                >
                  Reload
                </button>
                <button
                  type="button"
                  disabled={savePhase === "saving"}
                  onClick={() => void resolveSaveConflict("overwrite")}
                >
                  Overwrite
                </button>
              </div>
            </div>
          )}
          {/* The editor footer: one honest line about the bytes on disk —
              `saving…` while the write is out, `saved · 12:04` once it lands,
              `● Unsaved changes` whenever the draft is ahead of the file. */}
          <div
            className="editor-status"
            role="status"
            aria-label="Save status"
            data-save-state={savePhase}
          >
            <span
              className={
                "save-indicator " +
                (dirty || saveConflict !== null ? "warning-text" : "muted")
              }
            >
              {saveLabel}
            </span>
            {saveError && <span className="save-error">{saveError}</span>}
          </div>
        </>
      )}
    </section>
  );

  // The tab row and the rail's glyph actions are built once; on desktop both
  // portal into the panel header (registerNotesTabsHost), so one row holds
  // tabs, search, create and the collapse chevron. The phone layout and
  // shell-less renders keep everything inline above the list.
  const tabsPortalTarget = tabsHost && !phone ? tabsHost : null;
  const stripPortalTarget = pageStripHost && !phone ? pageStripHost : null;
  // The surface's one strip: every open page, a trailing `+`. Built once; on
  // desktop it portals into the shell's page-strip slot so it is visible over
  // any page, inline otherwise.
  const pageStrip = (
    <PageTabs
      tabs={tabState.tabs}
      activeId={tabState.activeId}
      onClickTab={activateTab}
      onCloseTab={closeTabById}
      onNewTab={newTabFromStrip}
    />
  );
  const railTabs = (
    <div className="rail-tabs" role="group" aria-label="Workspace view">
      <button
        type="button"
        className={view === "files" ? "selected" : ""}
        aria-pressed={view === "files"}
        onClick={() => switchView("files")}
      >
        Notes
      </button>
      {!foreignWorkspace && (
        <button
          type="button"
          className={view === "trash" ? "selected" : ""}
          aria-pressed={view === "trash"}
          onClick={() => switchView("trash")}
        >
          Archive
        </button>
      )}
      <button
        type="button"
        className={view === "sessions" ? "selected" : ""}
        aria-pressed={view === "sessions"}
        onClick={() => switchView("sessions")}
      >
        Sessions
      </button>
    </div>
  );

  // The search and create glyphs: right-aligned in the header row on desktop,
  // in the inline heading otherwise. Always inside the portalled rail (so the
  // create menu and the search field keep their rail anchors), one instance
  // per branch — the portal and the inline heading are mutually exclusive.
  const railActions = (
    <div className="rail-actions">
      <button
        type="button"
        className="rail-icon"
        aria-label="Search notes"
        aria-pressed={searchOpen}
        title="Search"
        onClick={() => setSearchOpen((open) => !open)}
      >
        <Search size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="rail-icon"
        aria-label="Create"
        aria-haspopup="menu"
        aria-expanded={createMenu}
        title="New note or folder"
        disabled={busy}
        onClick={() => {
          setFolderMenu(null);
          setCreateMenu((open) => !open);
        }}
      >
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );

  // The "N files · M folders" read-out: inline in the rail heading, or as a
  // quiet line above the tree where the rail has no heading of its own.
  const railCount = (
    <span className="micro rail-count">
      {foreignWorkspace ? "Selected workspace · " : ""}
      {counts.files} file{counts.files === 1 ? "" : "s"} · {counts.dirs} folder
      {counts.dirs === 1 ? "" : "s"}
    </span>
  );

  // The file tree is the sidebar: portalled into the shell's rail host on
  // desktop, inline where the shell is absent or the layout is single-pane.
  // The count shows only while search or a filter narrows the list; a
  // selected (foreign) workspace also shows it because its "Selected
  // workspace ·" prefix is that state's only visible marker.
  const countVisible =
    !!foreignWorkspace ||
    !!directoryFilter ||
    !!query.trim() ||
    !!contentQuery.trim();
  // Mentions follow the page's note, and only the canonical notes API can
  // classify them: a foreign workspace's Markdown is an ordinary file, so the
  // panel stays out of that reading rather than answering for the wrong root.
  const mentionsPath =
    !foreignWorkspace && pageBodyPath && isNotePath(pageBodyPath)
      ? pageBodyPath
      : null;
  const fileRail = (
    <aside className="file-pane">
      {/* Hosted desktop has no heading row of its own: the panel header holds
          tabs and actions, and the count rides above the tree. Inline renders
          keep the heading (count + actions) above the list. */}
      {!tabsPortalTarget && (countVisible || (!foreignWorkspace && active)) && (
        <div className="pane-heading">
          {countVisible && railCount}
          {!foreignWorkspace && active && railActions}
        </div>
      )}
      {createMenu && (
        <div className="rail-menu" role="menu" aria-label="Create">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCreateMenu(false);
              // Future seam: a default-folder workspace setting would pick
              // the target here; creation is hardcoded to the workspace root.
              void createNoteImmediate("");
            }}
          >
            New note
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCreateMenu(false);
              // The typed create: same auto-named note, seeded from
              // `Templates/journal.md` when the vault has one (spec §5.4).
              void createNoteImmediate("", { type: "journal" });
            }}
          >
            New journal note
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCreateMenu(false);
              begin("folder");
            }}
          >
            New folder
          </button>
        </div>
      )}
      {searchOpen && (
        <div className="rail-search">
          <Search size={14} aria-hidden="true" />
          <input
            id="note-filter"
            aria-label="Search"
            placeholder="Search"
            value={query}
            autoFocus
            onChange={(e) => {
              setQuery(e.target.value);
              if (!foreignWorkspace) setContentQuery(e.target.value);
            }}
          />
        </div>
      )}
      {/* Tabs live in the panel header on desktop; inline only where there is
          no header host (no shell, or the phone layout). */}
      {!tabsPortalTarget && railTabs}
      <div className="file-list">
        {tabsPortalTarget && countVisible && (
          <div className="rail-count-row">{railCount}</div>
        )}
        {view === "sessions" ? (
          <SessionsList />
        ) : loading ? (
          <p className="muted">Loading workspace…</p>
        ) : view === "files" ? (
          <>
            {foreignWorkspace && discoveryError && (
              <p className="file-limit-note" role="status">
                Canonical Notes identity could not be verified: {discoveryError}{" "}
                Markdown in this workspace is opened as a workspace file.
              </p>
            )}
            {foreignWorkspace && listingState === "loading" && (
              <p className="muted" role="status">
                Loading workspace files…
              </p>
            )}
            {directoryFilter && (
              <p className="file-limit-note" role="status">
                Focused on {directoryFilter}.{" "}
                <button type="button" onClick={() => setDirectoryFilter(null)}>
                  Show all files
                </button>
              </p>
            )}
            {(!foreignWorkspace || listingState === "ready") &&
              !scopedEntries.length &&
              !scopedFiles.length && (
                <p className="empty-copy">
                  {foreignWorkspace
                    ? "No files in this workspace yet."
                    : "No notes yet — create one below."}
                </p>
              )}
            {(!foreignWorkspace || listingState === "ready") &&
              (scopedEntries.length > 0 || scopedFiles.length > 0) &&
              visibleTree.length === 0 && (
                <p className="empty-copy">
                  No note paths match “{query.trim()}”.
                </p>
              )}
            <div
              className="tree"
              role="region"
              aria-label="Workspace file tree"
            >
              <TreeRows
                nodes={visibleTree}
                depth={0}
                collapsed={collapsed}
                filtering={filtering}
                selectedPath={activePath}
                busy={busy}
                canCreate={!foreignWorkspace}
                addMenuPath={folderMenu}
                onOpenAddMenu={setFolderAddMenu}
                onCreateNoteIn={createNoteInFolder}
                onCreateFolderIn={newFolderInFolder}
                onToggle={(folderPath) =>
                  setCollapsed((current) => {
                    const next = new Set(current);
                    if (next.has(folderPath)) next.delete(folderPath);
                    else next.add(folderPath);
                    return next;
                  })
                }
                onOpen={openFromExplorer}
              />
            </div>
            {/* The "Loaded N" count is honest only while pages remain: without
                a cursor the listing is complete and the row would annotate a
                finished read. It appears only for paginated responses. */}
            {workspaceFiles.length > 0 && filesCursor && (
              <p className="file-limit-note">
                Loaded {workspaceFiles.length} workspace file
                {workspaceFiles.length === 1 ? "" : "s"} · more files are
                available and not loaded yet.
              </p>
            )}
            {filesCursor && (
              <div className="file-more">
                <button
                  type="button"
                  onClick={loadMoreFiles}
                  disabled={filesLoadingMore || busy}
                >
                  {filesLoadingMore ? "Loading more…" : "Load more files"}
                </button>
              </div>
            )}
            {filesWarnings.length > 0 && (
              <div className="file-warnings" role="status">
                <p className="file-limit-note">
                  Some paths could not be listed completely:
                </p>
                <ul aria-label="Workspace file warnings">
                  {filesWarnings
                    .slice(0, 6)
                    .map((warning: WorkspaceFileWarning) => (
                      <li key={`${warning.path}:${warning.reason}`}>
                        {warning.path} — {fileWarningLabel(warning.reason)}
                      </li>
                    ))}
                  {filesWarnings.length > 6 && (
                    <li>and {filesWarnings.length - 6} more</li>
                  )}
                </ul>
              </div>
            )}
            {listingError && (
              <div className="file-warnings" role="alert">
                <p className="file-limit-note">
                  {foreignWorkspace
                    ? `Workspace files are unavailable: ${listingError}`
                    : `Workspace file list failed: ${listingError}`}
                </p>
                <button
                  type="button"
                  onClick={retryListing}
                  disabled={filesLoadingMore}
                >
                  Retry file list
                </button>
              </div>
            )}
            {!foreignWorkspace && contentQuery.trim().length >= 2 && (
              <div className="search-hits" aria-live="polite">
                <p className="search-heading">
                  Content matches
                  {searching
                    ? " · searching…"
                    : contentMeta
                      ? ` · ${contentHits.length} shown, up to ${contentMeta.limit} per search`
                      : ""}
                </p>
                <p className="search-scope">
                  Indexed Markdown note contents only; attachments, binaries and
                  unlisted files are not searched.
                </p>
                {contentError ? (
                  <p role="alert" className="search-error">
                    Content search failed: {contentError}
                  </p>
                ) : !searching && contentHits.length === 0 ? (
                  <p className="search-empty">
                    No content matches for “{contentQuery.trim()}”.
                  </p>
                ) : (
                  contentHits.map((hit) => (
                    <button
                      key={hit.path + hit.line}
                      className="search-hit"
                      onClick={() => requestOpen(hit.path)}
                      title={hit.snippet}
                    >
                      <strong>
                        {hit.path}:{hit.line}
                      </strong>
                      <small>{hit.snippet}</small>
                    </button>
                  ))
                )}
                {contentMeta && !searching && !contentError && (
                  <div className="search-bounds" role="status">
                    <p>
                      Scanned {contentMeta.filesScanned} note
                      {contentMeta.filesScanned === 1 ? "" : "s"} · read{" "}
                      {formatSize(contentMeta.bytesRead)} · caps{" "}
                      {contentMeta.caps.hits} hits · {contentMeta.caps.files}{" "}
                      files · {formatSize(contentMeta.caps.fileBytes)} per file
                      · {formatSize(contentMeta.caps.totalBytes)} total.
                    </p>
                    {contentMeta.truncated && (
                      <p className="search-truncated">
                        These results are not proven complete: a hit, file or
                        byte cap stopped the search before every note was
                        checked.
                      </p>
                    )}
                    {contentMeta.warnings.length > 0 && (
                      <ul
                        className="search-warnings"
                        aria-label="Skipped search paths"
                      >
                        {contentMeta.warnings
                          .slice(0, 6)
                          .map((warning: NoteSearchWarning) => (
                            <li key={`${warning.path}:${warning.reason}`}>
                              {warning.path} —{" "}
                              {searchWarningLabel(warning.reason)}
                            </li>
                          ))}
                        {contentMeta.warnings.length > 6 && (
                          <li>
                            and {contentMeta.warnings.length - 6} more skipped
                            paths
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            {!visibleTrash.length && (
              <p className="empty-copy">Trash is empty.</p>
            )}
            {visibleTrash.map((item) => (
              <div className="trash-item" key={item.id}>
                <strong>{item.path}</strong>
                <small>{item.deletedAt}</small>
                <button
                  disabled={busy}
                  aria-label={"Restore " + item.path}
                  onClick={() =>
                    action(async () => {
                      if (foreignWorkspaceNow()) return;
                      await api.restore(item.id);
                      setMessage(
                        isDemo ? "Restored in browser" : "Restored to disk",
                      );
                      await refresh();
                    })
                  }
                >
                  Restore
                </button>
              </div>
            ))}
          </>
        )}
        {/* List-footer create row (desktop shell furniture): the last row of
            the Files list, revealed on hover/focus of the list, always
            labelled "New note" — one click creates an auto-named note at the
            workspace root and opens it. The header "+" menu and this row are
            the two top-level create paths; folder rows carry their own hover
            "+" menus, and their subtrees end with an in-folder copy of this
            row. The creation lives only on the button — the row itself never
            creates. */}
        {view === "files" && !foreignWorkspace && active && (
          <div className="rail-create-row">
            <button
              type="button"
              className="rail-create"
              aria-label="New note"
              title="New note"
              disabled={busy}
              onClick={() => void createNoteImmediate("")}
            >
              <Plus size={14} aria-hidden="true" />
              <span className="rail-create-label">New note</span>
            </button>
          </div>
        )}
      </div>
      {/* The rail's mentions section: the file tree keeps the top of the
          panel; mentions follow the open page's note below it. Both groups
          render the endpoint's own answer — no client-side classification. */}
      {view === "files" && mentionsPath && (
        <MentionsPanel path={mentionsPath} onOpenNote={requestOpen} />
      )}
      <div className="pane-foot">
        {isDemo
          ? "Sample notes · browser storage"
          : "Markdown, text and attachments · local disk"}
        <br />
        No private X data connected
      </div>
    </aside>
  );

  return (
    <section
      ref={rootRef}
      className="x-layout x-workspace"
      data-rail={railHost && !phone ? "hosted" : "inline"}
      data-mobile-pane={mobilePane}
    >
      {railHost && !phone ? createPortal(fileRail, railHost) : fileRail}
      {/* The tab row and the glyph actions own the panel header on desktop
          (registerNotesTabsHost); inline above the list for phone /
          shell-less renders, where the portal and the inline heading are
          mutually exclusive. */}
      {tabsPortalTarget
        ? createPortal(
            <>
              {railTabs}
              {railActions}
            </>,
            tabsPortalTarget,
          )
        : null}
      {stripPortalTarget ? createPortal(pageStrip, stripPortalTarget) : null}
      <div className="editor-pane">
        {/* Inline strip only where the shell has no page-strip slot (phone
            or shell-less renders); portalled above every page otherwise. */}
        {!stripPortalTarget && pageStrip}
        {pageBody}
      </div>
      <ConfirmDialog
        open={confirm?.kind === "trash"}
        title="Move note to trash?"
        description={
          confirm?.kind === "trash"
            ? `${confirm.note.path} moves to recoverable trash. You can restore it later.`
            : ""
        }
        confirmLabel="Move to trash"
        cancelLabel="Keep note"
        destructive
        onCancel={cancelConfirm}
        onConfirm={confirmTrash}
      />
    </section>
  );
}
