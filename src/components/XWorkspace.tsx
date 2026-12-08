import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  Search,
} from "lucide-react";
import type { Entry, Note, TrashItem } from "../../shared/types";
import { api, isDemo } from "../api";
import { useDraft } from "../drafts";
import {
  isSafeNotePath,
  readLocation,
  writeLocation,
} from "../navigation";
import { FileHistory } from "./FileHistory";
import { NotePreview } from "./NotePreview";
import { ConfirmDialog } from "./ui/confirm-dialog";
import "./x-workspace.css";

type TreeNode = {
  path: string;
  name: string;
  kind: "file" | "folder";
  children: TreeNode[];
};

type SearchHit = { path: string; line: number; snippet: string };

type ConfirmState =
  | {
      kind: "discard";
      path: string;
      run: () => void | Promise<void>;
      onCancel?: () => void;
    }
  | { kind: "trash"; path: string; dirty: boolean };

function draftKey(path: string): string {
  return `note:${path}`;
}

/** Build a real folder tree from the flat workspace entry list. */
function buildTree(entries: Entry[]): TreeNode[] {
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
    if (nodes.has(entry.path)) continue;
    if (entry.kind === "folder") {
      ensureFolder(entry.path);
      continue;
    }
    const segments = entry.path.split("/");
    const node: TreeNode = {
      path: entry.path,
      name: segments[segments.length - 1],
      kind: "file",
      children: [],
    };
    nodes.set(entry.path, node);
    if (segments.length > 1) {
      ensureFolder(segments.slice(0, -1).join("/")).children.push(node);
    }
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
 * Resolve an Obsidian wikilink against the notes that actually exist. The
 * caller never guesses a path: exact relative/root matches win, then a unique
 * basename match. Ambiguous or missing targets stay explicitly unresolved.
 */
function resolveWikiPath(
  target: string,
  entries: Entry[],
  currentPath?: string,
): string | null {
  const raw = target.trim().replace(/^\.\//, "");
  if (!raw || raw.startsWith("/") || raw.includes("\\")) return null;
  const files = entries.filter((entry) => entry.kind === "file");
  const hasExt = /\.(md|markdown)$/i.test(raw);
  const withExt = hasExt ? raw : `${raw}.md`;
  const withoutExt = raw.replace(/\.(md|markdown)$/i, "").toLowerCase();
  const exact = (candidate: string): string | null => {
    if (!isSafeNotePath(candidate)) return null;
    const match = files.find(
      (entry) => entry.path.toLowerCase() === candidate.toLowerCase(),
    );
    return match ? match.path : null;
  };

  const relative = relativeFrom(currentPath, withExt);
  const relativeHit = relative ? exact(relative) : null;
  if (relativeHit) return relativeHit;

  const rootHit = exact(withExt);
  if (rootHit) return rootHit;

  const matches = files.filter((entry) => {
    const base = entry.path.split("/").pop() ?? "";
    const baseName = base.replace(/\.(md|markdown)$/i, "").toLowerCase();
    const pathName = entry.path.replace(/\.(md|markdown)$/i, "").toLowerCase();
    return baseName === withoutExt || pathName === withoutExt;
  });
  const unique = [...new Set(matches.map((entry) => entry.path))];
  return unique.length === 1 ? unique[0] : null;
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
            className={"file-row tree-file" + (selected ? " selected" : "")}
            key={node.path}
            style={{ paddingLeft: `${10 + depth * 14}px` }}
            onClick={() => onOpen(node.path)}
            disabled={busy}
            title={node.path}
            aria-label={node.path}
            aria-current={selected ? "page" : undefined}
          >
            <FileText size={14} aria-hidden="true" />
            <span className="file-name">{node.name}</span>
          </button>
        );
      })}
    </>
  );
}

