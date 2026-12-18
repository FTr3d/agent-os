/**
 * Pure frontmatter property reader/writer for the properties inspector.
 *
 * A property is one top-level key/value pair of the leading YAML frontmatter
 * block. Ownership is structural, derived from the `yaml` package's parsed
 * nodes (2.9.1, direct dep): a property owns exactly its key+value node range.
 * The span ends at the value's value-end, so an inline comment after the value
 * sits outside the span and survives edits, while block collections own their
 * full node range (every item, blank lines inside a list included — a list
 * edit can never leave hidden item lines behind). Everything outside a span —
 * comments, blank lines between properties, nested data of unedited
 * properties, the fences, the document's newline convention (LF vs CRLF) and
 * any BOM — is preserved byte-exact: the same bar `pageIdentity.ts` (Task 6)
 * established.
 *
 * Structures the parse cannot cleanly own are refused safe-side with a named
 * reason instead of partially rewritten: nested maps ("nested structure"),
 * multi-line scalars ("multi-line value"), anchors ("anchored value"),
 * aliases ("alias reference"), non-scalar list items ("complex list items"),
 * duplicate keys ("duplicate key"), explicit `? key` keys ("explicit key"),
 * malformed YAML ("invalid YAML frontmatter"). A refused property is
 * read-only; a refused block rejects all writes. These refusal reasons are
 * property-editor reasons only and stay separate from the link-resolution
 * reasons in `wikilinkComplete`/`NotePreview`.
 */
import { isAlias, isMap, isScalar, isSeq, parseDocument } from "yaml";
import type { Scalar } from "yaml";
import {
  NOTE_TYPE_KEY,
  invalidNoteTypeMessage,
  isNoteType,
} from "../../../shared/notes/note-types";

export type FrontmatterProp = {
  key: string;
  /**
   * Decoded value: scalar text as stored (quotes decoded, number/boolean
   * spelling preserved), or — for lists — the items joined with `"\n"`.
   */
  value: string;
  kind: "text" | "list" | "number" | "checkbox" | "date";
  /** Named reason this property is read-only; absent means editable. */
  readonly?: string;
};

export type ParsedProps = {
  props: FrontmatterProp[];
  /**
   * Span of the whole frontmatter block — `{ start, end }` with `start` at the
   * opening `---` (after any BOM) and `end` just past the closing `---` line's
   * newline — or `null` when the document has no well-formed block.
   */
  range: { start: number; end: number } | null;
  /** Named reason the whole block rejects edits; absent means writable. */
  refusal?: string;
};

const OPEN = "---";
const NUMBER_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Plain one-line key; anything else is written as a quoted key. */
const PLAIN_KEY_RE = /^[A-Za-z0-9_][A-Za-z0-9_. -]*$/;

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

/** Words YAML 1.1 consumers (e.g. Obsidian) still type as booleans/null. */
const LEGACY_WORD_RE = /^(true|false|null|yes|no|on|off|~)$/i;

/**
 * Does `yaml` itself read this bare (unquoted) spelling as exactly this
 * string? Decided by the real parser, never a regex: every YAML number
 * spelling (decimal, hex `0x`, octal `0o`/leading-0, floats, `.inf`/`.nan`
 * variants), booleans and null words fail this check and get quoted.
 */
function bareReadsAsString(value: string): boolean {
  try {
    const doc = parseDocument(value);
    if (doc.errors.length > 0) return false;
    const contents = doc.contents;
    return (
      isScalar(contents) &&
      typeof contents.value === "string" &&
      contents.value === value
    );
  } catch {
    return false;
  }
}

/** Does `yaml` read this bare spelling as a number (any YAML spelling)? */
function bareReadsAsNumber(value: string): boolean {
  try {
    const doc = parseDocument(value);
    if (doc.errors.length > 0) return false;
    const contents = doc.contents;
    return isScalar(contents) && typeof contents.value === "number";
  } catch {
    return false;
  }
}

/**
 * Quote a string value unless YAML's own parsing rules read the bare spelling
 * as exactly this string — plus the legacy YAML 1.1 boolean/null words other
 * frontmatter consumers still type as booleans. JSON.stringify produces a
 * YAML-compatible double-quoted scalar that YAML decodes back symmetrically.
 */
function formatString(value: string): string {
  if (LEGACY_WORD_RE.test(value)) return JSON.stringify(value);
  return bareReadsAsString(value) ? value : JSON.stringify(value);
}

