import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FrontmatterProp } from "./properties";
import {
  deleteProp,
  parseProps,
  renameProp,
  serializeProps,
} from "./properties";
import PropControl from "./PropControl";
import { PROPS_CSS } from "./propsCss";
import { MAX_PINNED_KEYS } from "../../../shared/pins";

/**
 * Notion-style properties panel over the note's raw frontmatter: one typed
 * chip row per top-level property (checkbox toggle, date input, one-per-line
 * list editor, number/text inputs, and a picker over the note-type vocabulary
 * for `type:`), plus "+ Add property" with a key search over keys already
 * used in the vault. Every write goes through the same value/onChange contract
 * as the editor, so drafts and the dirty guard stay coherent and only the lines
 * a property owns ever change.
 *
 * Each editable row also renames its key (the key becomes an input; Enter
 * commits, Escape cancels) and deletes itself (only its own lines go); both
 * edits are byte-exact outside the touched lines and refused by name otherwise.
 * The panel renders only while the note has at least one property — or while
 * the ⋯ menu's "Add property" item keeps the first-property form open
 * (startWithAddForm).
 *
 * Pinning is UI state (spec §5.5, Q2): the owner supplies the pinned keys and
 * the toggle, and keys it owns are drawn by the stack above the body instead.
 * Up to MAX_PINNED_KEYS rows can be pinned; the pin control is disabled past
 * that rather than silently replacing a pin.
 */
