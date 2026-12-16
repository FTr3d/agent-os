import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import type { Task } from "../../../shared/types";
import {
  isCalendarDate,
  isOffsetInstant,
} from "../../../shared/calendar/due-date";

/**
 * The generated deadline row's editor (calendar plan Task 10).
 *
 * A row in the system Deadlines calendar is the projection of its task's
 * due date, so this panel edits THE DUE DATE and nothing else: the title
 * and the calendar are fixed (the task owns the title, the calendar is the
 * system one), saving maps onto the same one write path the board uses
 * (`POST /api/tasks/:id/due`), and removing the row asks for confirmation
 * and then clears `dueAt` — which removes the derived row server-side.
 *
 * ONE coordinate system for a timed due (fix round 2, N1): the editor is
 * written in the TASK'S OWN offset. The wall input seeds from the stored
 * token's date/time components textually (never browser Date getters, so
 * no silent display shift), the offset is shown in the form, and a touched
 * draft composes wall input with that same offset. An UNTOUCHED save
 * dispatches the task's original due token verbatim — absolute identity,
 * DST fall-back folds and seconds/fractions included, never truncated to
 * the input's wall granularity. A date-only due carries no offset, so
 * switching it to timed DEFINES one (fix round 2, N2): the browser's own
 * offset for the selected local wall date, shown in the form before it is
 * used, and the composition never appends an empty offset. Save/delete
 * dispatch only: the owner (the calendar surface) performs the writes.
 */

const two = (value: number): string => String(value).padStart(2, "0");

/** The explicit offset (or `Z`) token at the end of a stored due token. */
const dueOffset = (dueAt: string | null): string => {
  if (!dueAt) return "";
  const match = /(Z|[+-]\d{2}:\d{2})$/.exec(dueAt);
  return match ? match[1] : "";
};

/**
 * The wall date/time components of a stored offset-instant token, parsed
 * TEXTUALLY from the token — the editor's coordinate system is the task's
 * own offset, so the displayed clock is the stored one, never the
 * browser's local rendering of the instant (a due near midnight, or any
 * other zone-relative boundary, displays exactly what the task stores).
 */
const storedWall = (
  dueAt: string | null,
): { date: string; time: string } | null => {
  if (!dueAt) return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(Z|[+-]\d{2}:\d{2})$/.exec(
      dueAt,
    );
  return match ? { date: match[1], time: match[2] } : null;
};

/**
 * The browser's offset token for a local wall date, evaluated at that
 * date's own noon (away from the DST transition edges). This is the
 * DEFINED offset when a date-only due converts to timed: an all-day due
 * carries no stored offset, and the conversion never composes a floating
 * wall time.
 */
const browserOffsetFor = (wallDate: string): string => {
  const [year, month, day] = wallDate.split("-").map(Number);
  const minutes = -new Date(
    year,
    (month || 1) - 1,
    day || 1,
    12,
    0,
    0,
  ).getTimezoneOffset();
  return `${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(
    Math.abs(minutes) % 60,
  )}`;
};

/** The input's minute-granular tail (a `:00` seconds pair is implied). */
const MINUTES_PRECISION = /T\d{2}:\d{2}$/;

/**
 * The wall string for the datetime input, from the stored token:
 * a seconds pair that is exactly zero is dropped for display (the input is
 * minute-granular there, and zero seconds carry no information an edit can
 * disturb); a minute-precision wall string ("17:00") — or one with
 * non-zero/fractional seconds — is kept WHOLE. Stripping anything from a
 * bare `HH:mm` string would corrupt the hour ("17:00" → "17"), an invalid
 * input value that some UAs render blank.
 */
const displayTime = (wall: string): string =>
  /^\d{2}:\d{2}:00$/.test(wall) ? wall.slice(0, 5) : wall;

