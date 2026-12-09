/**
 * Pure frontmatter property reader/writer for the properties inspector.
 *
 * A property is one top-level key of the leading YAML frontmatter block.
 * Values are parsed with the `yaml` package (safe parsing) to infer the kind
 * from the value shape (`refs:` deliberately stays `text`), but every write is
 * line-based and byte-exact outside the lines a property owns: untouched keys,
 * comments, blank lines, nested (indented) data, unknown custom keys, the
 * document's newline convention (LF vs CRLF) and any BOM are all preserved
 * exactly — the same bar `pageIdentity.ts` (Task 6) established.
 */
import { parse as parseYaml } from "yaml";

export type FrontmatterProp = {
  key: string;
  /**
   * Decoded value: scalar text as written (quotes removed), or — for lists —
   * the items joined with `"\n"`.
   */
  value: string;
  kind: "text" | "list" | "number" | "checkbox" | "date";
};

export type ParsedProps = {
  props: FrontmatterProp[];
  /**
   * Span of the whole frontmatter block — `{ start, end }` with `start` at the
   * opening `---` (after any BOM) and `end` just past the closing `---` line's
   * newline — or `null` when the document has no well-formed block.
   */
  range: { start: number; end: number } | null;
};

const OPEN = "---";
const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Plain one-line key; anything else must be written as a quoted key. */
const PLAIN_KEY_RE = /^[A-Za-z0-9_][A-Za-z0-9_. -]*$/;
/** A top-level key line: `key:` plus an optional inline value. */
const KEY_LINE_RE = /^([^\s#][^:#\n]*?)[ \t]*:(?:[ \t]+(.*))?$/;

/** BOM is kept first but never counted as frontmatter content. */
function bomLength(content: string): number {
  return content.startsWith("\uFEFF") ? 1 : 0;
}

/** Index of the current line's terminator (or end of content). */
function lineEnd(content: string, pos: number): number {
  const nl = content.indexOf("\n", pos);
  if (nl === -1) return content.length;
  return content[nl - 1] === "\r" ? nl - 1 : nl;
}

/** Index just past the newline at `at` (which may already be content end). */
function skipNewline(content: string, at: number): number {
  if (content[at] === "\r" && content[at + 1] === "\n") return at + 2;
  if (content[at] === "\n" || content[at] === "\r") return at + 1;
  return at;
}

/**
 * End of the leading frontmatter block: just past the closing `---` line's
 * newline. Null when the document has no well-formed frontmatter block.
 */
function frontmatterEnd(content: string): number | null {
  const start = bomLength(content);
  if (!content.startsWith(OPEN, start)) return null;
  const afterOpen = start + OPEN.length;
  const tail = content[afterOpen];
  if (tail !== undefined && tail !== "\n" && tail !== "\r") return null;
  let pos = skipNewline(content, afterOpen);
  while (pos < content.length) {
    const end = lineEnd(content, pos);
    const next = skipNewline(content, end);
    if (content.slice(pos, end) === OPEN) return next;
    if (next === pos) return null;
    pos = next;
  }
  return null;
}

/** Start index of the closing `---` line inside a known block. */
function closingLineStart(content: string, end: number): number {
  const start = bomLength(content);
  let pos = skipNewline(content, lineEnd(content, start));
  while (pos < end) {
    const stop = lineEnd(content, pos);
    if (content.slice(pos, stop) === OPEN) return pos;
    const next = skipNewline(content, stop);
    if (next === pos) return pos;
    pos = next;
  }
  return pos;
}

/**
 * Decode a supported quoted scalar symmetrically with `formatValue`:
 * YAML double-quoted (JSON-compatible escapes) and single-quoted (`''`).
 */
function decodeScalar(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value;
}

/**
 * Quote a value whenever a plain YAML scalar would be ambiguous, invalid or
 * truncated: indicators at the start (`[cover].png` would parse as a flow
 * sequence), a colon followed by whitespace (`notes: draft` splits into a
 * nested pair) or ending the value (`https://example.com/a:` looks like a
 * key), whitespace before `#` (comment), edge whitespace, or bare scalars
 * that YAML would type as something other than a string. JSON.stringify
 * produces a YAML-compatible double-quoted scalar that `decodeScalar`
 * round-trips.
 */
function formatValue(value: string): string {
  const risky =
    /^\s|\s$/.test(value) ||
    /^[-?:,[\]{}#&*!|>'"%@`]/.test(value) ||
    /:\s|:\s*$|\s#/.test(value) ||
    /^(true|false|null|yes|no|on|off|~)$/i.test(value) ||
    NUMBER_RE.test(value);
  return risky ? JSON.stringify(value) : value;
}

function documentNewline(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

/** One line's worth of `key: value` output, one entry per physical line. */
function formatKey(key: string): string {
  if (/[\r\n]/.test(key) || key.trim() === "") {
    throw new Error("Property keys must fit on one line");
  }
  if (PLAIN_KEY_RE.test(key)) return key;
  return JSON.stringify(key);
}

/** Kind inferred from a scalar value's shape (never for `refs`). */
function kindOfScalarValue(value: string): FrontmatterProp["kind"] {
  if (/^(true|false)$/i.test(value)) return "checkbox";
  if (NUMBER_RE.test(value)) return "number";
  if (DATE_RE.test(value)) return "date";
  return "text";
}

function isScalar(value: unknown): boolean {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  );
}

function scalarText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

/** Read one property's decoded value and kind from its owned lines. */
function readProperty(
  key: string,
  rawInline: string,
  snippet: string,
): { value: string; kind: FrontmatterProp["kind"] } {
  let parsed: unknown;
  let parsedOk = true;
  try {
    const doc = parseYaml(snippet) as Record<string, unknown> | null;
    parsed =
      doc && typeof doc === "object"
        ? (doc as Record<string, unknown>)[key]
        : undefined;
  } catch {
    parsedOk = false;
  }
  const decoded = decodeScalar(rawInline);
  // `refs:` always stays a plain text property regardless of value shape.
  const refs = key === "refs";

  if (parsedOk && Array.isArray(parsed) && parsed.every(isScalar)) {
    if (refs) return { value: decoded, kind: "text" };
    return { value: parsed.map(scalarText).join("\n"), kind: "list" };
  }
  if (parsedOk && typeof parsed === "boolean") {
    return {
      value: decoded !== "" ? decoded : String(parsed),
      kind: refs ? "text" : "checkbox",
    };
  }
  if (parsedOk && typeof parsed === "number") {
    return {
      value: decoded !== "" ? decoded : String(parsed),
      kind: refs ? "text" : "number",
    };
  }
  if (parsedOk && typeof parsed === "string") {
    const value = decoded !== "" ? decoded : parsed;
    return { value, kind: refs ? "text" : kindOfScalarValue(value) };
  }
  // Null, nested collections, complex list items or a parse failure: plain
  // text over the raw inline scalar; nested data stays inside the span and is
  // preserved byte-exact whenever the property is untouched.
  return { value: decoded, kind: "text" };
}

/** A property's owned lines: the key line plus contiguous indented lines. */
type PropSpan = FrontmatterProp & {
  /** Start index of the key line. */
  from: number;
  /** End index of the last owned line, before its newline. */
  to: number;
};

/**
 * Walk the block's lines and bind each top-level key to the lines it owns.
 * Comment lines, blank lines and unparseable lines belong to no property and
 * are never touched by writes. Continuation lines must be indented, so a
 * comment or blank line always ends a property's span and survives edits.
 */
function propertySpans(
  content: string,
  start: number,
  end: number,
): PropSpan[] {
  const spans: PropSpan[] = [];
  const closing = closingLineStart(content, end);
  // Skip the opening `---` line.
  let pos = skipNewline(content, lineEnd(content, start));
  while (pos < closing) {
    const stop = lineEnd(content, pos);
    const match = KEY_LINE_RE.exec(content.slice(pos, stop));
    if (!match) {
      const next = skipNewline(content, stop);
      if (next === pos) break;
      pos = next;
      continue;
    }
    const key = decodeScalar(match[1]);
    const rawInline = match[2] ?? "";
    let lastEnd = stop;
    let next = skipNewline(content, stop);
    while (next < closing && (content[next] === " " || content[next] === "\t")) {
      lastEnd = lineEnd(content, next);
      const after = skipNewline(content, lastEnd);
      if (after === next) break;
      next = after;
    }
    const { value, kind } = readProperty(
      key,
      rawInline,
      content.slice(pos, lastEnd),
    );
    spans.push({ key, value, kind, from: pos, to: lastEnd });
    pos = next;
  }
  return spans;
}

/** Parse the leading frontmatter into typed properties. */
export function parseProps(content: string): ParsedProps {
  const start = bomLength(content);
  const end = frontmatterEnd(content);
  if (end === null) return { props: [], range: null };
  return {
    props: propertySpans(content, start, end).map(({ key, value, kind }) => ({
      key,
      value,
      kind,
    })),
    range: { start, end },
  };
}

/** Serialize one edited value into the physical lines that replace its span. */
function writeLines(
  key: string,
  value: string,
  kind: FrontmatterProp["kind"],
): string[] {
  const keyText = formatKey(key);
  // Lists stay YAML lists: one item per line, written as a block sequence.
  if (kind === "list" || value.includes("\n")) {
    const items = value === "" ? [] : value.split("\n");
    if (items.length === 0) return [keyText + ": []"];
    return [keyText + ":", ...items.map((item) => "  - " + formatValue(item))];
  }
  // Checkboxes and numbers write bare typed scalars, never quoted strings.
  if (kind === "checkbox" && /^(true|false)$/i.test(value)) {
    return [keyText + ": " + value];
  }
  if (kind === "number" && NUMBER_RE.test(value)) {
    return [keyText + ": " + value];
  }
  return [keyText + ": " + formatValue(value)];
}

/** Kind adopted by a brand-new key, inferred from its value's shape. */
function inferEditKind(key: string, value: string): FrontmatterProp["kind"] {
  if (key === "refs") return "text";
  if (value.includes("\n")) return "list";
  return kindOfScalarValue(value);
}

function applyEdit(content: string, key: string, value: string): string {
  const start = bomLength(content);
  const end = frontmatterEnd(content);
  const existing =
    end === null
      ? undefined
      : propertySpans(content, start, end).find((span) => span.key === key);
  // A no-op edit never rewrites bytes: symmetric quoting must not churn a
  // line whose decoded value is unchanged.
  if (existing && existing.value === value) return content;
  const kind = existing ? existing.kind : inferEditKind(key, value);
  const lines = writeLines(key, value, kind);
  const nl = documentNewline(content);
  if (existing) {
    return (
      content.slice(0, existing.from) + lines.join(nl) + content.slice(existing.to)
    );
  }
  const insertion = lines.join(nl) + nl;
  if (end === null) {
    // A document without frontmatter gets a fresh block at its head (after
    // any BOM) — the only position where frontmatter exists and re-reads.
    const block = OPEN + nl + insertion + OPEN + nl;
    return content.slice(0, start) + block + content.slice(start);
  }
  // Insert as the last frontmatter line, before the closing `---`.
  const closing = closingLineStart(content, end);
  return content.slice(0, closing) + insertion + content.slice(closing);
}

/**
 * Apply property edits to the raw document. Only the lines a property owns
 * (or the insertion point of a new key) change; every other byte — including
 * unknown keys, comments, blank lines and nested data — is identical.
 *
 * Edit values are decoded strings: list items joined with `"\n"`, checkboxes
 * as `"true"`/`"false"`. A property's existing kind controls how the value is
 * written back; a brand-new key adopts the kind of its value's shape.
 */
export function serializeProps(
  original: string,
  edits: Map<string, string>,
): string {
  let out = original;
  for (const [key, value] of edits) {
    out = applyEdit(out, key, value);
  }
  return out;
}

/**
 * Cheap client-side scan: every top-level frontmatter key used across the
 * given note contents, deduplicated and sorted. Suggestions for new property
 * keys are built from this, so naming stays consistent across the vault.
 */
export function collectFrontmatterKeys(contents: Iterable<string>): string[] {
  const keys = new Set<string>();
  for (const content of contents) {
    for (const prop of parseProps(content).props) keys.add(prop.key);
  }
  return [...keys].sort();
}
