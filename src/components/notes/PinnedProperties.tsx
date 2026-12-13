import { useState } from "react";
import type { FrontmatterProp } from "./properties";
import { parseProps, serializeProps } from "./properties";
import PropControl from "./PropControl";
import { PROPS_CSS } from "./propsCss";

/**
 * The pinned-property stack above the note body (spec §5.5): up to four keys,
 * in the order they were pinned, drawn with the same typed controls as the
 * inspector and an Unpin control each. The keys themselves are UI state from
 * the sidecar (Q2) — this component never writes them into the note, and the
 * note's bytes only change when a value is edited here, through the same
 * byte-exact property writer as the inspector.
 *
 * A pinned key that is no longer in the frontmatter simply does not render:
 * the sidecar is throwaway, so a stale entry is a missing row, never an error.
 */
export default function PinnedProperties({
  value,
  pinned,
  onChange,
  onUnpin,
}: {
  /** Full note content (draft included). */
  value: string;
  /** Keys pinned on this note, in pin order (normalized by the caller). */
  pinned: readonly string[];
  /** Same value/onChange contract as the note editor. */
  onChange: (next: string) => void;
  /** Removes one key's pin; the caller owns the sidecar write. */
  onUnpin: (key: string) => void;
}) {
  const [error, setError] = useState("");
  const { props } = parseProps(value);
  const rows = pinned
    .map((key) => props.find((prop) => prop.key === key))
    .filter((prop): prop is FrontmatterProp => prop !== undefined);
  if (rows.length === 0) return null;

  function edit(prop: FrontmatterProp, next: string): void {
    setError("");
    try {
      onChange(serializeProps(value, new Map([[prop.key, next]])));
    } catch (caught) {
      setError((caught as Error).message);
    }
  }

  return (
    <section className="props-pinned" aria-label="Pinned properties">
      <style>{PROPS_CSS}</style>
      {rows.map((prop) => (
        <div className="props-row" key={prop.key}>
          <span className="props-key">{prop.key}</span>
          {prop.readonly ? (
            <span className="props-readonly-value">{prop.value}</span>
          ) : (
            <PropControl prop={prop} onChange={(next) => edit(prop, next)} />
          )}
          <div className="props-row-actions">
            <button
              type="button"
              aria-label={`Unpin ${prop.key}`}
              onClick={() => onUnpin(prop.key)}
            >
              Unpin
            </button>
          </div>
        </div>
      ))}
      {error && (
        <p className="props-refusal" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
