import type { AgentToolId } from "./types.js";

/**
 * AI parity is a hard rule for this project: every agent capability must be reachable
 * by hand, through the same revision-checked mutation.
 *
 * This is a complete `Record` over `AgentToolId`, so adding a tool to that union fails
 * `tsc` until its hand path is named here. The compile error is the enforcement.
 */
export type ParityRow = {
  /** The hand path, named as the user meets it. */
  ui: string;
  /** The write both paths make; "none — read" when the tool only reads. */
  mutation: string;
};

export const PARITY: Record<AgentToolId, ParityRow> = {
  note_search: {
    ui: "The rail search field",
    mutation: "none — read",
  },
  note_read: {
    ui: "Opening the note from the tree, a link, or a tab",
    mutation: "none — read",
  },
  date: {
    ui: "The date on the daily note (Daily/YYYY-MM-DD.md)",
    mutation: "none — environment fact, exempt",
  },
  note_write: {
    ui: "The editor save — ⌘S, or the autosave flush, on the note page",
    mutation: "PUT /api/file with the revision the read returned",
  },
  note_propose: {
    ui: "The same edit made by hand in the properties inspector or the note body",
    mutation: "PUT /api/file after approval, with the same revision check",
  },
};
