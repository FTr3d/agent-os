import { useLayoutEffect, useState } from "react";
import { parseIdentity, updateIdentity } from "./pageIdentity";

/**
 * Notion-style page identity above the note title: a cover strip and a page
 * icon, both read from and written to the note's frontmatter through the same
 * value/onChange contract as the editor, so drafts and the dirty guard stay
 * coherent.
 */

/** Small curated set; enough to pick a page icon without a picker dependency. */
const ICON_CHOICES = [
  "📚",
  "📝",
  "💡",
  "🚀",
  "⭐",
  "🔥",
  "🎯",
  "🧠",
  "🌱",
  "🔧",
  "🎨",
  "🗺️",
  "🧩",
  "📌",
  "💬",
  "✅",
  "🧭",
  "📈",
  "🧪",
  "⚡",
  "🔍",
  "❤️",
];

const CSS = `
.page-identity { display: flex; flex-direction: column; gap: 8px; }
.page-identity-cover {
  height: 96px; border-radius: 8px; overflow: hidden;
  background: var(--surface); border: 1px solid var(--border);
  display: flex; align-items: center;
}
.page-identity-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.page-identity-cover-empty {
  color: var(--muted); font-size: 12px; padding: 0 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.page-identity-row { display: flex; align-items: center; gap: 8px; position: relative; }
.page-identity-icon {
  font-size: 32px; line-height: 1; padding: 4px 8px; border-radius: 8px;
  background: transparent; border: 1px solid transparent; cursor: pointer;
  color: var(--text);
}
.page-identity-icon:hover, .page-identity-icon[aria-expanded="true"] {
  background: var(--hover); border-color: var(--border);
}
/* Quiet title-block chrome: the add controls appear only while the pointer
   (or keyboard focus) is inside this row — never as always-on body buttons.
   The reveal is instant on purpose: an opacity transition freezes at its
   start value wherever the document's animation timeline is not advancing
   (CDP-driven pages, hidden tabs), which left the control invisible. */
.page-identity-add {
  background: transparent; border: 1px dashed var(--border); color: var(--muted);
  border-radius: 8px; padding: 4px 10px; font-size: 12px; cursor: pointer;
  min-height: 0;
  opacity: 0;
}
.page-identity-row:hover .page-identity-add,
.page-identity-row:focus-within .page-identity-add,
.page-identity-add:focus-visible,
.page-identity-add[aria-expanded='true'] {
  opacity: 1;
}
.page-identity-add:hover, .page-identity-add:focus-visible { background: var(--hover); color: var(--text); }
.page-identity-picker {
  position: absolute; top: 100%; left: 0; z-index: 20;
  background: var(--raised); border: 1px solid var(--border); border-radius: 10px;
  padding: 8px; display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px;
  max-width: 280px;
}
.page-identity-picker button {
  font-size: 18px; line-height: 1; padding: 6px; border-radius: 6px;
  background: transparent; border: 1px solid transparent; cursor: pointer;
}
.page-identity-picker button:hover { background: var(--hover); border-color: var(--border); }
.page-identity-picker .page-identity-remove {
  grid-column: 1 / -1; font-size: 12px; color: var(--muted);
  border-top: 1px solid var(--border); border-radius: 0; margin-top: 4px;
  padding-top: 8px;
}
.page-identity-remove:hover { color: var(--red); }
.page-identity-cover-actions { display: flex; gap: 8px; align-items: center; }
.page-identity-cover-form {
  display: flex; gap: 8px; align-items: center; flex-wrap: wrap;
}
.page-identity-cover-form input {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); padding: 4px 8px; font-size: 12px; min-width: 240px;
}
.page-identity-cover-form input:focus { outline: 1px solid var(--accent); }
`;

function isUrl(source: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(source);
}