export function DeadlineBadge({
  task,
  busy,
  error,
  onSave,
  onDelete,
  onClose,
}: {
  /**
   * The row's task; its dueAt/dueAllDay seed the form and stay the
   * authority — the panel edits the due shape and dispatches it.
   */
  task: Task;
  busy?: boolean;
  /** A failed write, surfaced for retry on the same form. */
  error?: string;
  /** Save the edited due shape; the owner maps it onto the due route. */
  onSave: (due: { dueAt: string; dueAllDay: boolean }) => void | Promise<void>;
  /** The confirmed removal; the owner clears the task's dueAt. */
  onDelete: () => void | Promise<void>;
  onClose: () => void;
}) {
  const stored = storedWall(task.dueAt);
  const [allDay, setAllDay] = useState(task.dueAllDay);
  const [due, setDue] = useState<string>(() =>
    stored
      ? // The task's own wall clock in its stored offset. A seconds pair
        // that is exactly zero is dropped for display (the input is
        // minute-granular there); a minute-precision wall string such as
        // "17:00" is kept WHOLE (stripping anything from it would corrupt
        // the hour), and untouched saves still dispatch the original token
        // verbatim, so precision is never lost.
        `${stored.date}T${displayTime(stored.time)}`
      : (task.dueAt ?? ""),
  );
  const [confirming, setConfirming] = useState(false);
  /**
   * The offset the timed draft resolves in, with its source: the task's
   * stored token for a timed-origin edit, the browser's own offset for the
   * selected local wall date when a date-only due converts to timed. Never
   * empty once the form reaches the timed state through either path.
   */
  const [timedOffset, setTimedOffset] = useState<string>(() =>
    task.dueAt && !task.dueAllDay ? (dueOffset(task.dueAt) ?? "") : "",
  );
  const [offsetSource, setOffsetSource] = useState<"task" | "browser">(() =>
    task.dueAt && !task.dueAllDay ? "task" : "browser",
  );
  /**
   * Whether the user touched the due draft at all. Only a touched draft is
   * serialized; an untouched save re-dispatches the task's own absolute
   * token, so opening and saving a deadline can never move it.
   */
  const [touched, setTouched] = useState(false);

  /**
   * Toggling the shape converts the draft with it (EventEditor parity):
   * timed → all-day keeps the wall date; all-day → timed opens at 09:00
   * with the browser's offset for that local wall date — displayed in the
   * form — so the conversion is a usable, defined absolute instant, never
   * a floating wall time.
   */
  const toggleAllDay = (next: boolean): void => {
    if (next === allDay) return;
    const wallDate = due.slice(0, 10) || task.dueAt?.slice(0, 10) || "";
    if (next) {
      setDue(wallDate);
    } else {
      const offset = wallDate ? browserOffsetFor(wallDate) : "";
      setTimedOffset(offset);
      setOffsetSource("browser");
      setDue(wallDate ? `${wallDate}T09:00` : "");
    }
    setTouched(true);
    setAllDay(next);
  };

  /**
   * The draft's dispatch shape: an untouched due keeps the task's original
   * token verbatim; a touched all-day draft saves the picked date; a
   * touched timed draft serializes the wall input in the draft's own
   * offset (shown in the form), adding ":00" only when the input is
   * minute-granular — the input's own precision, nothing truncated.
   */
  const draft = ((): {
    ok: boolean;
    value: { dueAt: string; dueAllDay: boolean };
  } => {
    if (!touched && task.dueAt)
      return {
        ok: true,
        value: { dueAt: task.dueAt, dueAllDay: task.dueAllDay },
      };
    if (allDay)
      return isCalendarDate(due)
        ? { ok: true, value: { dueAt: due, dueAllDay: true } }
        : { ok: false, value: { dueAt: "", dueAllDay: true } };
    if (due === "" || timedOffset === "")
      // No offset is never appended: a floating wall time is refused, so a
      // timed draft without its defined offset cannot save.
      return { ok: false, value: { dueAt: "", dueAllDay: false } };
    const composed = `${due}${MINUTES_PRECISION.test(due) ? ":00" : ""}${timedOffset}`;
    return !Number.isNaN(Date.parse(composed)) && isOffsetInstant(composed)
      ? { ok: true, value: { dueAt: composed, dueAllDay: false } }
      : { ok: false, value: { dueAt: "", dueAllDay: false } };
  })();

  const canSave = !busy && draft.ok && task.dueAt != null;

  const save = (): void => {
    if (!canSave) return;
    void onSave(draft.value);
  };

  return (
    <section
      className="calendar-viewpanel event-editor deadline-editor"
      data-testid="deadline-badge"
      aria-label="Deadline"
    >
      <h3>Deadline</h3>
      <p className="muted view-builder-hint" data-testid="deadline-fixed-note">
        This row is generated from the task's due date. The title and the
        calendar are fixed; changing the date or time moves the task's due date.
      </p>
      <div className="view-builder-grid">
        <div className="view-builder-field">
          <span>Task</span>
          <p className="muted" data-testid="deadline-task-title">
            {task.title}
          </p>
        </div>
        <label className="view-builder-field view-builder-check">
          <Checkbox
            data-testid="deadline-all-day"
            aria-label="All day"
            checked={allDay}
            disabled={busy}
            onCheckedChange={(checked) => toggleAllDay(checked === true)}
          />
          <span>All day</span>
        </label>
        <label className="view-builder-field">
          <span>{allDay ? "Due date" : "Due time"}</span>
          <input
            type={allDay ? "date" : "datetime-local"}
            data-testid="deadline-due"
            aria-label={allDay ? "Due date" : "Due time"}
            value={due}
            disabled={busy}
            onChange={(e) => {
              setTouched(true);
              setDue(e.target.value);
            }}
          />
        </label>
        {!allDay && (
          <p
            className="muted view-builder-hint"
            data-testid="deadline-offset-note"
          >
            {offsetSource === "task"
              ? `The wall time saves in the task's stored offset ${timedOffset}.`
              : `This all-day due carries no stored offset; it saves in this browser's offset ${timedOffset}.`}
          </p>
        )}
      </div>
      {error ? (
        <p className="notice error" role="alert" data-testid="deadline-error">
          {error}
        </p>
      ) : null}
      {!draft.ok && due !== "" ? (
        <p
          className="notice error"
          role="status"
          data-testid="deadline-invalid"
        >
          The due date is not a valid date.
        </p>
      ) : null}
      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="deadline-cancel"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="deadline-save"
          disabled={!canSave}
          title={canSave ? undefined : "Pick a valid due date first"}
          onClick={save}
        >
          Save due date
        </button>
        {confirming ? (
          <>
            <span
              className="muted view-builder-hint"
              data-testid="deadline-delete-question"
            >
              Remove the deadline and clear the task's due date?
            </span>
            <button
              type="button"
              data-testid="deadline-delete-confirm"
              disabled={busy}
              onClick={() => void onDelete()}
            >
              Remove deadline
            </button>
            <button
              type="button"
              data-testid="deadline-delete-cancel"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Keep
            </button>
          </>
        ) : (
          <button
            type="button"
            data-testid="deadline-delete"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Remove deadline…
          </button>
        )}
      </div>
    </section>
  );
}
