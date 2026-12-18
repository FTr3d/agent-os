/**
 * Note templates (spec §5.4).
 *
 * A template is a note in `Templates/` named after a note type —
 * `Templates/journal.md`. Creating a note with that type seeds its frontmatter
 * and body from the template with `{{title}}`, `{{date}}` and `{{time}}`
 * substituted. A missing template is not an error (the caller passes null);
 * a template whose frontmatter cannot take the requested type IS an error,
 * named, and the caller creates nothing.
 *
 * The merge rule is the contract's: the template's frontmatter is merged with
 * the requested type, never copied over it blindly. Every template byte outside
 * the `type:` value survives — the template may carry `tags:`, `status:` or
 * anything else, and a `type:` the template already declares is replaced, not
 * duplicated.
 */
import { isMap, isScalar, parseDocument } from "yaml";
import { frontmatterSpan } from "./links.js";
import { NOTE_TYPE_KEY } from "./note-types.js";
import type { NoteType } from "./note-types.js";

export const TEMPLATE_DIR = "Templates";

/** Workspace-relative path of the template for one type. */
export function templatePath(type: NoteType): string {
  return `${TEMPLATE_DIR}/${type}.md`;
}

export type TemplateVars = {
  /** Basename without `.md`. */
  title: string;
  type: NoteType;
  now: Date;
};

/** `{{name}}`, tolerating inner spaces (`{{ title }}`). */
const PLACEHOLDER = /\{\{\s*(title|date|time)\s*\}\}/g;

/** Local calendar date, ISO `YYYY-MM-DD` — a journal wants today, not UTC. */
function isoDate(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Local wall clock, `HH:MM`. */
function wallClock(now: Date): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes(),
  ).padStart(2, "0")}`;
}

/**
 * Substitute the three placeholders in one pass. The function replacement
 * keeps `$&`/`$1` in a title literal instead of letting them expand.
 */
export function substituteTemplate(text: string, vars: TemplateVars): string {
  return text.replace(PLACEHOLDER, (_match, name: string) => {
    if (name === "title") return vars.title;
    return name === "date" ? isoDate(vars.now) : wallClock(vars.now);
  });
}

function newlineOf(text: string): string {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

type Ranged = { range?: [number, number, number] | null };

function blockStartsWithDelimiter(content: string): boolean {
  return content.startsWith("---") || content.startsWith("\uFEFF---");
}

/**
 * Merge the requested type into a (already substituted) template body.
 *
 * - No frontmatter: one is prepended, in the template's own newline convention.
 * - A frontmatter block declaring `type:`: only that value's bytes change.
 * - A block without `type:`: `type: <requested>` becomes its first property.
 *
 * Validate-then-emit: the result must re-parse with `type` reading back as the
 * requested string. A block that cannot take the type (invalid YAML, a
 * duplicate `type`) is refused with a named error rather than seeded.
 */
export function applyTemplateType(content: string, type: NoteType): string {
  const span = frontmatterSpan(content);
  if (span === null) {
    // An opening `---` with no closing one is broken frontmatter, not a
    // horizontal rule: prepending a second block would bury it.
    if (blockStartsWithDelimiter(content))
      throw new Error("template frontmatter is not a closed `---` block");
    const nl = newlineOf(content);
    return `---${nl}${NOTE_TYPE_KEY}: ${type}${nl}---${nl}` + content;
  }
  const interior = content.slice(span.interiorStart, span.interiorEnd);
  const nl = newlineOf(interior);
  const doc = parseDocument(interior, { uniqueKeys: false });
  if (doc.errors.length > 0)
    throw new Error(
      `template frontmatter is not valid YAML: ${doc.errors[0].message}`,
    );
  const pairs = isMap(doc.contents) ? doc.contents.items : [];
  const declared = pairs.filter(
    (pair) => isScalar(pair.key) && pair.key.value === NOTE_TYPE_KEY,
  );
  if (declared.length > 1)
    throw new Error("template frontmatter declares `type` twice");

  let out: string;
  if (declared.length === 0) {
    out =
      content.slice(0, span.interiorStart) +
      `${NOTE_TYPE_KEY}: ${type}${nl}` +
      content.slice(span.interiorStart);
  } else {
    const keyRange = (declared[0].key as Ranged).range;
    const valueRange = (declared[0].value as Ranged | null)?.range;
    if (keyRange && valueRange) {
      // Only the value's own bytes move: an inline comment and the spacing
      // around the colon stay where the template put them.
      out =
        content.slice(0, span.interiorStart + valueRange[0]) +
        type +
        content.slice(span.interiorStart + valueRange[1]);
    } else if (keyRange) {
      // `type:` with no value: fill the empty value after its colon.
      const colon = content.indexOf(":", span.interiorStart + keyRange[1]);
      const at = colon === -1 ? span.interiorStart + keyRange[1] : colon + 1;
      out = content.slice(0, at) + ` ${type}` + content.slice(at);
    } else {
      throw new Error("template frontmatter's `type` key has no source range");
    }
  }

  const mergedSpan = frontmatterSpan(out);
  const merged = mergedSpan
    ? parseDocument(
        out.slice(mergedSpan.interiorStart, mergedSpan.interiorEnd),
        {
          uniqueKeys: false,
        },
      )
    : null;
  const node = merged?.get(NOTE_TYPE_KEY, true);
  if (
    !merged ||
    merged.errors.length > 0 ||
    !isScalar(node) ||
    node.value !== type
  )
    throw new Error("template type merge does not round-trip");
  return out;
}
