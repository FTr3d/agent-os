import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  ChevronDown,
  ChevronRight,
  File as FileIcon,
  FileText,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import type {
  Entry,
  Note,
  NoteSearchResult,
  NoteSearchWarning,
  Snapshot,
  TrashItem,
  WorkspaceFile,
  WorkspaceFileContents,
  WorkspaceFileMetadata,
  WorkspaceFileWarning,
  WorkspaceLinkSettings,
} from "../../shared/types";
import { api, isDemo } from "../api";
import { DraftStore, useDraft } from "../drafts";
import {
  isSafeNotePath,
  readLocation,
  writeLocation,
} from "../navigation";
import {
  readWorkspaceState,
  writeWorkspaceState,
} from "../workspaceState";
import { FileHistory } from "./FileHistory";
import BacklinksPane from "./notes/BacklinksPane";
import {
  emptyNoteNavHistory,
  installNoteNavKeys,
  noteNavBack,
  noteNavForward,
  recordNoteOpen,
  type NoteNavHistory,
} from "./notes/navHistory";
import NoteEditor from "./notes/NoteEditor";
import PageIdentity from "./notes/PageIdentity";
import {
  closePane,
  initialPaneState,
  paneLayout,
  paneReducer,
  type PaneLayoutNode,
  type PaneSplitDir,
} from "./notes/paneState";
import TabBar, { SplitMenu, paneChromeStyles } from "./notes/TabBar";
import PropertiesInspector from "./notes/PropertiesInspector";
import { collectFrontmatterKeys, parseProps } from "./notes/properties";
import { deriveCreatePath } from "./notes/wikilinkComplete";
import {
  NotePreview,
  resolveObsidianNote,
  resolveObsidianNotePath,
} from "./NotePreview";
import { ConfirmDialog } from "./ui/confirm-dialog";
import "./x-workspace.css";

type TreeNode = {
  path: string;
  name: string;
  kind: "file" | "folder";
  fileKind?: "note" | "text" | "binary";
  children: TreeNode[];
};

type SearchHit = { path: string; line: number; snippet: string };

type ConfirmState =
  | {
      kind: "discard";
      path: string;
      /** Exact workspace-scoped draft key being discarded. */
      key: string;
      run: () => void | Promise<void>;
      onCancel?: () => void;
    }
  | { kind: "trash"; note: Note; dirty: boolean };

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

function draftKey(path: string): string {
  return `note:${path}`;
}

/**
 * General-file drafts are scoped by the workspace that owns the bytes. The
 * canonical workspace keeps the historical `file:<path>` key so reviewed
 * canonical editing tests and any stored draft contract stay compatible;
 * every foreign workspace gets its own namespace.
 */
