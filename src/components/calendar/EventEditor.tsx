import { useState } from "react";
import type { Calendar, Event, EventType } from "../../../shared/types";
import { isCalendarDate } from "../../../shared/due-date";
import {
  DEFAULT_EDITOR_TYPE,
  EVENT_TEMPLATES,
  typeDuration,
  type EventTemplate,
} from "./templates";

/**
 * The event editor (calendar plan Task 5): the type/template section the
 * plan names, over the minimal fields a create/edit needs. Templates apply
 * to NEW events only — they fill title, type, notes and duration in one
 * tap; the applied duration (the template's, or the selected type row's —
 * whatever produced the end last) then follows the start while the end is
 * still untouched, so "duration from type/template" is the default, never
 * an override of an explicit end. Existing events keep their row values
 * verbatim: their end belongs to the stored row, and a type switch never
 * rewrites it.
 *
 * Rows of a recurring series (a stored master with an RRULE, or an expanded
 * occurrence carrying a `recurrence_id`) open READ-ONLY with a visible
 * explanation: Task 8 owns the scoped series edits (this event / this and
 * future / all), and patching a projection through the ordinary update path
 * would rewrite the master and silently reshape the sequence. The save
 * affordance is absent and every input is disabled for these rows.
 *
 * Rows of an imported (or otherwise read-only) calendar open READ-ONLY too
 * (calendar plan Task 6): the feed owns their fields, the API refuses the
 * write with 409, and the editor refuses it before one is attempted.
 *
 * Input validation runs before serialization: an empty, unparseable or
 * reversed date range disables save and shows an inline error, so a cleared
 * date can never reach `new Date("").toISOString()` out of a click handler.
 *
 * All state is controlled-owned by whoever renders this (the surface that
 * fetched the events) — the component holds no api calls; `onSave` receives
 * the normalized shape and reports failures back through `error`, and
 * `onEdit` fires on any field change so an owner can treat the draft as
 * unsaved work before replacing it.
 */

export type EventEditorRequest =
  | { mode: "new"; startsAt: string }
  | { mode: "edit"; event: Event };

/** Normalized create/edit payload; the caller maps it onto the api calls. */
export type EventEditorSave = {
  calendar_id: string;
  title: string;
  type: string;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  description: string;
  location: string;
};

const two = (value: number): string => String(value).padStart(2, "0");

/** Local wall-clock rendering of an instant, `T HH:mm` when `time`. */
const toLocalInput = (instant: string | Date, time: boolean): string => {
  const date = typeof instant === "string" ? new Date(instant) : instant;
  const ymd = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  return time
    ? `${ymd}T${two(date.getHours())}:${two(date.getMinutes())}`
    : ymd;
};

/** A timed local input value shifted by whole minutes (local clock). */
const addMinutes = (local: string, minutes: number): string => {
  const date = new Date(local);
  date.setMinutes(date.getMinutes() + minutes);
  return toLocalInput(date, true);
};

const parseOk = (value: string, allDay: boolean): boolean =>
  allDay ? isCalendarDate(value) : !Number.isNaN(new Date(value).getTime());

/** Form state as the inputs hold it (local strings, mode-dependent shape). */
type EditorState = {
  calendarId: string;
  title: string;
  type: string;
  /** `YYYY-MM-DD` when all-day, otherwise a `datetime-local` value. */
  starts: string;
  ends: string;
  allDay: boolean;
  description: string;
  location: string;
  /**
   * The duration currently derived into the form: the applied template's
   * minutes or the selected type row's — whatever produced the end last.
   * Moving the start keeps this interval; only a type switch or a fresh
   * template application replaces it.
   */
  duration: number;
  /**
   * True while the end time is still a derived default (fresh event or a
   * just-applied template/type) — the only window in which a start move or
   * type switch re-derives the end. An edit lands here false.
   */
  durationDefaulted: boolean;
};

/** A recurring-series member stays read-only until Task 8 wires scoped edits. */
const seriesLocked = (request: EventEditorRequest): boolean =>
  request.mode === "edit" &&
  (request.event.rrule !== null || request.event.recurrence_id !== null);