export default function PageIdentity({
  value,
  onChange,
  resolveCover,
  noteKey,
  disabled = false,
}: {
  /** Full note content (draft included); identity is read from its frontmatter. */
  value: string;
  /** Same value/onChange contract as the note editor. */
  onChange: (next: string) => void;
  /** Turn a vault-relative cover path into a display URL, or null if unknown. */
  resolveCover?: (source: string) => string | null;
  /** Stable note identity; transient edit state resets when it changes. */
  noteKey?: string;
  disabled?: boolean;
}) {
  const identity = parseIdentity(value);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [coverFormOpen, setCoverFormOpen] = useState(false);
  const [coverDraft, setCoverDraft] = useState("");
  // A note switch must never carry a pending cover edit (or picker) into the
  // new note, where submission would write it through the new value/onChange.
  // Layout timing closes the window before paint.
  useLayoutEffect(() => {
    setPickerOpen(false);
    setCoverFormOpen(false);
    setCoverDraft("");
  }, [noteKey]);

  const cover = identity.cover;
  const coverSrc = cover
    ? isUrl(cover)
      ? cover
      : (resolveCover?.(cover) ?? null)
    : null;

  function setIcon(next: string | null) {
    setPickerOpen(false);
    onChange(updateIdentity(value, { icon: next }));
  }

  function setCover(next: string | null) {
    setCoverFormOpen(false);
    setCoverDraft("");
    onChange(updateIdentity(value, { cover: next }));
  }

  return (
    <div className="page-identity">
      <style>{CSS}</style>
      {cover !== undefined && (
        <div className="page-identity-cover">
          {coverSrc ? (
            <img src={coverSrc} alt="Cover" />
          ) : (
            <span className="page-identity-cover-empty">
              Cover unavailable: {cover}
            </span>
          )}
        </div>
      )}
      <div className="page-identity-row">
        {identity.icon !== undefined ? (
          <button
            type="button"
            className="page-identity-icon"
            aria-label="Page icon"
            aria-expanded={pickerOpen}
            disabled={disabled}
            onClick={() => setPickerOpen((open) => !open)}
          >
            {identity.icon}
          </button>
        ) : (
          <button
            type="button"
            className="page-identity-add"
            aria-label="Add icon"
            aria-expanded={pickerOpen}
            disabled={disabled}
            onClick={() => setPickerOpen((open) => !open)}
          >
            Add icon
          </button>
        )}
        {pickerOpen && (
          <div
            className="page-identity-picker"
            role="group"
            aria-label="Choose a page icon"
          >
            {ICON_CHOICES.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={emoji}
                onClick={() => setIcon(emoji)}
              >
                {emoji}
              </button>
            ))}
            {identity.icon !== undefined && (
              <button
                type="button"
                className="page-identity-remove"
                onClick={() => setIcon(null)}
              >
                Remove icon
              </button>
            )}
          </div>
        )}
        {cover === undefined && !coverFormOpen && (
          <button
            type="button"
            className="page-identity-add"
            disabled={disabled}
            onClick={() => setCoverFormOpen(true)}
          >
            Add cover
          </button>
        )}
        {cover !== undefined && !coverFormOpen && (
          <div className="page-identity-cover-actions">
            <button
              type="button"
              className="page-identity-add"
              disabled={disabled}
              onClick={() => {
                setCoverDraft(cover);
                setCoverFormOpen(true);
              }}
            >
              Change cover
            </button>
            <button
              type="button"
              className="page-identity-add"
              disabled={disabled}
              onClick={() => setCover(null)}
            >
              Remove cover
            </button>
          </div>
        )}
        {coverFormOpen && (
          <form
            className="page-identity-cover-form"
            onSubmit={(event) => {
              event.preventDefault();
              setCover(coverDraft.trim());
            }}
          >
            <label htmlFor="page-identity-cover-input">
              Cover path or URL
            </label>
            <input
              id="page-identity-cover-input"
              value={coverDraft}
              autoFocus
              placeholder="covers/lib.png or https://…"
              onChange={(event) => setCoverDraft(event.target.value)}
            />
            <button type="submit" className="page-identity-add">
              Save cover
            </button>
            <button
              type="button"
              className="page-identity-add"
              onClick={() => setCoverFormOpen(false)}
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