export function XWorkspace({
  reportDirty,
  requestedPath,
  onOpened,
}: {
  reportDirty: (dirty: boolean) => void;
  requestedPath?: string | null;
  onOpened?: () => void;
}) {
  const [entries, setEntries] = useState<Entry[]>([]),
    [trash, setTrash] = useState<TrashItem[]>([]),
    [note, setNote] = useState<Note | null>(null),
    [view, setView] = useState<"files" | "trash">("files"),
    [preview, setPreview] = useState(false),
    [query, setQuery] = useState(""),
    [contentQuery, setContentQuery] = useState(""),
    [contentHits, setContentHits] = useState<SearchHit[]>([]),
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
    [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [draft, setDraft, clearDraft] = useDraft(
    note ? draftKey(note.path) : null,
    note?.content ?? "",
  );
  const dirty = !!note && draft !== note.content;
  const localPathRef = useRef<string | null>(null);

  useEffect(() => {
    reportDirty(dirty);
    return () => reportDirty(false);
  }, [dirty, reportDirty]);

  async function refresh() {
    const [e, t] = await Promise.all([api.entries(), api.trashList()]);
    setEntries(e);
    setTrash(t);
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  // Content search is deliberately separate from the path filter: one narrows
  // the tree, the other looks inside note text and reports its own failures.
  useEffect(() => {
    const q = contentQuery.trim();
    if (q.length < 2) {
      setContentHits([]);
      setContentError("");
      setSearching(false);
      return;
    }
    let live = true;
    setSearching(true);
    setContentError("");
    const timer = setTimeout(() => {
      api
        .search(q)
        .then((hits) => {
          if (!live) return;
          setContentHits(hits);
          setSearching(false);
        })
        .catch((e: Error) => {
          if (!live) return;
          setContentHits([]);
          setContentError(e.message || "Content search failed");
          setSearching(false);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [contentQuery]);

  // The history target is fetched lazily: Notes visits that never open the
  // history view make no snapshot-workspace request at all.
  useEffect(() => {
    if (!historyOpen || historyTarget || historyLoading || historyError) return;
    void loadHistoryTarget();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyOpen]);

  async function action(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Keep the shell's URL selection in sync without editing App. */
  function syncUrl(notePath?: string, replace = false) {
    const current = readLocation(new URL(window.location.href));
    const before = window.location.href;
    localPathRef.current = notePath ?? null;
    writeLocation(
      {
        surface: "Notes",
        ...(current.workspaceId ? { workspaceId: current.workspaceId } : {}),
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
    setConfirm({
      kind: "discard",
      path: note!.path,
      run,
      onCancel,
    });
  }

  async function loadNote(
    notePath: string,
    options?: { keepHistory?: boolean },
  ) {
    await action(async () => {
      clearDraft();
      const n = await api.note(notePath);
      setNote(n);
      setPreview(false);
      setForm(null);
      setView("files");
      if (!options?.keepHistory) setHistoryOpen(false);
      syncUrl(n.path);
    });
  }

  function requestOpen(notePath: string, onCancel?: () => void) {
    guardThen(() => loadNote(notePath), onCancel);
  }

  function loadDaily() {
    guardThen(() =>
      action(async () => {
        clearDraft();
        const n = await api.daily();
        setNote(n);
        setPreview(false);
        setForm(null);
        setView("files");
        setHistoryOpen(false);
        syncUrl(n.path);
        setMessage(isDemo ? "Today's sample note" : "Today's note on disk");
        await refresh();
      }),
    );
  }

  /**
   * Snapshots are addressed by workspace id while the Notes API is
   * workspace-relative, so the canonical notes workspace is read once, the
   * first time the history view opens, straight from the existing API.
   */
  async function loadHistoryTarget() {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const workspace = await api.workspace();
      setHistoryTarget({ id: workspace.id, name: workspace.name });
    } catch (e) {
      setHistoryError((e as Error).message || "Workspace unavailable");
    } finally {
      setHistoryLoading(false);
    }
  }

  /**
   * A confirmed restore has already replaced this file, so the editor reloads
   * through the normal loadNote path and the history view stays open on its
   * refreshed timeline instead of dropping the user back to the editor.
   */
  function handleRestored() {
    if (!note) return;
    void loadNote(note.path, { keepHistory: true });
  }

  function openHistory() {
    setPreview(false);
    setHistoryOpen(true);
  }

  function begin(kind: "note" | "folder" | "rename") {
    if (kind === "rename") {
      setForm(kind);
      setPath(note!.path);
      setError("");
      return;
    }
    guardThen(() => {
      setForm(kind);
      setPath("");
      setError("");
    });
  }

  // Deep links, browser back/forward and Review/Projects requests all arrive
  // as a requestedPath. A declined discard puts the URL back on the open note.
  useEffect(() => {
    if (!requestedPath) return;
    if (
      requestedPath === localPathRef.current ||
      requestedPath === note?.path
    ) {
      onOpened?.();
      return;
    }
    // An external request to the note already open is not a reload.
    localPathRef.current = null;
    let live = true;
    guardThen(
      () =>
        loadNote(requestedPath).finally(() => {
          if (live) onOpened?.();
        }),
      () => {
        if (!live) return;
        syncUrl(note?.path, true);
        onOpened?.();
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedPath]);

  async function submit() {
    await action(async () => {
      if (form === "rename" && dirty) {
        throw new Error("Save before renaming");
      }
      if (form === "folder") {
        await api.folder(path);
        setMessage(
          isDemo ? "Folder created in browser" : "Folder created on disk",
        );
      } else if (form === "rename") {
        const old = note!;
        const n = await api.rename(old, path);
        clearDraft();
        setNote(n);
        setPreview(false);
        setHistoryOpen(false);
        syncUrl(n.path, true);
        setMessage(isDemo ? "Renamed in browser" : "Renamed on disk");
      } else {
        const n = await api.create(path);
        if (note) clearDraft();
        setNote(n);
        setPreview(false);
        setHistoryOpen(false);
        syncUrl(n.path);
        setMessage(isDemo ? "Created in browser" : "Created on disk");
      }
      setForm(null);
      await refresh();
    });
  }

  function switchView(next: "files" | "trash") {
    if (next === "files") {
      setView("files");
      return;
    }
    guardThen(() => {
      setView("trash");
      setNote(null);
      setPreview(false);
      setHistoryOpen(false);
      setForm(null);
      setError("");
      syncUrl(undefined, true);
    });
  }

  function confirmDiscard() {
    const current = confirm;
    if (!current || current.kind !== "discard") return;
    setConfirm(null);
    clearDraft();
    void current.run();
  }

  function cancelConfirm() {
    const current = confirm;
    setConfirm(null);
    if (current?.kind === "discard") current.onCancel?.();
  }

  function confirmTrash() {
    const current = confirm;
    if (!current || current.kind !== "trash" || !note) return;
    setConfirm(null);
    void action(async () => {
      await api.trash(note);
      clearDraft();
      setNote(null);
      setPreview(false);
      setHistoryOpen(false);
      syncUrl(undefined, true);
      setMessage("Moved to trash");
      await refresh();
    });
  }

  const tree = buildTree(entries);
  const visibleTree = filterTree(tree, query);
  const filtering = query.trim().length > 0;

  return (
    <section className="x-layout x-workspace">
      <aside className="file-pane">
        <div className="pane-heading">
          <strong>Notes</strong>
          <span className="micro">
            {isDemo ? "BROWSER DEMO" : "FILESYSTEM"}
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
          <button
            className={view === "trash" ? "selected" : ""}
            aria-pressed={view === "trash"}
            onClick={() => switchView("trash")}
          >
            Trash ({trash.length})
          </button>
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
              <label htmlFor="note-content-search">Search note contents</label>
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
            </div>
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
          </>
        )}
        <div className="file-list">
          {loading ? (
            <p className="muted">Loading workspace…</p>
          ) : view === "files" ? (
            <>
              {!entries.length && (
                <p className="empty-copy">
                  No notes yet.
                  <br />
                  Create your first Markdown file.
                </p>
              )}
              {entries.length > 0 && visibleTree.length === 0 && (
                <p className="empty-copy">
                  No note paths match “{query.trim()}”.
                </p>
              )}
              <div className="tree" aria-label="Note tree">
                <TreeRows
                  nodes={visibleTree}
                  depth={0}
                  collapsed={collapsed}
                  filtering={filtering}
                  selectedPath={note?.path}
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
              {contentQuery.trim().length >= 2 && (
                <div className="search-hits" aria-live="polite">
                  <p className="search-heading">
                    Content matches
                    {searching ? " · searching…" : ""}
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
                </div>
              )}
            </>
          ) : (
            <>
              {!trash.length && <p className="empty-copy">Trash is empty.</p>}
              {trash.map((item) => (
                <div className="trash-item" key={item.id}>
                  <strong>{item.path}</strong>
                  <small>{item.deletedAt}</small>
                  <button
                    disabled={busy}
                    aria-label={"Restore " + item.path}
                    onClick={() =>
                      action(async () => {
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
            : "Markdown files · local disk"}
          <br />
          No private X data connected
        </div>
      </aside>
      <div className="editor-pane">
        {error && (
          <div role="alert" className="notice error">
            {error}{" "}
            {note && (
              <button
                disabled={busy}
                onClick={() => guardThen(() => loadNote(note.path))}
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
              <button type="button" onClick={() => setForm(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}
        {note && view === "files" ? (
          <>
            <div className="editor-heading">
              <div className="editor-title">
                <h2>{note.path}</h2>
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
                  setConfirm({ kind: "trash", path: note.path, dirty })
                }
              >
                Move to trash
              </button>
              <button
                className="primary"
                disabled={busy || !dirty}
                onClick={() =>
                  action(async () => {
                    const saved = await api.save(note, draft);
                    clearDraft();
                    setNote(saved);
                    setMessage(isDemo ? "Saved in browser" : "Saved to disk");
                  })
                }
              >
                Save note
              </button>
            </div>
            {historyOpen ? (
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
                    onRestored={handleRestored}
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
            ) : preview ? (
              <NotePreview
                content={draft}
                currentPath={note.path}
                onOpenNote={requestOpen}
                resolveNotePath={(target, context) =>
                  resolveWikiPath(target, entries, context.currentPath)
                }
              />
            ) : (
              <textarea
                className="markdown-editor"
                aria-label="Markdown editor"
                spellCheck={false}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setMessage("");
                }}
              />
            )}
            <div className="editor-footer">
              <span>UTF-8 · Markdown · HTML stays text</span>
              <span>rev {note.revision.slice(0, 8)}</span>
            </div>
          </>
        ) : (
          !form && (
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
                    : "Open a note or start a new one. Files stay on disk, ready for the tools you already use."}
              </p>
              {view === "files" && (
                <button className="primary" onClick={() => begin("note")}>
                  Create first note
                </button>
              )}
              <small>
                Attachments are not part of this workspace yet. Open a note to
                review its file history. Safe links open existing notes only.
              </small>
            </div>
          )
        )}
      </div>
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
            ? `${confirm.path} moves to recoverable trash.${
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
