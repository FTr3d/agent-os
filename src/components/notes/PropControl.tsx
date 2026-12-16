import { NOTE_TYPES } from "../../../shared/notes/note-types";
import type { FrontmatterProp } from "./properties";

/**
 * One property's typed value control, shared by the inspector rows and the
 * pinned stack above the body so the two can never render a key differently.
 *
 * `type` gets a picker over the one vocabulary list (spec §5.1) instead of a
 * free-text field: a native `<select>` because the row geometry is the
 * product's own and five fixed options need no portal, no popper and no focus
 * trap (docs/ui-component-audit.md, row-level controls). A stored value
 * outside the vocabulary stays visible as an extra option — repairs are
 * choosing a real type, and the writer refuses to store anything else.
 */
export default function PropControl({
  prop,
  disabled,
  onChange,
}: {
  prop: FrontmatterProp;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const known = (NOTE_TYPES as readonly string[]).includes(prop.value);
  if (prop.key === "type") {
    return (
      <select
        className="props-value props-select"
        aria-label={prop.key}
        value={prop.value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        {NOTE_TYPES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
        {known ? null : (
          <option value={prop.value}>{prop.value} (not a note type)</option>
        )}
      </select>
    );
  }
  switch (prop.kind) {
    case "checkbox":
      return (
        <input
          type="checkbox"
          aria-label={prop.key}
          checked={/^true$/i.test(prop.value)}
          disabled={disabled}
          onChange={(event) =>
            onChange(event.target.checked ? "true" : "false")
          }
        />
      );
    case "date":
      return (
        <input
          className="props-value"
          type="date"
          aria-label={prop.key}
          value={prop.value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "number":
      return (
        <input
          className="props-value"
          type="number"
          aria-label={prop.key}
          value={prop.value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "list":
      return (
        <textarea
          className="props-value"
          aria-label={prop.key}
          rows={Math.max(2, prop.value.split("\n").length)}
          value={prop.value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    default:
      return (
        <input
          className="props-value"
          type="text"
          aria-label={prop.key}
          value={prop.value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}
