import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FrontmatterProp } from "./properties";
import { parseProps, serializeProps } from "./properties";

/**
 * Notion-style properties panel over the note's raw frontmatter: one typed
 * chip row per top-level property (checkbox toggle, date input, one-per-line
 * list editor, number/text inputs), plus "+ Add property" with a key search
 * over keys already used in the vault. Every write goes through the same
 * value/onChange contract as the editor, so drafts and the dirty guard stay
 * coherent and only the lines a property owns ever change. The panel renders
 * only while the note has at least one property — or while the ⋯ menu's
 * "Add property" item keeps the first-property form open (startWithAddForm).
 */

const CSS = `
.props-panel { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 10px; }
.props-toggle {
  display: flex; align-items: center; gap: 6px;
  background: transparent; border: 1px solid transparent; border-radius: 6px;
  color: var(--muted); font-size: 12px; padding: 3px 8px; cursor: pointer;
}
.props-toggle:hover, .props-toggle[aria-expanded="true"] {
  background: var(--hover); border-color: var(--border); color: var(--text);
}
.props-rows { display: flex; flex-direction: column; gap: 4px; }
.props-row {
  display: flex; align-items: center; gap: 8px;
  border: 1px solid var(--border); border-radius: 6px;
  background: var(--surface); padding: 4px 8px;
}
.props-field { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.props-key {
  color: var(--muted); font-size: 12px; min-width: 90px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.props-value {
  flex: 1; min-width: 0; background: transparent; border: 1px solid transparent;
  border-radius: 6px; color: var(--text); font-size: 12px; padding: 3px 6px;
}
.props-value:hover { border-color: var(--border); }
.props-value:focus { outline: 1px solid var(--accent); }
textarea.props-value { resize: vertical; line-height: 1.5; }
.props-hint { color: var(--muted); font-size: 11px; }
.props-refusal { color: var(--red); font-size: 12px; }
.props-row--readonly { background: var(--hover); }
.props-readonly-value {
  flex: 1; min-width: 0; color: var(--muted); font-size: 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.props-add { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.props-add-trigger {
  background: transparent; border: 1px dashed var(--border); color: var(--muted);
  border-radius: 6px; padding: 3px 10px; font-size: 12px; cursor: pointer;
}
.props-add-trigger:hover { background: var(--hover); color: var(--text); }
.props-add-form {
  display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
  background: var(--raised); border: 1px solid var(--border); border-radius: 10px;
  padding: 8px;
}
.props-add-form label { color: var(--muted); font-size: 12px; display: flex; gap: 6px; align-items: center; }
.props-add-form input {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); font-size: 12px; padding: 3px 6px;
}
.props-add-form input:focus { outline: 1px solid var(--accent); }
.props-suggestions { display: flex; flex-wrap: wrap; gap: 4px; width: 100%; }
.props-suggestions button {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); font-size: 11px; padding: 2px 8px; cursor: pointer;
}
.props-suggestions button:hover { background: var(--hover); }
`;

export default function PropertiesInspector({
  value,
  onChange,
  noteKey,
  vaultKeys,
  disabled = false,
  startWithAddForm = false,
  onAddFormClosed,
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
}) {
  const { props, refusal } = parseProps(value);
  const [open, setOpen] = useState(true);
  const [addOpen, setAddOpenState] = useState(startWithAddForm);
  const [addKey, setAddKey] = useState("");
  const [addValue, setAddValue] = useState("");
  const [addError, setAddError] = useState("");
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
  }, [noteKey]);

  const present = useMemo(() => new Set(props.map((p) => p.key)), [props]);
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

  function control(prop: FrontmatterProp) {
    switch (prop.kind) {
      case "checkbox":
        return (
          <input
            type="checkbox"
            checked={/^true$/i.test(prop.value)}
            disabled={disabled}
            onChange={(event) =>
              edit(prop.key, event.target.checked ? "true" : "false")
            }
          />
        );
      case "date":
        return (
          <input
            className="props-value"
            type="date"
            value={prop.value}
            disabled={disabled}
            onChange={(event) => edit(prop.key, event.target.value)}
          />
        );
      case "number":
        return (
          <input
            className="props-value"
            type="number"
            value={prop.value}
            disabled={disabled}
            onChange={(event) => edit(prop.key, event.target.value)}
          />
        );
      case "list":
        return (
          <textarea
            className="props-value"
            rows={Math.max(2, prop.value.split("\n").length)}
            value={prop.value}
            disabled={disabled}
            onChange={(event) => edit(prop.key, event.target.value)}
          />
        );
      default:
        return (
          <input
            className="props-value"
            type="text"
            value={prop.value}
            disabled={disabled}
            onChange={(event) => edit(prop.key, event.target.value)}
          />
        );
    }
  }

  // The block exists only when the note has at least one property — or while
  // the ⋯ menu's first-property flow keeps the add form open. A note without
  // properties shows nothing here: not an empty collapsible, not an empty
  // state (its add-property entry point is the ⋯ menu instead).
  if (props.length === 0 && !addOpen) return null;

  return (
    <section className="props-panel" aria-label="Note properties">
      <style>{CSS}</style>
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
          {props.map((prop, index) =>
            prop.readonly ? (
              <div
                className="props-row props-row--readonly"
                key={prop.key + "\u0000" + index}
              >
                <span className="props-key">{prop.key}</span>
                <span className="props-readonly-value">{prop.value}</span>
                <small className="props-hint">read-only: {prop.readonly}</small>
              </div>
            ) : (
              <div
                className="props-row"
                key={prop.key + "\u0000" + index}
              >
                <label className="props-field">
                  <span className="props-key">{prop.key}</span>
                  {control(prop)}
                </label>
                {prop.kind === "list" && (
                  <small className="props-hint">one per line</small>
                )}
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
