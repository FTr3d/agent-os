import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import type {
  Calendar,
  EventType,
  View,
  ViewConfig,
  ViewLayout,
} from "../../../shared/types";
import { VIEW_LAYOUTS } from "../../../shared/calendar/view-rules";
import type { ViewDraft } from "./CalendarView";
import "./calendar.css";

/**
 * The saved-view builder (calendar plan Task 4, types wired in Task 5): the
 * only view builder this build — Board and List keep their fixed layouts.
 * It edits one controlled draft ({ name, layout, config }) whose owner
 * survives range loading (the parent surface, review fix 2) and hands every
 * persisting decision to that parent (CalendarView owns the api calls):
 * applying a saved view copies its values into the draft, saving passes the
 * draft forward and appends the next version, deleting cascades the
 * versions.
 *
 * The `types` filter is a checkbox per stored type row (Task 5): toggling
 * patches `config.types` immediately, so what reaches the config is exactly
 * the selection shown — there is no free-text list to parse anymore (the
 * old raw-text field existed because the type rows themselves arrived with
 * Task 5). Built-in and custom ids are equally opaque to the config.
 *
 * Filter semantics follow the stored config: an empty selection is "all", so
 * unchecking every calendar or type shows all of them — the fieldsets say
 * so.
 */

export function ViewBuilder({
  draft,
  onDraftChange,
  calendars,
  eventTypes,
  eventTypesError,
  views,
  activeView,
  dirty,
  busy,
  error,
  onApply,
  onSaveNew,
  onSaveExisting,
  onDelete,
  onOpenHistory,
  onResetToApplied,
  onClearActive,
}: {
  /** The live draft the calendar renderer is already showing. */
  draft: ViewDraft;
  onDraftChange: (next: ViewDraft) => void;
  /** Calendar rows backing the checkboxes (and their names + RO badges). */
  calendars: Pick<Calendar, "id" | "name" | "color" | "kind" | "read_only">[];
  /** Type rows backing the type checkboxes (Task 5). */
  eventTypes: Pick<EventType, "id" | "name" | "glyph">[];
  /** Set when the vocabulary read failed — an unavailable list is never
   * "no types exist"; Retry happens in the Event types panel. */
  eventTypesError?: string;
  views: View[];
  /** The applied saved view, when there is one. */
  activeView: View | null;
  /** True when the draft no longer matches the applied view's values. */
  dirty?: boolean;
  busy?: boolean;
  error?: string;
  onApply: (view: View) => void;
  onSaveNew: (draft: ViewDraft) => void;
  onSaveExisting: (draft: ViewDraft) => void;
  /** Two-step in the row: the first click arms the confirm. */
  onDelete: (view: View) => void;
  onOpenHistory: () => void;
  /** Discard unsaved edits and put the applied row's values back. */
  onResetToApplied: () => void;
  /** Detach the applied view; the working filters stay on as unsaved state. */
  onClearActive: () => void;
}) {
  const config = draft.config;
  const patchConfig = (patch: Partial<ViewConfig>): void =>
    onDraftChange({ ...draft, config: { ...config, ...patch } });
  const toggleCalendar = (id: string): void => {
    patchConfig({
      calendars: config.calendars.includes(id)
        ? config.calendars.filter((value) => value !== id)
        : [...config.calendars, id],
    });
  };
  const toggleType = (id: string): void => {
    patchConfig({
      types: config.types.includes(id)
        ? config.types.filter((value) => value !== id)
        : [...config.types, id],
    });
  };

  const canSave = draft.name.trim().length > 0;

  return (
    <div className="view-builder" data-testid="view-builder">
      <div className="view-builder-head">
        <h3>Saved views</h3>
        {activeView && (
          <p
            className="muted view-builder-current"
            data-testid="view-builder-current"
          >
            Applied: {activeView.name} · v{activeView.version}
            {dirty ? " · unsaved edits" : ""}
          </p>
        )}
      </div>
      {error ? (
        <p
          className="notice error"
          role="alert"
          data-testid="calendar-views-error"
        >
          {error}
        </p>
      ) : null}

      <div className="view-builder-saved" data-testid="view-saved-list">
        {views.length === 0 ? (
          <p className="muted">No saved views yet.</p>
        ) : (
          views.map((view) => (
            <SavedViewRow
              key={view.id}
              view={view}
              current={activeView?.id === view.id}
              busy={busy}
              onApply={onApply}
              onDelete={onDelete}
            />
          ))
        )}
      </div>

      <div className="view-builder-grid">
        <label className="view-builder-field">
          <span>Name</span>
          <input
            type="text"
            data-testid="view-name"
            aria-label="View name"
            value={draft.name}
            disabled={busy}
            onChange={(e) => onDraftChange({ ...draft, name: e.target.value })}
          />
        </label>

        <div
          className="view-builder-field"
          role="group"
          aria-label="View layout"
          data-testid="view-layout-group"
        >
          <span>Layout</span>
          <div className="view-builder-seg">
            {VIEW_LAYOUTS.map((token) => (
              <button
                key={token}
                type="button"
                data-testid={`view-layout-${token}`}
                className={draft.layout === token ? "selected" : ""}
                aria-pressed={draft.layout === token}
                disabled={busy}
                onClick={() => onDraftChange({ ...draft, layout: token })}
              >
                {LAYOUT_LABELS[token]}
              </button>
            ))}
          </div>
        </div>

        <fieldset className="view-builder-field">
          <legend>Calendars</legend>
          {calendars.length === 0 ? (
            <p className="muted">No calendars exist yet.</p>
          ) : (
            <>
              {calendars.map((calendar) => (
                <label key={calendar.id} className="view-builder-check">
                  <Checkbox
                    data-testid={`view-calendar-${calendar.id}`}
                    aria-label={`Include ${calendar.name}`}
                    checked={config.calendars.includes(calendar.id)}
                    disabled={busy}
                    onCheckedChange={() => toggleCalendar(calendar.id)}
                  />
                  <span
                    className="view-calendar-dot"
                    style={{ background: calendar.color }}
                    aria-hidden="true"
                  />
                  {calendar.name}
                  {(calendar.kind === "imported" || calendar.read_only) && (
                    <span
                      className="view-calendar-ro"
                      title="Read-only: this calendar is followed, not written"
                    >
                      RO
                    </span>
                  )}
                </label>
              ))}
              <p className="muted view-builder-hint">
                No selection shows every calendar.
              </p>
            </>
          )}
        </fieldset>

        <fieldset className="view-builder-field" data-testid="view-types">
          <legend>Event types</legend>
          {eventTypesError ? (
            /* Additive with the controls (fix 4): a failed refresh must not
               hide the still-valid last-good rows their saved filters use. */
            <p
              className="muted view-types-error"
              data-testid="view-types-error"
            >
              Event types could not be loaded; existing type filters still
              apply. Retry from the Event types panel.
            </p>
          ) : eventTypes.length === 0 ? (
            <p className="muted">No event types exist yet.</p>
          ) : null}
          {eventTypes.map((type) => (
            <label key={type.id} className="view-builder-check">
              <Checkbox
                data-testid={`view-type-${type.id}`}
                aria-label={`Include type ${type.name}`}
                checked={config.types.includes(type.id)}
                disabled={busy}
                onCheckedChange={() => toggleType(type.id)}
              />
              <span className="view-types-glyph" aria-hidden="true">
                {type.glyph}
              </span>
              {type.name}
            </label>
          ))}
          {/* Selected ids the vocabulary no longer knows (a deleted custom
              row, or a legacy opaque filter) render OUTSIDE the loaded/
              error/empty conditional (fix 6): they keep filtering exactly
              what they filtered before, while the list is recovering as
              well as once it is loaded, and silently dropping them would
              broaden the applied view. */}
          {config.types
            .filter((id) => !eventTypes.some((row) => row.id === id))
            .map((id) => (
              <label key={id} className="view-builder-check">
                <Checkbox
                  data-testid={`view-type-${id}`}
                  aria-label={`Include type ${id} (removed type)`}
                  checked
                  disabled={busy}
                  onCheckedChange={() => toggleType(id)}
                />
                <span className="muted">{id}</span>
                <span className="muted view-builder-hint">(removed type)</span>
              </label>
            ))}
          {(eventTypes.length > 0 ||
            config.types.length > 0 ||
            eventTypesError) && (
            <p className="muted view-builder-hint">
              No selection shows every type.
            </p>
          )}
        </fieldset>

        <label className="view-builder-field">
          <span>Search</span>
          <input
            type="text"
            data-testid="view-search"
            aria-label="Search events"
            placeholder="Filter by title, description or location"
            value={config.search}
            disabled={busy}
            onChange={(e) => patchConfig({ search: e.target.value })}
          />
        </label>

        <div className="view-builder-field">
          <span>Working hours</span>
          <div className="view-builder-hours">
            <input
              type="number"
              min={0}
              max={24}
              step={1}
              data-testid="view-hours-start"
              aria-label="Working hours start"
              value={config.hours.start}
              disabled={busy}
              onChange={(e) => {
                const value = e.target.valueAsNumber;
                if (Number.isSafeInteger(value) && value >= 0 && value <= 24)
                  patchConfig({ hours: { ...config.hours, start: value } });
              }}
            />
            <span aria-hidden="true">–</span>
            <input
              type="number"
              min={0}
              max={24}
              step={1}
              data-testid="view-hours-end"
              aria-label="Working hours end"
              value={config.hours.end}
              disabled={busy}
              onChange={(e) => {
                const value = e.target.valueAsNumber;
                if (Number.isSafeInteger(value) && value >= 0 && value <= 24)
                  patchConfig({ hours: { ...config.hours, end: value } });
              }}
            />
          </div>
        </div>

        <label className="view-builder-field view-builder-check">
          <Checkbox
            data-testid="view-linked-only"
            aria-label="Linked only"
            checked={config.linkedOnly}
            disabled={busy}
            onCheckedChange={(checked) =>
              patchConfig({ linkedOnly: checked === true })
            }
          />
          <span>Linked only (events tied to a task or note)</span>
        </label>

        <div
          className="view-builder-field"
          role="group"
          aria-label="Event density"
        >
          <span>Density</span>
          <div className="view-builder-seg">
            {(["comfortable", "compact"] as const).map((token) => (
              <button
                key={token}
                type="button"
                data-testid={`view-density-${token}`}
                className={config.density === token ? "selected" : ""}
                aria-pressed={config.density === token}
                disabled={busy}
                onClick={() => patchConfig({ density: token })}
              >
                {DENSITY_LABELS[token]}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="view-builder-actions">
        <button
          type="button"
          data-testid="view-save-new"
          disabled={busy || !canSave}
          title={canSave ? undefined : "Name the view first"}
          onClick={() => onSaveNew(draft)}
        >
          Save as view
        </button>
        {activeView && (
          <>
            <button
              type="button"
              data-testid="view-save-existing"
              disabled={busy}
              onClick={() => onSaveExisting(draft)}
            >
              Save changes to {activeView.name}
            </button>
            {dirty && (
              <button
                type="button"
                data-testid="view-reset-applied"
                disabled={busy}
                title="Discard unsaved edits and put the applied view's values back"
                onClick={onResetToApplied}
              >
                Reset to applied
              </button>
            )}
            <button
              type="button"
              data-testid="view-clear-applied"
              disabled={busy}
              title="Stop editing this saved view; the working filters stay on"
              onClick={onClearActive}
            >
              Clear applied view
            </button>
            <button
              type="button"
              data-testid="view-open-history"
              disabled={busy}
              onClick={onOpenHistory}
            >
              Version history
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function SavedViewRow({
  view,
  current,
  busy,
  onApply,
  onDelete,
}: {
  view: View;
  current: boolean;
  busy?: boolean;
  onApply: (view: View) => void;
  onDelete: (view: View) => void;
}) {
  return (
    <div className="view-saved-row" data-testid={`view-row-${view.id}`}>
      <span className="view-saved-name">
        {view.name}
        <span className="muted view-saved-meta"> · v{view.version}</span>
        {current ? (
          <span className="muted view-saved-meta"> · current</span>
        ) : null}
      </span>
      <span className="view-saved-actions">
        <button
          type="button"
          aria-label={`Apply saved view ${view.name}`}
          disabled={busy}
          onClick={() => onApply(view)}
        >
          Apply
        </button>
        <DeleteButton view={view} busy={busy} onDelete={onDelete} />
      </span>
    </div>
  );
}

/**
 * The delete confirm is a two-step button, not a modal: the first click arms
 * it, the second executes, and blur or a disarm click abandons it — testable
 * in jsdom and honest in the browser, without inventing a dialog pattern the
 * calendar surface does not have yet.
 */
function DeleteButton({
  view,
  busy,
  onDelete,
}: {
  view: View;
  busy?: boolean;
  onDelete: (view: View) => void;
}) {
  const [armed, setArmed] = useState(false);
  return (
    <button
      type="button"
      className={armed ? "danger armed" : ""}
      aria-label={
        armed ? `Confirm delete view ${view.name}` : `Delete view ${view.name}`
      }
      disabled={busy}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onDelete(view);
        } else {
          setArmed(true);
        }
      }}
    >
      {armed ? "Confirm delete" : "Delete"}
    </button>
  );
}

const LAYOUT_LABELS: Record<ViewLayout, string> = {
  month: "Month",
  week: "Week",
  day: "Day",
  agenda: "Agenda",
};

const DENSITY_LABELS = {
  comfortable: "Comfortable",
  compact: "Compact",
} as const;
