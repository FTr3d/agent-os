/**
 * The note contract's type vocabulary (spec §5.1, Q4).
 *
 * `type:` is exactly one of these five values. This is the ONE list: the
 * frontmatter writer (`src/components/notes/properties.ts`), the inspector's
 * picker and the server's create path all read it, so the validator and the
 * picker cannot disagree and a sixth consumer cannot invent a sixth value
 * locally.
 *
 * `source` / `topic` / `argument` are the academic guide's three-way split
 * (what the agent extracted, what it is about, what is yours); `project` and
 * `journal` are the two note kinds the app itself creates.
 */
export const NOTE_TYPE_KEY = "type";

export const NOTE_TYPES = [
  "source",
  "topic",
  "argument",
  "project",
  "journal",
] as const;

export type NoteType = (typeof NOTE_TYPES)[number];

export function isNoteType(value: unknown): value is NoteType {
  return (
    typeof value === "string" &&
    (NOTE_TYPES as readonly string[]).includes(value)
  );
}

/**
 * The one named refusal for an out-of-vocabulary type, worded identically on
 * every write path (property writer, server create) so a client can key on it
 * and a human can act on it.
 */
export function invalidNoteTypeMessage(value: unknown): string {
  return `invalid note type ${JSON.stringify(value)}: expected one of ${NOTE_TYPES.join(
    ", ",
  )}`;
}

/** Throwing form of the vocabulary check, for write paths. */
export function requireNoteType(value: unknown): NoteType {
  if (!isNoteType(value)) throw new Error(invalidNoteTypeMessage(value));
  return value;
}