function fileDraftKey(
  workspaceId: string | null,
  path: string,
  canonicalId: string | null,
): string {
  if (canonicalId !== null && workspaceId === canonicalId) {
    return `file:${path}`;
  }
  return `file:${workspaceId ?? "unknown"}:${path}`;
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

function relativeFrom(basePath: string | undefined, target: string): string | null {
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
  if (!decoded || decoded.startsWith("/") || decoded.includes("\\")) return null;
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
  onToggle,
  onOpen,
}: {
  nodes: TreeNode[];
  depth: number;
  collapsed: Set<string>;
  filtering: boolean;
  selectedPath?: string;
  busy: boolean;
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
              {expanded && (
                <div role="group" aria-label={`${node.path} contents`}>
                  <TreeRows
                    nodes={node.children}
                    depth={depth + 1}
                    collapsed={collapsed}
                    filtering={filtering}
                    selectedPath={selectedPath}
                    busy={busy}
                    onToggle={onToggle}
                    onOpen={onOpen}
                  />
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
async function readNoteBounded(
  notePath: string,
): Promise<{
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
 * workspace-scoped file route and drafts under the workspace-scoped file
 * draft key. A background pane never reads another workspace's bytes through
 * the canonical note API.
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
  const readLimit = metadata?.kind === "binary" ? MAX_IMAGE_BYTES : MAX_TEXT_BYTES;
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
  rename,
  onOpenNote,
  onEdited,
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
  linkSettings: WorkspaceLinkSettings | null;
  /** The last completed rename, for retained-source reconciliation. */
  rename?: PaneRename | null;
  onOpenNote: (path: string) => void;
  /** Called after each edit (the machinery clears its message). */
  onEdited: (next: string) => void;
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
  // retained copy is never carried byte-stale. The draft layer is untouched
  // — text typed while the rename was pending keeps winning over this base
  // (submit() already moved that draft to the new key). Any other path
  // change still drops the source and reads afresh. `anchor` tracks the path
  // `known` was rendered for plus the last rename this pane consumed (a
  // fresh pane starts past every rename that predates it, and each rename is
  // consumed once per pane), so a stale rename can never carry an unrelated
  // later change.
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
  const [noteDraft, setNoteDraft] = useDraft(
    noteSource ? draftKey(noteSource.path) : null,
    noteSource?.content ?? "",
  );
  const [fileDraft, setFileDraft] = useDraft(
    fileSource
      ? fileDraftKey(
          fileSource.workspaceId,
          fileSource.path,
          canonicalWorkspaceId,
        )
      : null,
    fileSource?.text ?? "",
  );

  const showPreview = (focused ? preview : internalPreview) && !!noteSource;
  const showHistory = focused && historyOpen;
  // A retained document always keeps its editor mounted and visible: a null
  // global note (an empty focused pane, an in-flight focus-switch load) only
  // means the machinery contributes no chrome — it must never unmount the
  // pane's editor and destroy its undo history.
  const showRegion = focused ? regionAllowed || !!source : !!source;
  const dirty =
    source?.kind === "note"
      ? noteDraft !== source.content
      : source?.kind === "file"
        ? fileDraft !== source.text
        : false;

  return (
    <>
      {focused ? null : (
        <div className="pane-secondary-head">
          <h3>{path ?? "Empty"}</h3>
          <span
            className={"save-indicator " + (dirty ? "warning-text" : "muted")}
          >
            {dirty
              ? "● Unsaved changes"
              : isDemo
                ? "✓ In browser"
                : "✓ On disk"}
          </span>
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
        historySlot ?? null
      ) : showRegion && showPreview ? (
        previewSlot ?? (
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
              )
            }
          />
        )
      ) : showRegion && noteSource ? (
        <NoteEditor
          value={noteDraft}
          currentPath={path ?? undefined}
          noteNames={notePaths}
          linkSettings={linkSettings}
          onOpenNote={onOpenNote}
          onChange={(next) => {
            setNoteDraft(next);
            onEdited(next);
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
            setFileDraft(e.target.value);
            onEdited(e.target.value);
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
        <p className="pane-secondary-body muted">
          This pane has no open note.
        </p>
      )}
    </>
  );
}

export function XWorkspace({
  reportDirty,
  requestedPath,
  selectedWorkspaceId,
  revealPath,
  onOpened,
}: {
  reportDirty: (dirty: boolean) => void;
  requestedPath?: string | null;
  /**
   * Shell-selected registered workspace for the Notes surface. When set to a
   * workspace other than the canonical notes workspace, the tree is built only
   * from that workspace's general-file listing; notes/trash/search stay tied to
   * the canonical workspace and are not presented as the selected one.
   */
  selectedWorkspaceId?: string | null;
  /** A directory to reveal (focused subtree) instead of a file to open. */
  revealPath?: string | null;
  onOpened?: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]),
    [trash, setTrash] = useState<TrashItem[]>([]),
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
    [view, setView] = useState<"files" | "trash">("files"),
    [preview, setPreview] = useState(false),
    [docFullWidth, setDocFullWidth] = useState(false),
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
    [savingNote, setSavingNote] = useState(false),
    [savingFile, setSavingFile] = useState(false),
    [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // The tabbed pane tree behind the center area. shortcut: pane layout is
  // not persisted across reloads — add saved layouts when asked.
  const [paneState, dispatchPane] = useReducer(
    paneReducer,
    undefined,
    initialPaneState,
  );
  // The last completed rename, handed to every pane body so a pane whose
  // path the rename rewrote can carry its retained source (loaded bytes and
  // identity) to the new path instead of dropping its editor for a refetch.
  // `seq` is consumed once per pane, so a stale rename can never re-apply to
  // an unrelated later path change of the same shape.
  const paneRenameSeqRef = useRef(0);
  const [paneRename, setPaneRename] = useState<PaneRename | null>(null);
  const [splitMenu, setSplitMenu] = useState<{
    paneId: string;
    x: number;
    y: number;
  } | null>(null);
  // The focused pane owns the editor machinery, the URL and the backlinks
  // rail; every other pane runs its own editor/preview/draft.
  const focusedPane =
    paneState.panes.find((pane) => pane.id === paneState.activeId) ??
    paneState.panes[0];
  const [draft, setDraft] = useDraft(
    note ? draftKey(note.path) : null,
    note?.content ?? "",
  );
  // Canonical identity is captured once discovery succeeds; null means it is
  // not yet positively established and canonical note APIs must fail closed
  // for an explicitly selected workspace.
  const canonicalWorkspaceIdRef = useRef<string | null>(null);
  const textFile: GeneralFile | null =
    generalFile && generalFile.file.kind === "text" ? generalFile : null;
  const [fileDraft, setFileDraft] = useDraft(
    textFile &&
      textFile.text !== null &&
      !textFile.tooLarge &&
      !textFile.downloadOnly &&
      !textFile.editBlocked &&
      textFile.newline !== "mixed"
      ? fileDraftKey(
          textFile.workspaceId,
          textFile.file.path,
          canonicalWorkspaceIdRef.current,
        )
      : null,
    textFile?.text ?? "",
  );
  const noteDirty = !!note && draft !== note.content;
  const fileDirty =
    !!textFile && !textFile.tooLarge && fileDraft !== (textFile.text ?? "");
  const dirty = noteDirty || fileDirty;
  const localPathRef = useRef<string | null>(null);
  const localWorkspaceIdRef = useRef<string | null>(null);
  const activePath = note?.path ?? generalFile?.file.path;
  const activePathRef = useRef<string | undefined>(activePath);
  activePathRef.current = activePath;
  const noteRef = useRef<Note | null>(note);
  noteRef.current = note;
  const generalRef = useRef<GeneralFile | null>(generalFile);
  generalRef.current = generalFile;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const fileDraftRef = useRef(fileDraft);
  fileDraftRef.current = fileDraft;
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
  const activeDraftKeyRef = useRef<string | null>(null);
  activeDraftKeyRef.current = note
    ? draftKey(note.path)
    : textFile
      ? fileDraftKey(
          textFile.workspaceId,
          textFile.file.path,
          canonicalWorkspaceIdRef.current,
        )
      : null;
  const assetUrlsRef = useRef(new Map<string, string>());
  const assetPendingRef = useRef(new Set<string>());
  const editorHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const savingNoteRef = useRef(false);
  const savingFileRef = useRef(false);
  const pendingSaveKeysRef = useRef(new Set<string>());
  const saveEpochRef = useRef<Record<string, number>>({});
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

  useEffect(() => {
    reportDirty(dirty);
    return () => reportDirty(false);
  }, [dirty, reportDirty]);

  // The document-column preference belongs to the workspace being browsed and
  // persists in the workspace state JSON; adopting a workspace restores its
  // own choice.
  useEffect(() => {
    setDocFullWidth(
      readWorkspaceState(workspaceId ?? null).noteFullWidth === true,
    );
  }, [workspaceId]);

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
    const [e, t] = await Promise.all([api.entries(), api.trashList()]);
    setEntries(e);
    setTrash(t);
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
   */
  function syncUrl(
    notePath?: string,
    replace = false,
    ownerWorkspaceId?: string | null,
  ) {
    if (!surfaceIsActive()) return;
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

  function guardThen(
    run: () => void | Promise<void>,
    onCancel?: () => void,
  ) {
    if (!dirty) {
      void run();
      return;
    }
    const guardedPath = activePathRef.current;
    const guardedKey = activeDraftKeyRef.current;
    if (!guardedPath || !guardedKey) return;
    setConfirm({
      kind: "discard",
      path: guardedPath,
      key: guardedKey,
      run,
      onCancel,
    });
  }

  /**
   * Capture the draft version the user has actually authorized leaving (the
   * value at navigation/confirm time). A newer value typed during the pending
   * request is never deleted; it keeps the old document's committed baseline
   * so returning to that document still shows unsaved work.
   */
  type LeavingDraft = {
    key: string;
    authorized?: string;
    baseline: string;
    saveEpoch: number;
  };
  function captureLeavingDraft(): LeavingDraft | null {
    const key = activeDraftKeyRef.current;
    if (!key) return null;
    const committed = noteRef.current
      ? noteRef.current.content
      : (generalRef.current?.text ?? "");
    return {
      key,
      authorized: DraftStore.get(key),
      baseline: committed,
      saveEpoch: saveEpochRef.current[key] ?? 0,
    };
  }

  function settleLeavingDraft(leaving: LeavingDraft | null): void {
    if (!leaving) return;
    const current = DraftStore.get(leaving.key);
    if ((saveEpochRef.current[leaving.key] ?? 0) !== leaving.saveEpoch) {
      // Save reconciliation owns the authoritative baseline now. It must win
      // even while the save's outer cleanup has not removed the pending key.
      return;
    }
    if (pendingSaveKeysRef.current.has(leaving.key)) {
      // A save is still in flight at the pre-save epoch. Keep the retained
      // value against the current baseline; successful reconciliation will
      // advance it before this record is considered clean.
      if (current !== undefined) {
        DraftStore.set(leaving.key, current, leaving.baseline);
      }
      return;
    }
    if (current === undefined || current === leaving.authorized) {
      DraftStore.clear(leaving.key);
      return;
    }
    DraftStore.set(leaving.key, current, leaving.baseline);
  }

  /**
   * Advance the committed baseline for a successful save even when the note
   * is no longer foreground. Clearing only the submitted value is wrong when
   * the retained value is different: it must be compared against the new
   * saved bytes, or global dirty protection becomes falsely clean.
   */
  function reconcileSavedDraft(
    key: string,
    submitted: string,
    savedValue: string,
  ): void {
    const latest = DraftStore.get(key);
    if (latest === undefined || latest === submitted) {
      DraftStore.clearIfUnchanged(key, submitted);
      return;
    }
    DraftStore.set(key, latest, savedValue);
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
   * the unsaved-draft guard lets the navigation run AND the reopened target
   * lands on screen (`onLanded`); the reopened target is marked
   * `fromNavHistory` so it never records a fresh entry.
   */
  function moveNoteNav(direction: "back" | "forward") {
    const move =
      direction === "back"
        ? noteNavBack(navHistoryRef.current)
        : noteNavForward(navHistoryRef.current);
    if (!move) return;
    guardThen(() =>
      openPath(move.path, {
        fromNavHistory: true,
        onLanded: () => {
          navHistoryRef.current = move.history;
        },
      }),
    );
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
       * history and without settling the leaving pane's draft — drafts are
       * keyed per path and stay in DraftStore across focus moves.
       */
      switchFocus?: boolean;
    },
  ) {
    const token = beginSelection();
    beginSelectionIdentity();
    setDirectoryFilter(null);
    const leaving = options?.switchFocus ? null : captureLeavingDraft();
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
        settleLeavingDraft(leaving);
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
          dispatchPane({ type: "open", path: targetPath });
          noteLanded(targetPath, options);
          return;
        }
        const next = read.note;
        setNote(next);
        setGeneralFile(null);
        setPreview(false);
        setForm(null);
        setView("files");
        setMobilePane("editor");
        if (!options?.keepHistory) setHistoryOpen(false);
        syncUrl(next.path, false, canonicalId ?? undefined);
        dispatchPane({ type: "open", path: next.path });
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
        settleLeavingDraft(leaving);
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
        dispatchPane({ type: "open", path: descriptor.path });
        return;
      }
      if (descriptor && descriptor.size > readLimit) {
        if (!selectionCurrent(token)) return;
        settleLeavingDraft(leaving);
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
        dispatchPane({ type: "open", path: descriptor.path });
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
        settleLeavingDraft(leaving);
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
        dispatchPane({ type: "open", path: targetPath });
        return;
      }
      if (!selectionCurrent(token)) return;
      settleLeavingDraft(leaving);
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
      dispatchPane({ type: "open", path: contents.file.path });
      setWorkspaceFiles((current) =>
        current.some((file) => file.path === contents.file.path)
          ? current
          : [...current, contents.file],
      );
    });
  }

  function requestOpen(targetPath: string, onCancel?: () => void) {
    guardThen(() => openPath(targetPath), onCancel);
  }

  function loadDaily() {
    if (foreignWorkspace || foreignWorkspaceNow()) return;
    guardThen(() => {
      const token = beginSelection();
      beginSelectionIdentity();
      const leaving = captureLeavingDraft();
      void action(async () => {
        const next = await api.daily();
        if (!selectionCurrent(token)) return;
        settleLeavingDraft(leaving);
        if (!surfaceIsActive()) return;
        setNoteLimit(null);
        setNote(next);
        setGeneralFile(null);
        setPreview(false);
        setForm(null);
        setView("files");
        setHistoryOpen(false);
        setMobilePane("editor");
        syncUrl(next.path, false, canonicalWorkspaceIdRef.current ?? undefined);
        recordNoteView(next.path);
        dispatchPane({ type: "open", path: next.path });
        setMessage(isDemo ? "Today's sample note" : "Today's note on disk");
        await refresh();
      });
    });
  }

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
      const current =
        canonicalWorkspaceIdRef.current ?? workspaceIdRef.current;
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
   * outstanding read/command token is invalidated. Drafts are not deleted:
   * they stay in DraftStore under their complete workspace+path key and are
   * restored if the user returns to that workspace and file.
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
    activeDraftKeyRef.current = null;
    localPathRef.current = null;
    localWorkspaceIdRef.current = null;
    requestedAttemptRef.current = null;
    setNote(null);
    dispatchPane({ type: "reset" });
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
   * the user actually went while apply was in flight. A draft typed after the
   * confirmed version is preserved; only the reviewed version is discarded.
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

  async function handleRestored(
    _snapshot: Snapshot,
    info: { path?: string; draftAtConfirm: string | null },
  ) {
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
    if (
      !selectionCurrent(token) ||
      noteRef.current?.path !== restoredPath
    ) {
      return;
    }
    const key = draftKey(restoredPath);
    const current = DraftStore.get(key);
    const reviewedDraft =
      info.draftAtConfirm !== null && current === info.draftAtConfirm;
    if (
      current === undefined ||
      current === next.content ||
      reviewedDraft
    ) {
      DraftStore.clear(key);
    } else {
      // Newer text: keep it and move the committed baseline to restored bytes.
      DraftStore.set(key, current, next.content);
    }
    setNote(next);
  }

  /** Reconcile bytes after an uncertain apply without discarding any draft. */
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
    const key = draftKey(target);
    const current = DraftStore.get(key);
    if (current === undefined || current === next.content) {
      DraftStore.clear(key);
    } else {
      DraftStore.set(key, current, next.content);
    }
    setNote(next);
  }

  function openHistory() {
    setPreview(false);
    setHistoryOpen(true);
  }

  function begin(kind: "note" | "folder" | "rename") {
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
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      mobileReturnFocusRef.current = document.activeElement;
    }
    guardThen(() => {
      setForm(kind);
      setPath("");
      setError("");
      // Creation forms live in the editor pane; reveal that pane on phones
      // instead of rendering an unreachable form behind the focused file rail.
      setMobilePane("editor");
    });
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
    const derived = deriveCreatePath(name, currentPath, settings, notePaths);
    if (!derived) {
      // Ambiguity is not absence: refuse visibly rather than create a note
      // the original link would still not resolve to.
      const reason = settings
        ? resolveObsidianNote(name, notePaths, currentPath, settings).reason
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
    guardThen(() => {
      setForm("note");
      setPath(derived);
      setError("");
      setMessage("");
      setMobilePane("editor");
    });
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

  // Deep links, browser back/forward and Review/Projects requests all arrive
  // as a requestedPath. A declined discard puts the URL back on the open note.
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
    guardThen(
      () =>
        openPath(requestedPath).finally(() => {
          if (live) onOpened?.();
        }),
      () => {
        if (!live) return;
        syncUrl(activePathRef.current, true, activeOwner);
        onOpened?.();
      },
    );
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
    const normalized =
      revealPath === "." ? "" : revealPath.replace(/\/+$/, "");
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

  async function saveNote() {
    const currentNote = note;
    if (!currentNote || savingNoteRef.current) return;
    const submitted = draft;
    const key = draftKey(currentNote.path);
    const token = selectionRef.current;
    const canonicalId = canonicalWorkspaceIdRef.current;
    const generation = workspaceGenerationRef.current;
    savingNoteRef.current = true;
    setSavingNote(true);
    pendingSaveKeysRef.current.add(key);
    try {
      await action(async () => {
        const saved = await api.save(currentNote, submitted);
        saveEpochRef.current[key] = (saveEpochRef.current[key] ?? 0) + 1;
        // The note model is only allowed to reconcile while the same canonical
        // note still owns the visible editor; a workspace switch detaches it.
        const ownerIsCurrent =
          noteRef.current?.path === currentNote.path &&
          workspaceGenerationRef.current === generation &&
          (selectedWorkspaceIdRef.current === null ||
            workspaceIdRef.current === canonicalId);
        reconcileSavedDraft(key, submitted, saved.content);
        if (ownerIsCurrent) {
          setNote(saved);
        }
        if (ownerIsCurrent && selectionCurrent(token) && surfaceIsActive()) {
          setMessage(isDemo ? "Saved in browser" : "Saved to disk");
        }
      });
    } finally {
      savingNoteRef.current = false;
      setSavingNote(false);
      pendingSaveKeysRef.current.delete(key);
    }
  }

  async function saveGeneralFile() {
    const current = generalRef.current;
    if (
      !current ||
      current.file.kind !== "text" ||
      current.tooLarge ||
      current.downloadOnly ||
      current.editBlocked ||
      current.newline === "mixed" ||
      !current.workspaceId ||
      savingFileRef.current
    ) {
      return;
    }
    const submitted = fileDraftRef.current;
    const path = current.file.path;
    const ownerId = current.workspaceId;
    const key = fileDraftKey(
      ownerId,
      path,
      canonicalWorkspaceIdRef.current,
    );
    const token = selectionRef.current;
    const generation = workspaceGenerationRef.current;
    savingFileRef.current = true;
    setSavingFile(true);
    pendingSaveKeysRef.current.add(key);
    try {
      await action(async () => {
        if (typeof api.saveWorkspaceFile !== "function") {
          throw new Error("This workspace cannot write file bytes.");
        }
        // The textarea is UTF-16 characters; the advertised limit is bytes.
        // Encode with the source newline convention before enforcing it, and
        // never clear the draft just because the paste was too large.
        const bytes = encodeEditableText(submitted, current.newline);
        if (bytes.length > MAX_TEXT_BYTES) {
          throw new Error(
            `This edit encodes to ${formatSize(bytes.length)}, above the ${formatSize(MAX_TEXT_BYTES)} text-edit limit. The draft was kept; shorten it or download the file.`,
          );
        }
        const saved = await api.saveWorkspaceFile(
          ownerId,
          path,
          current.file.revision,
          bytes,
        );
        saveEpochRef.current[key] = (saveEpochRef.current[key] ?? 0) + 1;
        const sameOwner =
          generalRef.current?.file.path === path &&
          generalRef.current.workspaceId === ownerId;
        const ownerIsCurrent =
          workspaceIdRef.current === ownerId &&
          workspaceGenerationRef.current === generation;
        const foreground =
          sameOwner &&
          ownerIsCurrent &&
          selectionCurrent(token) &&
          surfaceIsActive();
        // Reconcile only the draft that belongs to the captured workspace.
        reconcileSavedDraft(key, submitted, submitted);
        if (ownerIsCurrent) {
          setWorkspaceFiles((files: WorkspaceFile[]) =>
            files.map((file: WorkspaceFile) =>
              file.path === path ? saved : file,
            ),
          );
        }
        if (sameOwner && ownerIsCurrent) {
          // Keep the mounted file model consistent with the authoritative
          // saved revision even after surface departure; no navigation.
          setGeneralFile({
            ...current,
            file: saved,
            bytes,
            text: submitted,
            bytesLoaded: true,
            newline: current.newline,
          });
        }
        if (foreground) {
          setMessage(isDemo ? "Saved in browser" : "Saved to disk");
        }
      });
    } finally {
      savingFileRef.current = false;
      setSavingFile(false);
      pendingSaveKeysRef.current.delete(key);
    }
  }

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
    const leaving = captureLeavingDraft();
    const destination = path;
    const renameSource = form === "rename" ? note : null;
    await action(async () => {
      if (form === "rename") {
        if (!renameSource) return;
        if (dirty) {
          throw new Error("Save before renaming");
        }
        const old = renameSource;
        const renamed = await api.rename(old, destination);
        const oldKey = draftKey(old.path);
        const newKey = draftKey(renamed.path);
        const latest = DraftStore.get(oldKey);
        const newer =
          latest !== undefined && latest !== old.content ? latest : undefined;
        DraftStore.clear(oldKey);
        if (newer !== undefined) {
          // Carry text typed while the rename was pending to the new identity;
          // the server's bytes are still the pre-typing baseline.
          DraftStore.set(newKey, newer, renamed.content);
        }
        const requestedOther =
          !!requestedPathRef.current &&
          requestedPathRef.current !== old.path;
        // Rename reconciliation across panes runs INDEPENDENT of foreground
        // navigation: every pane displaying the old path follows the rename —
        // a retained pane left identifying as the old path would 404 on
        // activation ("Note not found") — and each such pane body carries its
        // retained source to the new identity (PaneBody) on the SERVER's
        // returned authoritative bytes (the moved-note pass may rewrite the
        // note's own links). No navigation is implied: only paths that
        // matched the rename move.
        dispatchPane({ type: "rename", from: old.path, to: renamed.path });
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
        await api.folder(destination);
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
        if (
          workspaceGenerationRef.current !== generation ||
          !selectionCurrent(token)
        ) {
          return;
        }
        settleLeavingDraft(leaving);
        if (!surfaceIsActive()) {
          setForm(null);
          return;
        }
        setNote(created);
        dispatchPane({ type: "open", path: created.path });
        setNoteLimit(null);
        beginSelectionIdentity();
        setGeneralFile(null);
        setPreview(false);
        setHistoryOpen(false);
        setMobilePane("editor");
        syncUrl(created.path, false, canonicalWorkspaceIdRef.current ?? undefined);
        // The created note is a note view change like any other, so Back from
        // it returns to the source note. The unresolved-path CLICK itself
        // records nothing — it only opened this form.
        recordNoteView(created.path);
        setMessage(isDemo ? "Created in browser" : "Created on disk");
      }
      setForm(null);
      // Keep `busy` scoped to the mutation itself: an ordinary post-create
      // refresh must not leave Save disabled while the editor is already live.
      if (workspaceGenerationRef.current === generation) {
        void refresh().catch((e) => setError((e as Error).message));
      }
    });
  }

  function switchView(next: "files" | "trash") {
    if (next === "files") {
      setView("files");
      return;
    }
    if (foreignWorkspace || foreignWorkspaceNow()) return;
    guardThen(() => {
      beginSelectionIdentity();
      setView("trash");
      setNote(null);
      dispatchPane({ type: "clearActive" });
      setGeneralFile(null);
      setNoteLimit(null);
      setPreview(false);
      setHistoryOpen(false);
      setForm(null);
      setError("");
      setMobilePane("files");
      syncUrl(undefined, true, workspaceIdRef.current);
    });
  }

  function confirmDiscard() {
    const current = confirm;
    if (!current || current.kind !== "discard") return;
    setConfirm(null);
    // Only the exact workspace-scoped draft the user agreed to discard.
    DraftStore.clear(current.key);
    void current.run();
  }

  function cancelConfirm() {
    const current = confirm;
    setConfirm(null);
    if (current?.kind === "discard") current.onCancel?.();
  }

  function confirmTrash() {
    const current = confirm;
    if (!current || current.kind !== "trash") return;
    setConfirm(null);
    const target = current.note;
    if (foreignWorkspaceNow()) return;
    const token = selectionRef.current;
    const generation = workspaceGenerationRef.current;
    const key = draftKey(target.path);
    const authorized = DraftStore.get(key);
    void action(async () => {
      await api.trash(target);
      const latest = DraftStore.get(key);
      if (latest === undefined || latest === authorized) {
        DraftStore.clear(key);
      } else {
        // Text typed while the trash request was pending is kept as a draft
        // against the note's old bytes; it is not silently deleted.
        DraftStore.set(key, latest, target.content);
      }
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
        dispatchPane({ type: "clearActive" });
        setNoteLimit(null);
        setPreview(false);
        setHistoryOpen(false);
        if (surfaceIsActive()) {
          syncUrl(
            undefined,
            true,
            canonicalWorkspaceIdRef.current ?? undefined,
          );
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
  const fileTextEditable =
    !!textFile &&
    textFile.text !== null &&
    !textFile.tooLarge &&
    !textFile.downloadOnly &&
    !textFile.editBlocked &&
    textFile.newline !== "mixed" &&
    textFile.file.kind === "text";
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
   * Detach the machinery's document. Focusing or closing onto an empty pane
   * shows the empty state — never another pane's note. Nothing is discarded:
   * drafts are keyed per path and stay in DraftStore.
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
   * Focus a pane. The focused pane's note is what the editor machinery, the
   * URL and the backlinks rail show. Switching focus loads that pane's note
   * but records no note open — the nav history records the focused pane's
   * opens — and never discards the leaving pane's draft: drafts are keyed per
   * path and stay in DraftStore across focus moves. An empty pane detaches
   * the machinery instead of keeping the previous pane's document.
   */
  function focusPane(paneId: string) {
    const pane = paneState.panes.find((candidate) => candidate.id === paneId);
    if (!pane || pane.id === paneState.activeId) return;
    dispatchPane({ type: "focus", paneId });
    if (!pane.path) {
      detachSelection();
    } else if (pane.path !== activePathRef.current) {
      void openPath(pane.path, { switchFocus: true });
    }
  }

  /** Close a pane from its tab. The reducer focuses a neighbor when needed. */
  function closePaneById(paneId: string) {
    const next = closePane(paneState, paneId);
    if (next === paneState) return;
    dispatchPane({ type: "close", paneId });
    if (next.activeId !== paneState.activeId) {
      const neighbor = next.panes.find((pane) => pane.id === next.activeId);
      if (!neighbor?.path) {
        detachSelection();
      } else if (neighbor.path !== activePathRef.current) {
        void openPath(neighbor.path, { switchFocus: true });
      }
    }
  }

  /** Split from a tab or the pane's context menu; the new pane is focused. */
  function splitPaneById(paneId: string, dir: PaneSplitDir) {
    const source = paneState.panes.find((pane) => pane.id === paneId);
    if (!source) return;
    dispatchPane({ type: "split", paneId, dir });
    if (source.path && source.path !== activePathRef.current) {
      void openPath(source.path, { switchFocus: true });
    }
  }

  /**
   * The split menu lives on each tab bar; with a single pane there is no tab
   * bar (no visible chrome change until split), so the pane's own chrome
   * offers the same menu — never the document, whose native context menu the
   * editor keeps for copy/paste.
   */
  function handlePaneContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    if (
      target.closest(
        ".cm-content, textarea, input, select, [contenteditable='true'], " +
          ".note-preview, .hover-preview__card, img, picture, video, svg, canvas",
      )
    ) {
      return;
    }
    const leaf = target.closest<HTMLElement>("[data-pane-id]");
    event.preventDefault();
    setSplitMenu({
      paneId: leaf?.dataset.paneId ?? focusedPane.id,
      x: event.clientX,
      y: event.clientY,
    });
  }

  /**
   * The backlinks rail (Task 9) binds to the FOCUSED pane's note: it follows
   * focus moves between panes and re-fetches for each newly focused path.
   */
  const backlinksPath: string | null =
    view === "files" && note && note.path === focusedPane.path
      ? note.path
      : null;

  const editorAbove = (
    <>
        {error && (
          <div role="alert" className="notice error">
            {error}{" "}
            {activePath && (
              <button
                disabled={busy}
                onClick={() =>
                  guardThen(() => openPath(activePath))
                }
              >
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
                placeholder={
                  form === "folder" ? "Projects" : "Projects/note.md"
                }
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
        {view === "files" && noteLimit ? (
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
                It is above the {formatSize(noteLimit.limit)} note-read limit,
                so no bytes were fetched and nothing was truncated. Open it with
                another tool or reduce it on disk.
              </p>
            </div>
          </>
        ) : view === "files" && note ? (
          <>
            {!historyOpen && (
              <PageIdentity
                key={note.path}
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
                <h2 ref={editorHeadingRef}>{note.path}</h2>
                <span className="micro">
                  {isDemo ? "Browser Markdown" : "Markdown · local disk"}
                </span>
              </div>
              <span
                className={
                  "save-indicator " + (dirty ? "warning-text" : "muted")
                }
              >
                {dirty
                  ? "● Unsaved changes"
                  : isDemo
                    ? "✓ In browser"
                    : "✓ On disk"}
              </span>
            </div>
            {!historyOpen && (
              <PropertiesInspector
                key={note.path}
                noteKey={note.path}
                value={draft}
                onChange={(next) => {
                  setDraft(next);
                  setMessage("");
                }}
                vaultKeys={vaultPropertyKeys}
              />
            )}
            <div className="editor-toolbar">
              <div className="segmented" role="group" aria-label="Note mode">
                <button
                  className={!preview && !historyOpen ? "selected" : ""}
                  aria-pressed={!preview && !historyOpen}
                  onClick={() => {
                    setPreview(false);
                    setHistoryOpen(false);
                  }}
                >
                  Edit
                </button>
                <button
                  className={preview && !historyOpen ? "selected" : ""}
                  aria-pressed={preview && !historyOpen}
                  onClick={() => {
                    setPreview(true);
                    setHistoryOpen(false);
                  }}
                >
                  Preview
                </button>
                <button
                  className={historyOpen ? "selected" : ""}
                  aria-pressed={historyOpen}
                  onClick={openHistory}
                >
                  History
                </button>
              </div>
              <button
                type="button"
                className="doc-width-toggle"
                aria-pressed={docFullWidth}
                title={
                  docFullWidth
                    ? "Fit the document to a reading column"
                    : "Stretch the document across the pane"
                }
                onClick={() => {
                  const next = !docFullWidth;
                  setDocFullWidth(next);
                  writeWorkspaceState(workspaceIdRef.current, {
                    noteFullWidth: next,
                  });
                }}
              >
                Full width
              </button>
              <button
                onClick={() => begin("rename")}
                disabled={busy || dirty}
                title={dirty ? "Save before renaming" : ""}
              >
                Rename / move
              </button>
              <button
                className="danger-quiet"
                disabled={busy}
                onClick={() =>
                  setConfirm({ kind: "trash", note, dirty })
                }
              >
                Move to trash
              </button>
              <button
                className="primary"
                disabled={busy || !dirty}
                onClick={() => void saveNote()}
              >
                Save note
              </button>
            </div>
          </>
        ) : view === "files" && generalFile && activeFile ? (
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
              <span
                className={
                  "save-indicator " + (fileDirty ? "warning-text" : "muted")
                }
              >
                {fileDirty
                  ? "● Unsaved changes"
                  : isDemo
                    ? "✓ In browser"
                    : "✓ On disk"}
              </span>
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
              {fileTextEditable && (
                <button
                  className="primary"
                  disabled={busy || !fileDirty}
                  onClick={() => void saveGeneralFile()}
                >
                  Save file
                </button>
              )}
            </div>
            {generalTooLarge ? (
              <div className="general-file general-file--limited" role="status">
                <h3>Preview limit reached</h3>
                <p>
                  This file is{" "}
                  {tooLargeSize === null ? "larger than the read bound" : formatSize(tooLargeSize)},
                  above the {formatSize(tooLargeLimit)} limit enforced for this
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
                <p>{generalFile.editBlocked} {downloadInstruction}</p>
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
            <div className="editor-footer">
              <span>
                {fileTextEditable
                  ? `Byte-bounded text edit · limit ${formatSize(MAX_TEXT_BYTES)}`
                  : demoDownloadUnavailable
                    ? "Exact bytes are not available in this browser demo"
                    : "Exact source bytes · use Download"}
              </span>
              <span>rev {activeFile.revision.slice(0, 8)}</span>
            </div>
          </>
        ) : (
          // With no global note, the machinery contributes no chrome: a
          // retained pane's editor below is the content, so the empty-state
          // card only shows when the focused pane has no document at all.
          !form &&
          !focusedPane.path && (
            <div className="editor-empty">
              <span className="empty-glyph" aria-hidden="true">
                ▧
              </span>
              <h2>
                {view === "trash"
                  ? "A second chance for your notes."
                  : "Your knowledge, in plain text."}
              </h2>
              <p>
                {view === "trash"
                  ? "Restore a note to its original path. Name collisions are never overwritten."
                  : isDemo
                    ? "Open a sample note or create one. Changes stay in this browser only; no filesystem is connected."
                    : "Open a note, plain-text file or image from the tree. Files stay on disk, ready for the tools you already use."}
              </p>
              {view === "files" && !foreignWorkspace && (
                <button className="primary" onClick={() => begin("note")}>
                  Create first note
                </button>
              )}
              <small>
                Markdown gets the full editor and history. Text files edit under
                a byte limit; binary and active formats download instead of
                running inline. Safe links open existing notes only.
              </small>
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
                {dirty && (
                  <p className="history-warning" role="note">
                    Unsaved edits are not part of any snapshot. Restoring this
                    file refreshes the editor from the checkpoint and discards
                    your draft.
                  </p>
                )}
                {historyTarget ? (
                  <FileHistory
                    key={note.path}
                    workspaceId={historyTarget.id}
                    workspaceName={historyTarget.name}
                    path={note.path}
                    draftVersion={() => {
                      const current = noteRef.current;
                      return current
                        ? (DraftStore.get(draftKey(current.path)) ?? null)
                        : null;
                    }}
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
                    )
                  }
                  resolveAssetUrl={resolveAssetUrl}
                />
              </>
  ) : null;

  const editorBelow = (
    <>
      {view === "files" && !noteLimit && note ? (
            <div className="editor-footer">
              <span>UTF-8 · Markdown · HTML stays text</span>
              <span>rev {note.revision.slice(0, 8)}</span>
            </div>
      ) : null}
    </>
  );

  /**
   * Nested pane rendering. Every pane keeps its own editor instance mounted
   * for its whole life (`PaneBody`); the focused leaf wraps it in the full
   * editor machinery (rename, trash, history, properties).
   */
  function renderPaneLayout(node: PaneLayoutNode | null): ReactNode {
    if (!node) return null;
    if (node.kind === "leaf") {
      const pane = node.pane;
      const focused = pane.id === paneState.activeId;
      return (
        <section
          key={pane.id}
          className={"pane-leaf" + (focused ? " pane-leaf--focused" : "")}
          data-pane-id={pane.id}
        >
          {paneState.panes.length > 1 ? (
            <TabBar
              pane={pane}
              active={focused}
              onActivate={() => focusPane(pane.id)}
              onClose={() => closePaneById(pane.id)}
              onSplit={(dir) => splitPaneById(pane.id, dir)}
            />
          ) : null}
          {focused ? editorAbove : null}
          <PaneBody
            path={pane.path}
            focused={focused}
            preview={preview}
            historyOpen={historyOpen}
            regionAllowed={view === "files" && !noteLimit && !!note}
            committedNote={note && note.path === pane.path ? note : null}
            canonicalWorkspaceId={canonicalWorkspaceIdRef.current}
            currentWorkspaceId={workspaceIdRef.current}
            notePaths={notePaths}
            linkSettings={linkSettingsStatus === "ready" ? linkSettings : null}
            rename={paneRename}
            onOpenNote={requestOpen}
            onEdited={() => setMessage("")}
            historySlot={focused && historyOpen ? noteHistorySection : null}
            previewSlot={focused ? notePreviewSlot : null}
          />
          {focused ? editorBelow : null}
        </section>
      );
    }
    return (
      <div className="pane-split" data-dir={node.dir}>
        {renderPaneLayout(node.children[0])}
        {renderPaneLayout(node.children[1])}
      </div>
    );
  }

  return (
    <section
      ref={rootRef}
      className="x-layout x-workspace"
      data-mobile-pane={mobilePane}
      data-doc-width={docFullWidth ? "full" : "column"}
    >
      <aside className="file-pane">
        <div className="pane-heading">
          <strong>Notes</strong>
          <span className="micro">
            {isDemo
              ? "BROWSER DEMO"
              : foreignWorkspace
                ? "SELECTED WORKSPACE"
                : "FILESYSTEM"}
          </span>
        </div>
        <div className="segmented" role="group" aria-label="Workspace view">
          <button
            className={view === "files" ? "selected" : ""}
            aria-pressed={view === "files"}
            onClick={() => switchView("files")}
          >
            Files
          </button>
          {!foreignWorkspace && (
            <button
              className={view === "trash" ? "selected" : ""}
              aria-pressed={view === "trash"}
              onClick={() => switchView("trash")}
            >
              Trash ({trash.length})
            </button>
          )}
        </div>
        {view === "files" && (
          <>
            <div className="file-search">
              <label htmlFor="note-filter">Filter paths</label>
              <input
                id="note-filter"
                className="search"
                placeholder="Filter paths…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {!foreignWorkspace && (
                <>
                  <label htmlFor="note-content-search">
                    Search note contents
                  </label>
                  <div className="content-search-field">
                    <Search size={13} aria-hidden="true" />
                    <input
                      id="note-content-search"
                      className="search content-search-input"
                      placeholder="Search note contents…"
                      value={contentQuery}
                      onChange={(e) => setContentQuery(e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>
            {!foreignWorkspace && (
              <div className="file-actions">
                <button
                  className="primary"
                  onClick={() => void loadDaily()}
                  disabled={busy}
                >
                  Today's note
                </button>
                <button onClick={() => begin("note")} disabled={busy}>
                  New note
                </button>
                <button onClick={() => begin("folder")} disabled={busy}>
                  New folder
                </button>
              </div>
            )}
          </>
        )}
        <div className="file-list">
          {loading ? (
            <p className="muted">Loading workspace…</p>
          ) : view === "files" ? (
            <>
              {foreignWorkspace && discoveryError && (
                <p className="file-limit-note" role="status">
                  Canonical Notes identity could not be verified:{" "}
                  {discoveryError} Markdown in this workspace is opened as a
                  workspace file.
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
                  <button
                    type="button"
                    onClick={() => setDirectoryFilter(null)}
                  >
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
                      : "No files yet."}
                    {!foreignWorkspace && (
                      <>
                        <br />
                        Create your first Markdown note.
                      </>
                    )}
                  </p>
                )}
              {(!foreignWorkspace || listingState === "ready") &&
                (scopedEntries.length > 0 || scopedFiles.length > 0) &&
                visibleTree.length === 0 && (
                  <p className="empty-copy">
                    No note paths match “{query.trim()}”.
                  </p>
                )}
              <div className="tree" aria-label="Workspace file tree">
                <TreeRows
                  nodes={visibleTree}
                  depth={0}
                  collapsed={collapsed}
                  filtering={filtering}
                  selectedPath={activePath}
                  busy={busy}
                  onToggle={(folderPath) =>
                    setCollapsed((current) => {
                      const next = new Set(current);
                      if (next.has(folderPath)) next.delete(folderPath);
                      else next.add(folderPath);
                      return next;
                    })
                  }
                  onOpen={requestOpen}
                />
              </div>
              {workspaceFiles.length > 0 && (
                <p className="file-limit-note">
                  Loaded {workspaceFiles.length} workspace file
                  {workspaceFiles.length === 1 ? "" : "s"}
                  {filesCursor
                    ? " · more files are available and not loaded yet"
                    : ""}
                  .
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
                    Indexed Markdown note contents only; attachments, binaries
                    and unlisted files are not searched.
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
                        {contentMeta.caps.hits} hits ·{" "}
                        {contentMeta.caps.files} files ·{" "}
                        {formatSize(contentMeta.caps.fileBytes)} per file ·{" "}
                        {formatSize(contentMeta.caps.totalBytes)} total.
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
                          {contentMeta.warnings.slice(0, 6).map((warning: NoteSearchWarning) => (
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
        </div>
        <div className="pane-foot">
          {isDemo
            ? "Sample notes · browser storage"
            : "Markdown, text and attachments · local disk"}
          <br />
          No private X data connected
        </div>
      </aside>
      <div
        className="editor-pane"
        onContextMenu={handlePaneContextMenu}
      >
        <style>{paneChromeStyles}</style>
        {renderPaneLayout(paneLayout(paneState))}
        {splitMenu && (
          <SplitMenu
            x={splitMenu.x}
            y={splitMenu.y}
            onSplit={(dir) => splitPaneById(splitMenu.paneId, dir)}
            onClose={() => setSplitMenu(null)}
          />
        )}
      </div>
      {backlinksPath && (
        <BacklinksPane path={backlinksPath} onOpenNote={requestOpen} />
      )}
      <ConfirmDialog
        open={confirm?.kind === "discard"}
        title="Discard unsaved changes?"
        description={
          confirm?.kind === "discard"
            ? `Your edits to ${confirm.path} will be lost. This cannot be undone.`
            : ""
        }
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        destructive
        onCancel={cancelConfirm}
        onConfirm={confirmDiscard}
      />
      <ConfirmDialog
        open={confirm?.kind === "trash"}
        title="Move note to trash?"
        description={
          confirm?.kind === "trash"
            ? `${confirm.note.path} moves to recoverable trash.${
                confirm.dirty
                  ? " Unsaved changes will be lost."
                  : ""
              } You can restore it later.`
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