export default function PropertiesInspector({
  value,
  onChange,
  noteKey,
  vaultKeys,
  disabled = false,
  startWithAddForm = false,
  onAddFormClosed,
  pinned,
  onTogglePin,
}: {
  /** Full note content (draft included); properties are read from its frontmatter. */
  value: string;
  /** Same value/onChange contract as the note editor. */
  onChange: (next: string) => void;
  /** Stable note identity; transient edit state resets when it changes. */
  noteKey?: string;
  /** Property keys already used elsewhere in the vault (client-side scan). */
  vaultKeys?: readonly string[];
  disabled?: boolean;
  /**
   * True when the ⋯ menu's "Add property" item opened the panel for a note
   * with no properties yet: the add form starts open — the same flow the
   * panel's own "+ Add property" button drives once a property exists.
   */
  startWithAddForm?: boolean;
  /**
   * Fires whenever the add form closes (Add succeeded or Cancel), so the
   * owner can stop rendering the panel when the note still has no
   * properties.
   */
  onAddFormClosed?: () => void;
  /** Keys pinned on this note (sidecar state, owned by the caller). */
  pinned?: readonly string[];
  /** Pins or unpins one key; absent means this surface does not pin. */
  onTogglePin?: (key: string) => void;
}) {
  const { props, refusal } = parseProps(value);
  const [open, setOpen] = useState(true);
  const [addOpen, setAddOpenState] = useState(startWithAddForm);
  const [addKey, setAddKey] = useState("");
  const [addValue, setAddValue] = useState("");
  const [addError, setAddError] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  /**
   * Every form close — Add succeeded or Cancel — also ends the ⋯ menu's
   * first-property flow: the owner stops rendering the panel when the note
   * still has no properties.
   */
  function setAddOpen(next: boolean): void {
    setAddOpenState(next);
    if (!next) onAddFormClosed?.();
  }
  // A note switch must never carry a pending "add property" form into the new
  // note, where submission would write it through the new value/onChange.
  // Layout timing closes the window before paint. The mount run is skipped:
  // a fresh instance is already at these defaults, and the ⋯ menu's
  // first-property flow deliberately starts with the form open.
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setOpen(true);
    setAddOpen(false);
    setAddKey("");
    setAddValue("");
    setAddError("");
    setRenaming(null);
  }, [noteKey]);

  const present = useMemo(() => new Set(props.map((p) => p.key)), [props]);
  // Pinned keys are drawn by the stack above the body; this panel keeps the
  // rest (spec §5.5). Without a pin surface (tests, demo doubles) every
  // property stays here.
  const shown = pinned
    ? props.filter((prop) => !pinned.includes(prop.key))
    : props;
  const suggestions = useMemo(() => {
    const query = addKey.trim().toLowerCase();
    // Suggestion pool: keys already used in the vault (caller-supplied) plus
    // this note's own keys. Keys already on this note are never re-offered —
    // adding one would create a duplicate key, which writes refuse.
    const pool = new Set([...(vaultKeys ?? []), ...props.map((p) => p.key)]);
    return [...pool]
      .filter((key) => !present.has(key))
      .filter((key) => (query === "" ? true : key.toLowerCase().includes(query)))
      .sort()
      .slice(0, 8);
  }, [vaultKeys, props, present, addKey]);

  function edit(key: string, next: string): void {
    setAddError("");
    try {
      onChange(serializeProps(value, new Map([[key, next]])));
    } catch (error) {
      // Named refusal reasons from the writer; the draft is left untouched.
      setAddError((error as Error).message);
    }
  }

  function remove(key: string): void {
    setAddError("");
    try {
      onChange(deleteProp(value, key));
    } catch (error) {
      setAddError((error as Error).message);
    }
  }

  function startRename(key: string): void {
    setAddError("");
    setRenaming(key);
    setRenameDraft(key);
  }

  function commitRename(from: string): void {
    const to = renameDraft.trim();
    if (to === from) {
      setRenaming(null);
      return;
    }
    setAddError("");
    try {
      onChange(renameProp(value, from, to));
      setRenaming(null);
    } catch (error) {
      setAddError((error as Error).message);
    }
  }

  function addProperty(): void {
    const key = addKey.trim();
    if (!key) return;
    if (present.has(key)) {
      setAddError(`"${key}" is already a property on this note`);
      return;
    }
    try {
      onChange(serializeProps(value, new Map([[key, addValue]])));
    } catch (error) {
      // Validate-then-emit: the writer refuses anything that would not
      // re-parse cleanly, and the named reason is shown here.
      setAddError((error as Error).message);
      return;
    }
    setAddOpen(false);
    setAddKey("");
    setAddValue("");
    setAddError("");
  }

  function actions(prop: FrontmatterProp) {
    const pinnedNow = pinned?.includes(prop.key) ?? false;
    const full = (pinned?.length ?? 0) >= MAX_PINNED_KEYS;
    return (
      <div className="props-row-actions">
        {onTogglePin && (
          <button
            type="button"
            aria-label={`${pinnedNow ? "Unpin" : "Pin"} ${prop.key}`}
            aria-pressed={pinnedNow}
            disabled={disabled || (!pinnedNow && full)}
            title={
              !pinnedNow && full
                ? `Up to ${MAX_PINNED_KEYS} properties can be pinned`
                : ""
            }
            onClick={() => onTogglePin(prop.key)}
          >
            {pinnedNow ? "Unpin" : "Pin"}
          </button>
        )}
        {prop.readonly ? null : (
          <>
            <button
              type="button"
              aria-label={`Rename ${prop.key}`}
              onClick={() => startRename(prop.key)}
            >
              Rename
            </button>
            <button
              type="button"
              aria-label={`Delete ${prop.key}`}
              onClick={() => remove(prop.key)}
            >
              Delete
            </button>
          </>
        )}
      </div>
    );
  }

  // The block exists only when the note has at least one property — or while
  // the ⋯ menu's first-property flow keeps the add form open. A note without
  // properties shows nothing here: not an empty collapsible, not an empty
  // state (its add-property entry point is the ⋯ menu instead).
  if (props.length === 0 && !addOpen) return null;

  return (
    <section className="props-panel" aria-label="Note properties">
      <style>{PROPS_CSS}</style>
      <button
        type="button"
        className="props-toggle"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        <span>Properties</span>
      </button>
      {open && (
        <div className="props-rows">
          {refusal && (
            <p className="props-refusal" role="alert">
              Properties are read-only: {refusal}.
            </p>
          )}
          {shown.map((prop, index) =>
            prop.readonly ? (
              <div
                className="props-row props-row--readonly"
                key={prop.key + "\u0000" + index}
              >
                <span className="props-key">{prop.key}</span>
                <span className="props-readonly-value">{prop.value}</span>
                <small className="props-hint">read-only: {prop.readonly}</small>
                {actions(prop)}
              </div>
            ) : (
              <div className="props-row" key={prop.key + "\u0000" + index}>
                <label className="props-field">
                  {renaming === prop.key ? (
                    <input
                      className="props-value"
                      aria-label={`New key for ${prop.key}`}
                      value={renameDraft}
                      autoFocus
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onBlur={() => setRenaming(null)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          commitRename(prop.key);
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          setRenaming(null);
                        }
                      }}
                    />
                  ) : (
                    <span className="props-key">{prop.key}</span>
                  )}
                  <PropControl
                    prop={prop}
                    disabled={disabled}
                    onChange={(next) => edit(prop.key, next)}
                  />
                </label>
                {prop.kind === "list" && (
                  <small className="props-hint">one per line</small>
                )}
                {actions(prop)}
              </div>
            ),
          )}
          {addError && (
            <p className="props-refusal" role="alert">
              {addError}
            </p>
          )}
          <div className="props-add">
            <button
              type="button"
              className="props-add-trigger"
              disabled={!!refusal}
              title={refusal ? `Read-only: ${refusal}` : ""}
              onClick={() => setAddOpen(!addOpen)}
            >
              + Add property
            </button>
            {addOpen && (
              <form
                className="props-add-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  addProperty();
                }}
              >
                <label>
                  Property key
                  <input
                    type="text"
                    value={addKey}
                    disabled={disabled}
                    onChange={(event) => setAddKey(event.target.value)}
                  />
                </label>
                {suggestions.length > 0 && (
                  <div
                    className="props-suggestions"
                    aria-label="Keys used in this vault"
                  >
                    {suggestions.map((key) => (
                      <button
                        type="button"
                        key={key}
                        onClick={() => setAddKey(key)}
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                )}
                <label>
                  Property value
                  <input
                    type="text"
                    value={addValue}
                    disabled={disabled}
                    onChange={(event) => setAddValue(event.target.value)}
                  />
                </label>
                <button type="submit">Add</button>
                <button type="button" onClick={() => setAddOpen(false)}>
                  Cancel
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
