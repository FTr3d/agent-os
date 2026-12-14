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
  /* Calendar reads (calendar-surface plan, Task 11): each row names the
   * Calendar view/filter that performs the identical read through the
   * identical API (`GET /api/events`), which is also what the calendar
   * renderers consume verbatim. All three are read-only this build. */
  "calendar.list_events": {
    ui: "The Calendar view's range load — month, week, day and agenda all render GET /api/events for the visible range; the view's calendar and type filters sit on the same rows",
    mutation: "none — read",
  },
  "calendar.get_event": {
    ui: "Opening the event from a calendar cell or the agenda — the event editor reads GET /api/events/:id and shows the same record",
    mutation: "none — read",
  },
  "calendar.free_busy": {
    ui: "The Calendar view for the same range — its day grid and agenda render the same GET /api/events read; the busy intervals are those expanded, non-cancelled rows",
    mutation: "none — read",
  },
};
