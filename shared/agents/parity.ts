import type { AgentToolId } from "../types.js";

/**
 * AI parity is a hard rule for this project: every agent capability must be reachable
 * by hand, through the same revision-checked mutation.
 *
 * This is a complete `Record` over `AgentToolId`, so adding a tool to that union fails
 * `tsc` until its hand path is named here. The compile error is the enforcement.
 */

/**
 * How a mutating row carries the revision check. A write that cannot state this
 * is not allowed to exist: `ParityRow` below makes the field mandatory for the
 * `write` and `proposal` kinds, so the contract is named before the tool ships,
 * not discovered in review.
 */
export type RevisionContract =
  /** An edit is legal only with the revision the read returned; omission is a
   * create, and only for a path that does not exist yet. */
  | "baseRevision required"
  /** Omission is legal: the mutation binds itself to the target's revision at
   * the moment it starts, so a later edit can never be silently overwritten. */
  | "baseRevision optional, binds current";

type ParityRowBase = {
  /** The hand path, named as the user meets it. */
  ui: string;
};

/**
 * A row is either a read (fixed mutation text, no revision contract to state),
 * an environment fact (same, exempt), or a mutation — and a mutation must name
 * both the write both paths make and the contract that makes it revision-checked.
 */
export type ParityRow =
  | (ParityRowBase & {
      kind: "read";
      mutation: "none — read";
    })
  | (ParityRowBase & {
      kind: "environment";
      mutation: "none — environment fact, exempt";
    })
  | (ParityRowBase & {
      kind: "write";
      /** The write both paths make. */
      mutation: string;
      revision: RevisionContract;
    })
  | (ParityRowBase & {
      kind: "proposal";
      /** The write both paths make once the proposal is approved. */
      mutation: string;
      revision: RevisionContract;
    });

export const PARITY: Record<AgentToolId, ParityRow> = {
  note_search: {
    kind: "read",
    ui: "The rail search field",
    mutation: "none — read",
  },
  note_read: {
    kind: "read",
    ui: "Opening the note from the tree, a link, or a tab",
    mutation: "none — read",
  },
  date: {
    kind: "environment",
    ui: "The date on the daily note (Daily/YYYY-MM-DD.md)",
    mutation: "none — environment fact, exempt",
  },
  note_write: {
    kind: "write",
    ui: "The editor save — ⌘S, or the autosave flush, on the note page",
    mutation: "PUT /api/file with the revision the read returned",
    revision: "baseRevision required",
  },
  note_propose: {
    kind: "proposal",
    ui: "The same edit made by hand in the properties inspector or the note body",
    mutation: "PUT /api/file after approval, with the same revision check",
    revision: "baseRevision optional, binds current",
  },
  /* Calendar reads (calendar-surface plan, Task 11): each row names the
   * Calendar view/filter that performs the identical read through the
   * identical API (`GET /api/events`), which is also what the calendar
   * renderers consume verbatim. All three are read-only this build. */
  "calendar.list_events": {
    kind: "read",
    ui: "The Calendar view's range load — month, week, day and agenda all render GET /api/events for the visible range; the view's calendar and type filters sit on the same rows",
    mutation: "none — read",
  },
  "calendar.get_event": {
    kind: "read",
    ui: "Opening the event from a calendar cell or the agenda — the event editor reads GET /api/events/:id and shows the same record",
    mutation: "none — read",
  },
  "calendar.free_busy": {
    kind: "read",
    ui: "The Calendar view for the same range — its day grid and agenda render the same GET /api/events read; the busy intervals are those expanded, non-cancelled rows",
    mutation: "none — read",
  },
};
