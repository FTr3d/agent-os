import { useEffect, useState } from "react";
import type { Entry, Note, TrashItem } from "../../shared/types";
import { api, isDemo } from "../api";
import { NotePreview } from "./NotePreview";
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
    [draft, setDraft] = useState(""),
    [view, setView] = useState<"files" | "trash">("files"),
    [preview, setPreview] = useState(false),
    [query, setQuery] = useState(""),
    [form, setForm] = useState<"note" | "folder" | "rename" | null>(null),
    [path, setPath] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [searchHits, setSearchHits] = useState<
      { path: string; line: number; snippet: string }[]
    >([]),
    [loading, setLoading] = useState(true);
  const dirty = !!note && draft !== note.content;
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
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  // Content search is debounced; a path filter alone cannot find a decision.
  useEffect(() => {
    if (query.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      api
        .search(query)
        .then((hits) => live && setSearchHits(hits))
        .catch(() => live && setSearchHits([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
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
  function discard() {
    return !dirty || window.confirm("Discard unsaved note changes?");
  }
  async function open(path: string) {
    if (!discard()) return;
    await action(async () => {
      const n = await api.note(path);
      setNote(n);
      setDraft(n.content);
      setPreview(false);
      setForm(null);
    });
  }
  async function openDaily() {
    if (!discard()) return;
    await action(async () => {
      const n = await api.daily();
      setNote(n);
      setDraft(n.content);
      setPreview(false);
      setForm(null);
      setMessage(isDemo ? "Today's sample note" : "Today's note on disk");
      await refresh();
    });
  }
  function begin(kind: "note" | "folder" | "rename") {
    if (kind !== "rename" && !discard()) return;
    setForm(kind);
    setPath(kind === "rename" ? note!.path : "");
    setError("");
  }
  // Deep-link from Projects: open the requested note, then clear the request.
  useEffect(() => {
    if (!requestedPath) return;
    void open(requestedPath).then(() => onOpened?.());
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
      } else {
        const n =
          form === "rename"
            ? await api.rename(note!, path)
            : await api.create(path);
        setNote(n);
        setDraft(n.content);
        setPreview(false);
        setMessage(
          form === "rename"
            ? isDemo
              ? "Renamed in browser"
              : "Renamed on disk"
            : isDemo
              ? "Created in browser"
              : "Created on disk",
        );
      }
      setForm(null);
      await refresh();
    });
  }
  return (
    <section className="x-layout">
      <aside className="file-pane">
        <div className="pane-heading">
          <strong>Notes</strong>
          <span className="micro">
            {isDemo ? "BROWSER DEMO" : "FILESYSTEM"}
          </span>
        </div>
        <div className="segmented">
          <button
            className={view === "files" ? "selected" : ""}
            onClick={() => {
              setView("files");
            }}
          >
            Files
          </button>
          <button
            className={view === "trash" ? "selected" : ""}
            onClick={() => {
              if (discard()) {
                setView("trash");
                setNote(null);
                setForm(null);
              }
            }}
          >
            Trash ({trash.length})
          </button>
        </div>
        {view === "files" && (
          <>
            <label className="sr-only" htmlFor="note-filter">
              Filter paths
            </label>
            <input
              id="note-filter"
              className="search"
              placeholder="Filter paths…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="file-actions">
              <button
                className="primary"
                onClick={() => void openDaily()}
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
              {entries
                .filter((e) =>
                  e.path.toLowerCase().includes(query.toLowerCase()),
                )
                .map((e) =>
                  e.kind === "folder" ? (
                    <div className="folder-row" key={e.path}>
                      ▱ {e.path}
                    </div>
                  ) : (
                    <button
                      className={
                        "file-row " + (note?.path === e.path ? "selected" : "")
                      }
                      key={e.path}
                      onClick={() => open(e.path)}
                      disabled={busy}
                      title={e.path}
                    >
                      <span aria-hidden="true">≡</span>
                      {e.path}
                    </button>
                  ),
                )}
              {query.trim().length >= 2 && (
                <div className="search-hits">
                  <p className="micro">
                    {searchHits.length
                      ? `${searchHits.length} content match(es)`
                      : "No content matches"}
                  </p>
                  {searchHits.map((hit) => (
                    <button
                      key={hit.path + hit.line}
                      className="search-hit"
                      onClick={() => open(hit.path)}
                      title={hit.snippet}
                    >
                      <strong>
                        {hit.path}:{hit.line}
                      </strong>
                      <small>{hit.snippet}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {!trash.length && <p className="empty-copy">Trash is empty.</p>}
              {trash.map((t) => (
                <div className="trash-item" key={t.id}>
                  <strong>{t.path}</strong>
                  <small>{t.deletedAt}</small>
                  <button
                    disabled={busy}
                    aria-label={"Restore " + t.path}
                    onClick={() =>
                      action(async () => {
                        await api.restore(t.id);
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
              <button disabled={busy} onClick={() => open(note.path)}>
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
              <div>
                <span className="eyebrow">X / MARKDOWN</span>
                <h2>{note.path}</h2>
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
              <div className="segmented">
                <button
                  className={!preview ? "selected" : ""}
                  onClick={() => setPreview(false)}
                >
                  Edit
                </button>
                <button
                  className={preview ? "selected" : ""}
                  onClick={() => setPreview(true)}
                >
                  Preview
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
                onClick={() => {
                  if (
                    discard() &&
                    window.confirm("Move this note to recoverable trash?")
                  )
                    void action(async () => {
                      await api.trash(note);
                      setNote(null);
                      setDraft("");
                      setMessage("Moved to trash");
                      await refresh();
                    });
                }}
              >
                Move to trash
              </button>
              <button
                className="primary"
                disabled={busy || !dirty}
                onClick={() =>
                  action(async () => {
                    const saved = await api.save(note, draft);
                    setNote(saved);
                    setMessage(isDemo ? "Saved in browser" : "Saved to disk");
                  })
                }
              >
                Save note
              </button>
            </div>
            {preview ? (
              <NotePreview content={draft} />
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
              <span className="empty-glyph">▧</span>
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
                Initial scope: notes and folders. Attachments, history and
                link-aware moves are coming later.
              </small>
            </div>
          )
        )}
      </div>
    </section>
  );
}