function documentNewline(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function formatKey(key: string): string {
  if (/[\r\n]/.test(key) || key.trim() === "") {
    throw new Error("invalid property key: keys must fit on one line");
  }
  if (PLAIN_KEY_RE.test(key)) return key;
  return JSON.stringify(key);
}

/** Kind from a bare scalar spelling (new keys and plain strings only). */
function kindOfSpelling(value: string): FrontmatterProp["kind"] {
  if (/^(true|false)$/i.test(value)) return "checkbox";
  if (NUMBER_RE.test(value)) return "number";
  if (DATE_RE.test(value)) return "date";
  return "text";
}

/** Kind adopted by a brand-new key, inferred from its value's shape. */
function inferEditKind(key: string, value: string): FrontmatterProp["kind"] {
  if (key === "refs") return "text";
  if (value.includes("\n")) return "list";
  return kindOfSpelling(value);
}

type Range = [number, number, number];

/** Any yaml node with a source range and optional anchor. */
type RangedNode = { range?: Range | undefined; anchor?: string | undefined };

function nodeRange(node: unknown): Range | null {
  return (node as RangedNode | null | undefined)?.range ?? null;
}

/** Raw source of a node, with trailing line breaks trimmed off. */
function rawSource(src: string, range: Range): string {
  let end = range[1];
  while (end > range[0] && (src[end - 1] === "\n" || src[end - 1] === "\r")) {
    end -= 1;
  }
  return src.slice(range[0], end);
}

function isMultiLine(raw: string): boolean {
  return raw.includes("\n") || raw.includes("\r");
}

/** Stored text of a scalar: decoded strings, exact spelling otherwise. */
function scalarText(node: Scalar & RangedNode, raw: string): string {
  return typeof node.value === "string" ? node.value : raw;
}

type ValueRead = {
  value: string;
  kind: FrontmatterProp["kind"];
  readonly?: string;
};

/** Read one property's decoded value and kind from its parsed value node. */
function readValue(key: string, valueNode: unknown, src: string): ValueRead {
  const range = nodeRange(valueNode);
  const raw = range ? rawSource(src, range) : "";
  const anchored = (valueNode as RangedNode | null)?.anchor;
  if (isAlias(valueNode)) {
    return { value: raw, kind: "text", readonly: "alias reference" };
  }
  if (anchored) {
    return { value: raw, kind: "text", readonly: "anchored value" };
  }

  if (isScalar(valueNode)) {
    const node = valueNode as Scalar & RangedNode;
    if (isMultiLine(raw)) {
      return { value: raw, kind: "text", readonly: "multi-line value" };
    }
    const text = scalarText(node, raw);
    if (key === "refs") return { value: text, kind: "text" };
    const value = node.value;
    if (typeof value === "boolean") return { value: text, kind: "checkbox" };
    if (typeof value === "number") return { value: text, kind: "number" };
    if (typeof value === "string") {
      // Kind comes from the parsed YAML type, never the decoded spelling:
      // a quoted `"true"` is a string and stays text, and only a plain
      // `YYYY-MM-DD` scalar is a date.
      if (node.type === "PLAIN" && DATE_RE.test(text)) {
        return { value: text, kind: "date" };
      }
      return { value: text, kind: "text" };
    }
    // Null (`~`, `null`, or an empty value): plain text over its spelling.
    return { value: text, kind: "text" };
  }

  if (isSeq(valueNode)) {
    const seq = valueNode as RangedNode & { items: unknown[] };
    if (key === "refs") {
      return isMultiLine(raw)
        ? { value: raw, kind: "text", readonly: "multi-line value" }
        : { value: raw, kind: "text" };
    }
    const items: string[] = [];
    for (const item of seq.items) {
      const itemRange = nodeRange(item);
      const itemRaw = itemRange ? rawSource(src, itemRange) : "";
      if (isAlias(item)) {
        return { value: raw, kind: "text", readonly: "alias reference" };
      }
      if ((item as RangedNode | null)?.anchor) {
        return { value: raw, kind: "text", readonly: "anchored value" };
      }
      if (!isScalar(item)) {
        return { value: raw, kind: "text", readonly: "complex list items" };
      }
      if (isMultiLine(itemRaw)) {
        return { value: raw, kind: "text", readonly: "multi-line value" };
      }
      items.push(scalarText(item as Scalar & RangedNode, itemRaw));
    }
    return { value: items.join("\n"), kind: "list" };
  }

  if (isMap(valueNode)) {
    return { value: raw, kind: "text", readonly: "nested structure" };
  }

  return { value: raw, kind: "text", readonly: "unsupported value" };
}

/** A property's owned span: from the key to the value's value-end. */
type PropSpan = FrontmatterProp & {
  /** Absolute start index of the key. */
  from: number;
  /** Absolute end index of the key token (just past it). */
  keyTo: number;
  /** Absolute end index of the owned text (before its line break). */
  to: number;
};

type BlockScan = {
  range: { start: number; end: number } | null;
  spans: PropSpan[];
  refusal?: string;
};

/**
 * Parse the leading block's interior with `yaml` and bind each top-level pair
 * to its key+value node range. Spans are exact by construction: an indented
 * comment after a property's value is outside its node range and survives;
 * every item of a list (including after blank lines) is inside and cannot be
 * orphaned by an edit.
 */
function scanBlock(content: string): BlockScan {
  const start = bomLength(content);
  const end = frontmatterEnd(content);
  if (end === null) return { range: null, spans: [] };
  const range = { start, end };
  const interiorStart = skipNewline(content, lineEnd(content, start));
  const closing = closingLineStart(content, end);
  const src = content.slice(interiorStart, closing);
  const doc = parseDocument(src, { uniqueKeys: false });
  if (doc.errors.length > 0) {
    return { range, spans: [], refusal: "invalid YAML frontmatter" };
  }
  const contents = doc.contents;
  if (contents === null) return { range, spans: [] };
  if (!isMap(contents)) {
    return {
      range,
      spans: [],
      refusal: "frontmatter is not a property mapping",
    };
  }

  const spans: PropSpan[] = [];
  for (const pair of contents.items) {
    const keyNode = pair.key as (Scalar & RangedNode) | null;
    if (!keyNode || !isScalar(keyNode) || keyNode.value === null) continue;
    const keyRange = nodeRange(keyNode);
    if (!keyRange) continue;
    const key =
      typeof keyNode.value === "string" ? keyNode.value : String(keyNode.value);
    const from = interiorStart + keyRange[0];

    // Span end: the value's value-end (inline comments stay outside), or —
    // for a pair with no value node — just past the key's `:`. Padding
    // between the `:` and the value (e.g. `x: # keep`, a zero-width empty
    // scalar parked at the comment) is not owned either, so an edit keeps
    // the comment and its spacing intact.
    const valueNode = pair.value;
    const valueRange = nodeRange(valueNode);
    const sep = content.indexOf(":", interiorStart + keyRange[1]);
    const floor = sep === -1 ? from : sep + 1;
    let to: number;
    if (valueRange) {
      to = interiorStart + valueRange[1];
      while (
        to > floor &&
        (content[to - 1] === "\n" ||
          content[to - 1] === "\r" ||
          content[to - 1] === " " ||
          content[to - 1] === "\t")
      ) {
        to -= 1;
      }
    } else {
      to = floor;
    }
    if (to < from) to = from;

    const read = valueNode
      ? readValue(key, valueNode, src)
      : { value: "", kind: "text" as const };

    // A key that does not start its own line (`? foo` explicit keys) has
    // leading tokens outside its node range; rewriting it would strand them.
    const atLineStart =
      from === interiorStart ||
      content[from - 1] === "\n" ||
      content[from - 1] === "\r";
    const readonly = atLineStart ? read.readonly : "explicit key";

    spans.push({
      key,
      value: read.value,
      kind: read.kind,
      ...(readonly ? { readonly } : {}),
      from,
      keyTo: interiorStart + keyRange[1],
      to,
    });
  }

  // Duplicate keys make any rewrite ambiguous: every occurrence read-only.
  const counts = new Map<string, number>();
  for (const span of spans) {
    counts.set(span.key, (counts.get(span.key) ?? 0) + 1);
  }
  for (const span of spans) {
    if ((counts.get(span.key) ?? 0) > 1) span.readonly = "duplicate key";
  }

  return { range, spans };
}

/** Parse the leading frontmatter into typed properties. */
export function parseProps(content: string): ParsedProps {
  const scan = scanBlock(content);
  return {
    props: scan.spans.map(({ key, value, kind, readonly }) => ({
      key,
      value,
      kind,
      ...(readonly ? { readonly } : {}),
    })),
    range: scan.range,
    ...(scan.refusal ? { refusal: scan.refusal } : {}),
  };
}

/** Serialize one edited value into the physical lines that replace its span. */
function writeLines(
  key: string,
  value: string,
  kind: FrontmatterProp["kind"],
): string[] {
  const keyText = formatKey(key);
  // Lists stay YAML lists: one string item per line as a block sequence.
  if (kind === "list" || value.includes("\n")) {
    const items = value === "" ? [] : value.split("\n");
    if (items.length === 0) return [keyText + ": []"];
    return [keyText + ":", ...items.map((item) => "  - " + formatString(item))];
  }
  // Checkboxes and numbers write bare typed scalars, never quoted strings;
  // a spelling YAML would not read back as the property's own type falls
  // through to a quoted string, which validate-then-emit then refuses.
  if (kind === "checkbox" && /^(true|false)$/i.test(value)) {
    return [keyText + ": " + value];
  }
  if (kind === "number" && bareReadsAsNumber(value)) {
    return [keyText + ": " + value];
  }
  return [keyText + ": " + formatString(value)];
}

/** YAML type family a property kind must preserve across writes. */
function kindFamily(
  kind: FrontmatterProp["kind"],
): "string" | "number" | "boolean" | "list" {
  if (kind === "number") return "number";
  if (kind === "checkbox") return "boolean";
  if (kind === "list") return "list";
  return "string"; // text and date are strings in YAML
}

/**
 * Validate-then-emit: the produced draft must re-parse cleanly with the edited
 * key present exactly once, still writable, at the edited value AND at the
 * property's own parsed TYPE — a string property may never silently store a
 * YAML number/boolean/null, a number must stay a number. Types are asserted
 * on the parsed result, never on source spellings. A write that would not
 * round-trip is refused with a named reason instead of emitted.
 */
function validateEdit(
  out: string,
  key: string,
  value: string,
  kind: FrontmatterProp["kind"],
): void {
  const rescan = scanBlock(out);
  if (rescan.refusal) {
    throw new Error("refusing to write: " + rescan.refusal);
  }
  const found = rescan.spans.filter((span) => span.key === key);
  if (found.length !== 1 || found[0].readonly) {
    throw new Error(`refusing to write "${key}": edit does not round-trip`);
  }
  const prop = found[0];
  if (prop.value !== value || kindFamily(prop.kind) !== kindFamily(kind)) {
    throw new Error(`refusing to write "${key}": edit does not round-trip`);
  }
}

/**
 * The type vocabulary is a write-side rule (spec §5.1): every path that SETS
 * `type` — value edit, key rename, note create — refuses a value outside
 * `NOTE_TYPES` by name and writes nothing. Reading is deliberately tolerant:
 * an imported vault may say `type: essay`, and that note must stay openable
 * and repairable (the picker offers the vocabulary; the raw editor stays a
 * plain byte editor, Q8).
 */
function assertNoteTypeValue(key: string, value: string): void {
  if (key !== NOTE_TYPE_KEY) return;
  if (!isNoteType(value)) throw new Error(invalidNoteTypeMessage(value));
}

function applyEdit(content: string, key: string, value: string): string {
  const scan = scanBlock(content);
  if (scan.refusal) {
    throw new Error("refusing to write: " + scan.refusal);
  }
  const existing = scan.spans.find((span) => span.key === key);
  if (existing?.readonly) {
    throw new Error(`property "${key}" is read-only: ${existing.readonly}`);
  }
  // A no-op edit never rewrites bytes: symmetric quoting must not churn a
  // line whose decoded value is unchanged.
  if (existing && existing.value === value) return content;
  assertNoteTypeValue(key, value);
  const kind = existing ? existing.kind : inferEditKind(key, value);
  const lines = writeLines(key, value, kind);
  const nl = documentNewline(content);
  let out: string;
  if (existing) {
    out =
      content.slice(0, existing.from) +
      lines.join(nl) +
      content.slice(existing.to);
  } else {
    const insertion = lines.join(nl) + nl;
    if (scan.range === null) {
      // A document without frontmatter gets a fresh block at its head (after
      // any BOM) — the only position where frontmatter exists and re-reads.
      const blockStart = bomLength(content);
      out =
        content.slice(0, blockStart) +
        OPEN +
        nl +
        insertion +
        OPEN +
        nl +
        content.slice(blockStart);
    } else {
      const closing = closingLineStart(content, scan.range.end);
      out = content.slice(0, closing) + insertion + content.slice(closing);
    }
  }
  validateEdit(out, key, value, kind);
  return out;
}

/**
 * Apply property edits to the raw document. Only the lines a property owns
 * (or the insertion point of a new key) change; every other byte — including
 * comments, blank lines, unknown keys and nested data — is identical.
 *
 * Edit values are decoded strings: list items joined with `"\n"`, checkboxes
 * as `"true"`/`"false"`. A property's existing kind controls how the value is
 * written back; a brand-new key adopts the kind of its value's shape. Throws
 * a named refusal reason for read-only properties, a refused block or a write
 * that would not round-trip.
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
 * Delete one property: its own line or lines go, nothing else does. A scalar
 * property owns one line — including any inline comment after its value — and a
 * block list owns its key line plus every item line. The line terminator after
 * the last owned line goes with it, so no blank gap appears.
 *
 * Refused with a named reason when the key is absent, ambiguous (duplicate
 * keys), read-only, or the block rejects edits. Validate-then-emit: the result
 * must re-parse with the key gone, every other property unchanged and the body
 * bytes identical, or nothing is emitted.
 */
export function deleteProp(content: string, key: string): string {
  const scan = scanBlock(content);
  if (scan.refusal) {
    throw new Error("refusing to write: " + scan.refusal);
  }
  const span = scan.spans.find((candidate) => candidate.key === key);
  if (!span) throw new Error(`no property "${key}" in this note's frontmatter`);
  if (span.readonly) {
    throw new Error(`property "${key}" is read-only: ${span.readonly}`);
  }
  const atLineStart =
    span.from === 0 ||
    content[span.from - 1] === "\n" ||
    content[span.from - 1] === "\r";
  if (!atLineStart) {
    throw new Error(`property "${key}" does not start its own line`);
  }
  const lineStop = skipNewline(content, lineEnd(content, span.to));
  const out = content.slice(0, span.from) + content.slice(lineStop);

  const after = scanBlock(out);
  const expected = scan.spans.filter((candidate) => candidate.key !== key);
  const unchanged =
    !after.refusal &&
    after.spans.length === expected.length &&
    after.spans.every((candidate, index) => {
      const before = expected[index];
      return (
        candidate.key === before.key &&
        candidate.value === before.value &&
        candidate.kind === before.kind &&
        candidate.readonly === before.readonly
      );
    });
  const body = (text: string, end: number | null) =>
    end === null ? "" : text.slice(end);
  if (
    !unchanged ||
    body(content, scan.range?.end ?? null) !==
      body(out, after.range?.end ?? null)
  ) {
    throw new Error(`refusing to write "${key}": delete does not round-trip`);
  }
  return out;
}

/**
 * Rename one property key: only the key token's own bytes change — the colon,
 * the spacing after it, the value, an inline comment, the line ending and every
 * other line stay byte-identical (CRLF and unknown keys included). The value is
 * kept, so renaming a property to `type` is refused unless its value is in the
 * note-type vocabulary.
 *
 * Refused when the key is absent, ambiguous, read-only, when the target key
 * already exists (a duplicate is never created) or the rename would not
 * re-parse to the same property under its new name.
 */
export function renameProp(content: string, from: string, to: string): string {
  const scan = scanBlock(content);
  if (scan.refusal) {
    throw new Error("refusing to write: " + scan.refusal);
  }
  if (from === to) return content;
  const span = scan.spans.find((candidate) => candidate.key === from);
  if (!span) {
    throw new Error(`no property "${from}" in this note's frontmatter`);
  }
  if (span.readonly) {
    throw new Error(`property "${from}" is read-only: ${span.readonly}`);
  }
  if (scan.spans.some((candidate) => candidate.key === to)) {
    throw new Error(
      `cannot rename "${from}" to "${to}": that key already exists`,
    );
  }
  const keyText = formatKey(to);
  assertNoteTypeValue(to, span.value);
  const out = content.slice(0, span.from) + keyText + content.slice(span.keyTo);

  const after = scanBlock(out);
  const targets = after.spans.filter((candidate) => candidate.key === to);
  const target = targets[0];
  // Byte identity outside the key token is the whole guarantee: strip both
  // documents' key spans and the rest must be the same string.
  const rest = (text: string, start: number, end: number) =>
    text.slice(0, start) + text.slice(end);
  if (
    after.refusal ||
    targets.length !== 1 ||
    target.readonly ||
    after.spans.some((candidate) => candidate.key === from) ||
    target.value !== span.value ||
    kindFamily(target.kind) !== kindFamily(span.kind) ||
    rest(out, target.from, target.keyTo) !==
      rest(content, span.from, span.keyTo)
  ) {
    throw new Error(`refusing to write "${to}": rename does not round-trip`);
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
