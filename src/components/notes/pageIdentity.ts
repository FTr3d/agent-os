/**
 * Pure frontmatter identity reader/writer for the page icon and cover.
 *
 * Only two flat keys are touched (`icon:`, `cover:`) inside the leading
 * frontmatter block; no YAML dependency. Every write is byte-exact outside
 * the one line or insertion point it changes, and the document's newline
 * convention (LF vs CRLF) is preserved.
 */

export type NoteIdentity = {
  icon?: string;
  cover?: string;
  /** Index where the body starts (after the closing `---` line), or 0. */
  bodyStart: number;
};

/**
 * `undefined` leaves a key alone, a string sets it, and `null` (or an empty
 * string) removes the key line from the frontmatter block.
 */
export type IdentityPatch = {
  icon?: string | null;
  cover?: string | null;
};

const OPEN = "---";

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

/** Value of one top-level flat key inside the frontmatter, quotes decoded. */
function readKey(block: string, key: string): string | undefined {
  // Top-level keys only: an indented `icon:` under e.g. `metadata:` is
  // nested data belonging to another tool and is never page identity.
  const match = block.match(
    new RegExp("^" + key + "[ \\t]*:[ \\t]*(.*)$", "m"),
  );
  if (!match) return undefined;
  const value = decodeScalar(match[1]);
  return value === "" ? undefined : value;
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

export function parseIdentity(content: string): NoteIdentity {
  const end = frontmatterEnd(content);
  if (end === null) return { bodyStart: 0 };
  const block = content.slice(bomLength(content), end);
  const icon = readKey(block, "icon");
  const cover = readKey(block, "cover");
  return {
    ...(icon !== undefined ? { icon } : {}),
    ...(cover !== undefined ? { cover } : {}),
    bodyStart: end,
  };
}

/** One-line values only: a newline would corrupt the flat frontmatter. */
function normalizeValue(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (/[\r\n]/.test(value)) {
    throw new Error("Page icon and cover values must fit on one line");
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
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
    /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(value);
  return risky ? JSON.stringify(value) : value;
}

function documentNewline(content: string): string {
  return content.includes("\r\n") ? "\r\n" : "\n";
}

function writeKeyLine(key: string, value: string): string {
  return key + ": " + formatValue(value);
}

/**
 * Write identity keys into the frontmatter, creating the block when absent.
 * Everything outside the touched line or insertion point stays byte-identical.
 */
export function updateIdentity(content: string, patch: IdentityPatch): string {
  const entries: [string, string | null | undefined][] = [
    ["icon", normalizeValue(patch.icon)],
    ["cover", normalizeValue(patch.cover)],
  ];
  let out = content;
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    out = applyKey(out, key, value);
  }
  return out;
}

function applyKey(content: string, key: string, value: string | null): string {
  const end = frontmatterEnd(content);
  if (end === null) {
    if (value === null) return content;
    // Create the block after any BOM, ahead of the untouched body.
    const start = bomLength(content);
    const nl = documentNewline(content);
    const block = OPEN + nl + writeKeyLine(key, value) + nl + OPEN + nl;
    return content.slice(0, start) + block + content.slice(start);
  }
  const start = bomLength(content);
  const block = content.slice(start, end);
  // Top-level keys only: never touch an indented nested `icon:`/`cover:`.
  const line = new RegExp("^" + key + "[ \\t]*:[ \\t]*.*$", "m").exec(block);
  if (line) {
    const lineStart = start + line.index;
    const stop = lineEnd(content, lineStart);
    if (value === null) {
      // Remove the whole line, its newline included.
      return (
        content.slice(0, lineStart) + content.slice(skipNewline(content, stop))
      );
    }
    return (
      content.slice(0, lineStart) +
      writeKeyLine(key, value) +
      content.slice(stop)
    );
  }
  if (value === null) return content;
  // Insert as the last frontmatter line, before the closing `---`.
  const closing = closingLineStart(content, end);
  const nl = documentNewline(content);
  return (
    content.slice(0, closing) +
    writeKeyLine(key, value) +
    nl +
    content.slice(closing)
  );
}
