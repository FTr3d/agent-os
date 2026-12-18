import { useState } from "react";
import type { EventType, EventTypeCreateRequest } from "../../../shared/types";

/**
 * The event-type manager (calendar plan Task 5): the custom-type surface of
 * the calendar view's side panel. It reads the type rows its owner passes
 * in (the surface fetched them once for the whole view), creates through
 * one form — glyph, colour and duration optional over the documented
 * defaults — and deletes with the two-step arm/confirm button the saved-view
 * rows use. Built-ins render a disabled delete with the reason: they are
 * the system vocabulary and can never be removed. The in-use guard lives
 * in the store (client and demo double answer 409 identically); its refusal
 * surfaces as this panel's error line.
 */

export function EventTypeManager({
  eventTypes,
  busy,
  error,
  onCreate,
  onDelete,
  onRetry,
}: {
  /** The current rows, owned by the surface that fetched the store. */
  eventTypes: EventType[];
  busy?: boolean;
  /** The last failed load or mutation, as the user should read it. */
  error?: string;
  /** Resolves only on confirmed creation; a rejection keeps the form. */
  onCreate: (input: EventTypeCreateRequest) => Promise<void> | void;
  /** Resolves when the row left the store; a rejection surfaces via `error`. */
  onDelete: (type: EventType) => Promise<void> | void;
  /** Retry the load after a failed fetch. */
  onRetry: () => void;
}) {
  const [name, setName] = useState("");
  const [glyph, setGlyph] = useState("");
  const [color, setColor] = useState("");
  const [duration, setDuration] = useState("");
  // A loaded-but-empty store cannot happen (the built-ins seed), so
  // "no rows" with no error means the list has not arrived yet.
  const rowsLoaded = eventTypes.length > 0;

  const canCreate = !busy && name.trim().length > 0;

  /** Clearing waits for confirmed creation: a failed submission (validation
   * 400 or network) keeps every entered value for correcting and retrying. */
  async function submit(): Promise<void> {
    if (!canCreate) return;
    try {
      await onCreate({
        name: name.trim(),
        ...(glyph.trim() ? { glyph: glyph.trim() } : {}),
        ...(color.trim() ? { color: color.trim() } : {}),
        ...(duration.trim() ? { duration: Number(duration) } : {}),
      });
      setName("");
      setGlyph("");
      setColor("");
      setDuration("");
    } catch {
      // The owner rendered the refusal; the form keeps the input.
    }
  }

  return (
    <div className="view-builder" data-testid="event-type-manager">
      <div className="view-builder-head">
        <h3>Event types</h3>
        <p className="muted view-builder-current">
          {rowsLoaded
            ? `${eventTypes.filter((row) => row.builtin).length} built-in · ${
                eventTypes.filter((row) => !row.builtin).length
              } custom`
            : error
              ? "Event types could not be loaded."
              : "Loading event types…"}
        </p>
      </div>
      {error ? (
        <p
          className="notice error"
          role="alert"
          data-testid="event-types-error"
        >
          <span>{error}</span>
          <button
            type="button"
            disabled={busy}
            data-testid="event-types-retry"
            onClick={onRetry}
          >
            Retry
          </button>
        </p>
      ) : null}

      <div className="view-builder-saved" data-testid="event-type-rows">
        {!rowsLoaded ? (
          !error ? (
            <p className="muted">Loading event types…</p>
          ) : null
        ) : (
          eventTypes.map((type) => (
            <div
              key={type.id}
              className="view-saved-row"
              data-testid={`event-type-row-${type.id}`}
            >
              <span className="view-saved-name">
                <span className="calendar-type" aria-hidden="true">
                  {type.glyph}
                </span>{" "}
                {type.name}
                <span className="muted view-saved-meta">
                  {" "}
                  · {type.duration} min
                  {type.builtin ? " · built-in" : ""}
                </span>
              </span>
              <span className="view-saved-actions">
                {type.builtin ? (
                  <button
                    type="button"
                    disabled
                    title="Builtin event types cannot be removed"
                    aria-label={`Delete event type ${type.name}`}
                  >
                    Delete
                  </button>
                ) : (
                  <DeleteButtonType
                    type={type}
                    busy={busy}
                    onDelete={onDelete}
                  />
                )}
              </span>
            </div>
          ))
        )}
      </div>

      <div className="view-builder-grid">
        <label className="view-builder-field">
          <span>Name</span>
          <input
            type="text"
            data-testid="event-type-new-name"
            aria-label="Type name"
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="view-builder-field">
          <span>Glyph</span>
          <input
            type="text"
            data-testid="event-type-new-glyph"
            aria-label="Type glyph"
            placeholder="👥"
            value={glyph}
            disabled={busy}
            onChange={(e) => setGlyph(e.target.value)}
          />
        </label>
        <label className="view-builder-field">
          <span>Colour</span>
          <input
            type="text"
            data-testid="event-type-new-color"
            aria-label="Type colour"
            placeholder="#6b7280"
            value={color}
            disabled={busy}
            onChange={(e) => setColor(e.target.value)}
          />
        </label>
        <label className="view-builder-field">
          <span>Duration (minutes)</span>
          <input
            type="number"
            min={1}
            step={1}
            data-testid="event-type-new-duration"
            aria-label="Type duration"
            placeholder="60"
            value={duration}
            disabled={busy}
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
      </div>
      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="event-type-create"
          disabled={!canCreate}
          title={name.trim() ? undefined : "Name the type first"}
          onClick={submit}
        >
          Add type
        </button>
      </div>
      <p className="muted view-builder-hint">
        A type in use by an event cannot be removed; the calendar colour bar
        always follows the event's calendar.
      </p>
    </div>
  );
}

/**
 * The two-step delete confirm (armed on first click, executes on the
 * second; blur abandons) — the same pattern the saved-view rows render.
 */
function DeleteButtonType({
  type,
  busy,
  onDelete,
}: {
  type: EventType;
  busy?: boolean;
  onDelete: (type: EventType) => void | Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className={armed ? "danger armed" : ""}
      aria-label={
        armed
          ? `Confirm delete event type ${type.name}`
          : `Delete event type ${type.name}`
      }
      disabled={busy}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) {
          setArmed(false);
          void onDelete(type);
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? "Confirm delete" : "Delete"}
    </button>
  );
}
