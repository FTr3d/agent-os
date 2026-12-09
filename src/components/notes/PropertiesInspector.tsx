import { useLayoutEffect, useMemo, useState } from "react";
import type { FrontmatterProp } from "./properties";
import { parseProps, serializeProps } from "./properties";

/**
 * Notion-style properties panel over the note's raw frontmatter: one typed
 * chip row per top-level property (checkbox toggle, date input, one-per-line
 * list editor, number/text inputs), plus "+ Add property" with a key search
 * over keys already used in the vault. Every write goes through the same
 * value/onChange contract as the editor, so drafts and the dirty guard stay
 * coherent and only the lines a property owns ever change.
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
.props-empty { color: var(--muted); font-size: 12px; }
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
}) {
  const { props } = parseProps(value);
  const [open, setOpen] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [addKey, setAddKey] = useState("");
  const [addValue, setAddValue] = useState("");
  // A note switch must never carry a pending "add property" form into the new
  // note, where submission would write it through the new value/onChange.
  // Layout timing closes the window before paint.
  useLayoutEffect(() => {
    setOpen(true);
    setAddOpen(false);
    setAddKey("");
    setAddValue("");
  }, [noteKey]);

  const present = useMemo(() => new Set(props.map((p) => p.key)), [props]);
  const suggestions = useMemo(() => {
    const query = addKey.trim().toLowerCase();
    return [...new Set(vaultKeys ?? [])]
      .filter((key) => !present.has(key))
      .filter((key) => (query === "" ? true : key.toLowerCase().includes(query)))
      .sort()
      .slice(0, 8);
  }, [vaultKeys, present, addKey]);

  function edit(key: string, next: string): void {
    onChange(serializeProps(value, new Map([[key, next]])));
  }

  function addProperty(): void {
    const key = addKey.trim();
    if (!key) return;
    onChange(serializeProps(value, new Map([[key, addValue]])));
    setAddOpen(false);
    setAddKey("");
    setAddValue("");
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
          {props.length === 0 && (
            <p className="props-empty">No properties yet.</p>
          )}
          {props.map((prop, index) => (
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
          ))}
          <div className="props-add">
            <button
              type="button"
              className="props-add-trigger"
              onClick={() => setAddOpen((current) => !current)}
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
