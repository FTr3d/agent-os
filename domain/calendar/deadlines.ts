/**
 * Generated deadline rows (calendar-surface plan, Task 10).
 *
 * Every task with a due date owns exactly one derived event in the system
 * Deadlines calendar. `Task.dueAt` stays the only scheduling source: this
 * service is the write side (seed the system calendar, upsert the row after
 * the task's due path or an ordinary task update, reconcile a boot's stored
 * fixtures), while the row algebra itself lives in `shared/types.ts` so the
 * demo double (`src/client/demo.ts`) runs the identical upsert. Rows are read (and
 * hidden while a task is done) through the ordinary events listing — there
 * is no second listing path and no client derivation.
 */
import { randomUUID } from "node:crypto";
import type { Calendar, Event, Task } from "../../shared/types.js";
import { deadlineSystemCalendar, syncDeadlineRow } from "../../shared/types.js";
import { Store } from "../core/store.js";
import { withLock } from "../workspace/locks.js";

export class Deadlines {
  constructor(private store: Store) {}

  /**
   * The first deadline-kind calendar row in the store, or null. When the
   * store holds several (a test fixture may inject its own), the first row
   * in list order is THE system calendar the rows derive under; the seeded
   * row is appended only when none exists, so an existing fixture row keeps
   * ownership and its mapping settings apply.
   */
  async systemCalendar(): Promise<Calendar | null> {
    return (
      (await this.store.json<Calendar[]>("calendars", [])).find(
        (calendar) => calendar.kind === "deadline",
      ) ?? null
    );
  }

  /**
   * The system calendar, seeding it once when the store has no
   * deadline-kind row (the event-types pattern: fixtures without calendars
   * gain the row on the next boot or due write, without a migration).
   * Idempotent — an existing row is returned untouched.
   */
  async ensureCalendar(): Promise<Calendar> {
    const rows = await this.store.json<Calendar[]>("calendars", []);
    const existing = rows.find((calendar) => calendar.kind === "deadline");
    if (existing) return existing;
    const seeded = deadlineSystemCalendar();
    await this.store.putJson("calendars", [...rows, seeded]);
    return seeded;
  }

  /**
   * Upsert (or remove, when the due date cleared) the task's one generated
   * row. Runs after the task row is stored, on both the `setDue` write and
   * the ordinary update of a dated task (the title is derived, so a rename
   * follows the row). A no-op shape writes nothing — the row's revision
   * stays stable.
   */
  async syncTask(task: Task): Promise<void> {
    return withLock(this.store.root, () => this.syncTaskLocked(task));
  }
  private async syncTaskLocked(task: Task): Promise<void> {
    const calendar = await this.ensureCalendar();
    const rows = await this.store.json<Event[]>("events", []);
    const result = syncDeadlineRow(
      rows,
      calendar,
      task,
      new Date().toISOString(),
      randomUUID,
    );
    if (!result.changed) return;
    await this.store.putJson("events", result.rows);
  }

  /**
   * Re-derive THIS calendar's generated rows from the stored tasks (Task
   * 10 fix: a mapping change re-derives immediately — generated rows never
   * grandfather a mapping). Runs the shared row algebra per task, so row
   * identities are preserved and a task whose shape already matches
   * (a date-only row is mapping-independent) writes nothing. No-op for a
   * non-deadline calendar.
   */
  async resyncCalendarRows(calendar: Calendar): Promise<void> {
    if (calendar.kind !== "deadline") return;
    return withLock(this.store.root, () =>
      this.resyncCalendarRowsLocked(calendar),
    );
  }
  private async resyncCalendarRowsLocked(calendar: Calendar): Promise<void> {
    const tasks = await this.store.json<Task[]>("tasks", []);
    if (tasks.length === 0) return;
    let events = await this.store.json<Event[]>("events", []);
    let changed = false;
    const now = new Date().toISOString();
    for (const task of tasks) {
      const result = syncDeadlineRow(events, calendar, task, now, randomUUID);
      if (result.changed) {
        events = result.rows;
        changed = true;
      }
    }
    if (changed) await this.store.putJson("events", events);
  }

  /**
   * Boot-time reconciliation: one row per stored task's due date, no rows
   * for undated tasks. This is what fulfils "fixtures without calendars
   * need the system calendar seeded" — a store written before Task 10 (or
   * by a fixture) gains the seeded calendar and the complete derived rows
   * on the first boot; a consistent store writes nothing (the upsert's
   * no-op check keeps the stored revisions and timestamps stable).
   */
  async reconcileAll(): Promise<void> {
    const calendar = await this.ensureCalendar();
    await this.resyncCalendarRows(calendar);
  }
}