/**
 * An imported (or otherwise read-only) calendar's row is feed-owned: the
 * editor opens it read-only with its own explanation (Task 6). Rows whose
 * flags are absent (a bare id/name pair) never lock.
 */
const readOnlyLocked = (
  request: EventEditorRequest,
  calendars: (Pick<Calendar, "id"> &
    Partial<Pick<Calendar, "kind" | "read_only">>)[],
): boolean =>
  request.mode === "edit" &&
  calendars.some(
    (calendar) =>
      calendar.id === request.event.calendar_id &&
      (calendar.kind === "imported" || calendar.read_only === true),
  );

const editorFromEvent = (
  event: Event,
  eventTypes: EventType[],
): EditorState => ({
  calendarId: event.calendar_id,
  title: event.title,
  type: event.type,
  starts: event.all_day
    ? event.starts_at.slice(0, 10)
    : toLocalInput(event.starts_at, true),
  ends: event.all_day ? event.ends_at.slice(0, 10) : toLocalInput(event.ends_at, true),
  allDay: event.all_day,
  description: event.description,
  location: event.location,
  duration: typeDuration(eventTypes, event.type),
  durationDefaulted: false,
});

export function EventEditor({
  request,
  calendars,
  eventTypes,
  busy,
  error,
  onCancel,
  onSave,
  onEdit,
}: {
  request: EventEditorRequest;
  /**
   * Calendar rows backing the selector and the read-only gate: a NEW event
   * lands in one of them, an edit keeps its row's calendar and locks when
   * that calendar is imported or read-only (Task 6). The kind/read-only
   * flags are optional so a bare id/name list still renders — it just never
   * locks.
   */
  calendars: (Pick<Calendar, "id" | "name"> &
    Partial<Pick<Calendar, "kind" | "read_only">>)[];
  /** The seeded + custom rows backing the type selector and durations. */
  eventTypes: EventType[];
  busy?: boolean;
  error?: string;
  onCancel: () => void;
  onSave: (value: EventEditorSave) => void | Promise<void>;
  /** Any field changed — lets the owner treat the draft as unsaved work. */
  onEdit?: () => void;
}) {
  const locked = seriesLocked(request);
  const feedLocked = readOnlyLocked(request, calendars);
  /**
   * New events land only in WRITABLE local calendars (review fix 10): an
   * imported (or otherwise read-only) calendar never appears as a
   * destination or default, so a create can never start as a guaranteed
   * 409. The full list still backs the edit-mode read-only lock.
   */
  const writableCalendars = calendars.filter(
    (calendar) =>
      calendar.read_only !== true &&
      calendar.kind !== "imported" &&
      calendar.kind !== "deadline",
  );
  const initial: EditorState =
    request.mode === "edit"
      ? editorFromEvent(request.event, eventTypes)
      : {
          calendarId: writableCalendars[0]?.id ?? "",
          title: "",
          type: DEFAULT_EDITOR_TYPE,
          starts: toLocalInput(request.startsAt, true),
          ends: addMinutes(
            toLocalInput(request.startsAt, true),
            typeDuration(eventTypes, DEFAULT_EDITOR_TYPE),
          ),
          allDay: false,
          description: "",
          location: "",
          duration: typeDuration(eventTypes, DEFAULT_EDITOR_TYPE),
          durationDefaulted: true,
        };

  const [state, setState] = useState<EditorState>(initial);
  const patch = (changes: Partial<EditorState>): void => {
    setState((previous) => ({ ...previous, ...changes }));
    onEdit?.();
  };

  /**
   * A new type re-derives the end from its own duration — and adopts that
   * duration as the form's derived interval — only while the end is still
   * an untouched default.
   */
  const changeType = (id: string): void => {
    const nextDuration = typeDuration(eventTypes, id);
    patch({
      type: id,
      duration: nextDuration,
      ...(state.allDay || !state.durationDefaulted
        ? {}
        : { ends: addMinutes(state.starts, nextDuration) }),
    });
  };

  /** Templates fill title, type, notes and duration (new events only). */
  const applyTemplate = (template: EventTemplate): void => {
    patch({
      title: template.title,
      type: template.type,
      description: template.notes,
      duration: template.duration,
      ...(state.allDay
        ? {}
        : { ends: addMinutes(state.starts, template.duration), durationDefaulted: true }),
    });
  };

  const toggleAllDay = (next: boolean): void => {
    if (next === state.allDay) return;
    if (next) {
      // Timed → all-day keeps the local dates; a trailing end clamps up.
      const startDay = state.starts.slice(0, 10);
      const endDay = state.ends.slice(0, 10) < startDay
        ? startDay
        : state.ends.slice(0, 10);
      patch({ allDay: true, starts: startDay, ends: endDay });
      return;
    }
    // All-day → timed re-derives the shape from the applied duration.
    const startLocal = `${state.starts.slice(0, 10)}T09:00`;
    patch({
      allDay: false,
      starts: startLocal,
      ends: parseOk(startLocal, false)
        ? addMinutes(startLocal, state.duration)
        : state.ends,
      durationDefaulted: true,
    });
  };

  /** Presence, parseability and ordering — checked BEFORE serialization so
   * a cleared or reversed range can never throw inside the save handler. */
  const draftError = ((): string | null => {
    if (state.starts.trim() === "") return "The start time is required.";
    if (state.ends.trim() === "") return "The end time is required.";
    if (!parseOk(state.starts, state.allDay))
      return "The start time is not a valid date.";
    if (!parseOk(state.ends, state.allDay))
      return "The end time is not a valid date.";
    if (Date.parse(state.ends) < Date.parse(state.starts))
      return "The end time must not be before the start time.";
    return null;
  })();

  const canSave =
    !busy &&
    !locked &&
    !feedLocked &&
    draftError === null &&
    state.title.trim().length > 0 &&
    (request.mode === "edit" || state.calendarId !== "");

  const save = (): void => {
    if (!canSave || draftError !== null) return;
    const value: EventEditorSave = {
      calendar_id:
        request.mode === "edit" ? request.event.calendar_id : state.calendarId,
      title: state.title.trim(),
      type: state.type,
      starts_at: state.allDay
        ? state.starts.slice(0, 10)
        : new Date(state.starts).toISOString(),
      ends_at: state.allDay
        ? state.ends.slice(0, 10)
        : new Date(state.ends).toISOString(),
      all_day: state.allDay,
      description: state.description,
      location: state.location,
    };
    void onSave(value);
  };

  const disableInput = busy || locked || feedLocked;

  return (
    <section
      className="calendar-viewpanel event-editor"
      data-testid="event-editor"
      aria-label={request.mode === "edit" ? "Edit event" : "New event"}
    >
      <h3>{request.mode === "edit" ? "Edit event" : "New event"}</h3>
      {locked ? (
        <p
          className="notice muted"
          role="status"
          data-testid="event-editor-series-lock"
        >
          This event is part of a recurring series. Series edits — this
          event, this and future, or all — arrive with the recurrence editor
          in a later step; saving a single occurrence here would rewrite the
          master.
        </p>
      ) : null}
      {feedLocked ? (
        <p
          className="notice muted"
          role="status"
          data-testid="event-editor-readonly-lock"
        >
          This event belongs to an imported (read-only) calendar. It follows
          its feed, so it cannot be edited or deleted here.
        </p>
      ) : null}
      {request.mode === "new" && (
        <div
          className="view-builder-field"
          role="group"
          aria-label="Event templates"
          data-testid="event-templates"
        >
          <span>Templates</span>
          <div className="view-builder-seg">
            {EVENT_TEMPLATES.map((template) => (
              <button
                key={template.id}
                type="button"
                data-testid={`event-template-${template.id}`}
                disabled={disableInput}
                title={`Prefills title, ${template.type}, notes and ${template.duration} minutes`}
                onClick={() => applyTemplate(template)}
              >
                {template.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {error ? (
        <p className="notice error" role="alert" data-testid="event-editor-error">
          {error}
        </p>
      ) : null}
      {draftError ? (
        <p
          className="notice error"
          role="alert"
          data-testid="event-editor-invalid"
        >
          {draftError}
        </p>
      ) : null}
      <div className="view-builder-grid">
        <label className="view-builder-field">
          <span>Title</span>
          <input
            type="text"
            data-testid="event-editor-title"
            aria-label="Event title"
            value={state.title}
            disabled={disableInput}
            onChange={(e) => patch({ title: e.target.value })}
          />
        </label>

        {request.mode === "new" && (
          <label className="view-builder-field">
            <span>Calendar</span>
            {calendars.length === 0 ? (
              <p className="muted">Create a calendar first.</p>
            ) : writableCalendars.length === 0 ? (
              <p className="muted" data-testid="event-editor-no-writable-calendar">
                Every calendar here is read-only (imported feeds). Create a
                local calendar to hold new events.
              </p>
            ) : (
              <select
                data-testid="event-editor-calendar"
                aria-label="Event calendar"
                value={state.calendarId}
                disabled={disableInput}
                onChange={(e) => patch({ calendarId: e.target.value })}
              >
                {writableCalendars.map((calendar) => (
                  <option key={calendar.id} value={calendar.id}>
                    {calendar.name}
                  </option>
                ))}
              </select>
            )}
          </label>
        )}

        <label className="view-builder-field">
          <span>Type</span>
          <select
            data-testid="event-editor-type"
            aria-label="Event type"
            value={state.type}
            disabled={disableInput}
            onChange={(e) => changeType(e.target.value)}
          >
            {/* An opaque id the vocabulary never learned (a legacy or
                imported row) stays selectable as itself. */}
            {eventTypes.some((row) => row.id === state.type) ? null : (
              <option value={state.type}>{state.type}</option>
            )}
            {eventTypes.map((row) => (
              <option key={row.id} value={row.id}>
                {row.glyph} {row.name}
              </option>
            ))}
          </select>
        </label>

        <label className="view-builder-field view-builder-check">
          <input
            type="checkbox"
            data-testid="event-editor-all-day"
            aria-label="All day"
            checked={state.allDay}
            disabled={disableInput}
            onChange={(e) => toggleAllDay(e.target.checked)}
          />
          <span>All day</span>
        </label>

        <label className="view-builder-field">
          <span>Start</span>
          <input
            type={state.allDay ? "date" : "datetime-local"}
            data-testid="event-editor-start"
            aria-label="Event start"
            value={state.starts}
            disabled={disableInput}
            onChange={(e) => {
              const next = e.target.value;
              patch({
                starts: next,
                ...(state.allDay ||
                !state.durationDefaulted ||
                !parseOk(next, state.allDay)
                  ? {}
                  : { ends: addMinutes(next, state.duration) }),
              });
            }}
          />
        </label>

        <label className="view-builder-field">
          <span>End</span>
          <input
            type={state.allDay ? "date" : "datetime-local"}
            data-testid="event-editor-end"
            aria-label="Event end"
            value={state.ends}
            disabled={disableInput}
            onChange={(e) =>
              patch({ ends: e.target.value, durationDefaulted: false })
            }
          />
        </label>

        <label className="view-builder-field">
          <span>Location</span>
          <input
            type="text"
            data-testid="event-editor-location"
            aria-label="Event location"
            value={state.location}
            disabled={disableInput}
            onChange={(e) => patch({ location: e.target.value })}
          />
        </label>

        <label className="view-builder-field">
          <span>Notes</span>
          <textarea
            data-testid="event-editor-notes"
            aria-label="Event notes"
            rows={4}
            value={state.description}
            disabled={disableInput}
            onChange={(e) => patch({ description: e.target.value })}
          />
        </label>
      </div>
      <p className="muted view-builder-hint">
        The end follows the applied template or type duration until you edit
        it directly.
      </p>
      {eventTypes.length === 0 && (
        <p className="muted view-builder-hint">
          The event-type list could not be loaded; this event saves with its
          raw type id and 60 default minutes until the list recovers.
        </p>
      )}
      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="event-editor-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
        {!locked && !feedLocked && (
          <button
            type="button"
            data-testid="event-editor-save"
            disabled={!canSave}
            title={
              state.title.trim() === ""
                ? "Give the event a title first"
                : undefined
            }
            onClick={save}
          >
            {request.mode === "edit" ? "Save changes" : "Create event"}
          </button>
        )}
      </div>
    </section>
  );
}
