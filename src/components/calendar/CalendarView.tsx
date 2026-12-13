import { useEffect, useState } from "react";
import type { Calendar, Event, Task } from "../../../shared/types";
import {
  FALLBACK_CALENDAR_COLOR,
  addDays,
  addMonths,
  dayKey,
  layoutRange,
  sameDay,
  startOfDay,
  startOfWeek,
  expandVisible,
  DEFAULT_WORK_HOURS,
  type CalendarLayout,
  type WorkingHours,
} from "./date";
import { AgendaView } from "./AgendaView";
import { DayView } from "./DayView";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";
import "./calendar.css";

/**
 * The Kanban surface's Calendar view (calendar plan Task 3). It renders the
 * four read-only layouts — month, week, day, agenda — over events the parent
 * fetched with `listEvents`. Events display exactly as the server returns
 * them: no client recurrence expansion (Task 7 owns the engine) and no
 * `Task.dueAt` computation (generated deadline rows arrive with Task 10).
 *
 * The anchor and the view config belong to the parent; `onAnchorChange` and
 * `onConfigChange` hand new values back. Event selection and creation are
 * callbacks — the editor and the import flow arrive in later tasks, so every
 * affordance backed by an absent callback renders disabled with a visible
 * reason rather than looking live and doing nothing. The current instant is
 * one cleaned-up minute tick shared by every layout's today mark and the
 * now line, so the marker advances while the view sits idle.
 */

const MINUTE_MS = 60_000;
const SEAM_REASON =
  "Event creation, selection and import arrive with the calendar forms update";

export type CalendarViewConfig = {
  layout: CalendarLayout;
  /**
   * Calendar rows backing colour and name lookups. The colour bar is always
   * calendar-based (spec: no project colours); an event whose calendar row
   * is missing falls back to the token colour.
   */
  calendars?: Pick<Calendar, "id" | "name" | "color">[];
  /** Working window of the hour grids; the plan default is 07:00–22:00. */
  hours?: WorkingHours;
  density?: "comfortable" | "compact";
};

/** A create draft: an absolute start instant; the editor adds the shape. */
export type EventDraft = { startsAt: string };

export function CalendarView({
  anchor,
  viewConfig,
  events,
  tasks,
  onSelectEvent,
  onCreateEvent,
  onImport,
  onAnchorChange,
  onConfigChange,
}: {
  anchor: Date;
  viewConfig: CalendarViewConfig;
  events: Event[];
  tasks: Task[];
  onSelectEvent?: (event: Event) => void;
  onCreateEvent?: (draft: EventDraft) => void;
  /** The "Import a calendar" CTA; the import flow arrives with Task 6. */
  onImport?: () => void;
  onAnchorChange: (anchor: Date) => void;
  onConfigChange?: (config: CalendarViewConfig) => void;
}) {
  const layout = viewConfig.layout ?? "month";
  const hours = viewConfig.hours ?? DEFAULT_WORK_HOURS;
  const calendars = viewConfig.calendars ?? [];
  const range = layoutRange(layout, anchor);
  const occurrences = expandVisible(events, range);
  const selectEnabled = Boolean(onSelectEvent);
  const createEnabled = Boolean(onCreateEvent);
  const seamsUnwired = !(onSelectEvent && onCreateEvent && onImport);

  // One minute tick for the whole view: the today mark and the now line
  // advance while the calendar sits idle, cleaned up on unmount.
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), MINUTE_MS);
    return () => window.clearInterval(timer);
  }, []);

  function calendarOf(event: Event) {
    return (
      calendars.find((calendar) => calendar.id === event.calendar_id) ?? null
    );
  }
  function colorOf(event: Event): string {
    return calendarOf(event)?.color ?? FALLBACK_CALENDAR_COLOR;
  }

  function stepAnchor(direction: 1 | -1) {
    if (layout === "month") onAnchorChange(addMonths(anchor, direction));
    else if (layout === "week")
      onAnchorChange(addDays(startOfWeek(anchor), 7 * direction));
    else if (layout === "day")
      onAnchorChange(addDays(startOfDay(anchor), direction));
    else onAnchorChange(addDays(startOfDay(anchor), 30 * direction));
  }

  function openDay(day: Date) {
    const settled = startOfDay(day);
    if (!sameDay(settled, anchor)) onAnchorChange(settled);
    onConfigChange?.({ ...viewConfig, layout: "day" });
  }

  function createDayDraft(day: Date, hour = 9) {
    onCreateEvent?.({
      startsAt: new Date(
        day.getFullYear(),
        day.getMonth(),
        day.getDate(),
        hour,
      ).toISOString(),
    });
  }

  return (
    <div
      className="calendar-view"
      data-testid="calendar-view"
      data-density={viewConfig.density ?? "comfortable"}
    >
      <div className="calendar-toolbar">
        <div className="calendar-nav">
          <button
            type="button"
            aria-label="Previous period"
            onClick={() => stepAnchor(-1)}
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => onAnchorChange(startOfDay(now))}
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Next period"
            onClick={() => stepAnchor(1)}
          >
            ›
          </button>
        </div>
        <h2 className="calendar-title">{titleFor(layout, anchor)}</h2>
        <div className="calendar-spacer" />
        <div className="calendar-seg" role="group" aria-label="Calendar layout">
          {(["month", "week", "day", "agenda"] as const).map((token) => (
            <button
              key={token}
              type="button"
              className={layout === token ? "selected" : ""}
              aria-pressed={layout === token}
              onClick={() => onConfigChange?.({ ...viewConfig, layout: token })}
            >
              {LAYOUT_LABELS[token]}
            </button>
          ))}
        </div>
      </div>
      {seamsUnwired && (
        <p className="calendar-seam muted" data-testid="calendar-seam-hint">
          {SEAM_REASON}
        </p>
      )}
      {events.length === 0 ? (
        <div className="calendar-empty">
          <strong>Nothing on the calendar yet</strong>
          <span>
            Import a feed to follow, or create the first event on this
            workspace.
          </span>
          <div className="calendar-empty-actions">
            <button
              type="button"
              disabled={!onImport}
              title={onImport ? undefined : SEAM_REASON}
              onClick={() => onImport?.()}
            >
              Import a calendar
            </button>
            <button
              type="button"
              disabled={!onCreateEvent}
              title={onCreateEvent ? undefined : SEAM_REASON}
              onClick={() => createDayDraft(anchor)}
            >
              Create an event
            </button>
          </div>
        </div>
      ) : (
        <>
          {layout === "month" && (
            <MonthView
              anchor={anchor}
              occurrences={occurrences}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onCellCreate={(day) => createDayDraft(day)}
              onSelectEvent={(event) => onSelectEvent?.(event)}
            />
          )}
          {layout === "week" && (
            <WeekView
              start={range.start}
              occurrences={occurrences}
              hours={hours}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onSlotCreate={(day, hour) => createDayDraft(day, hour)}
              onSelectEvent={(event) => onSelectEvent?.(event)}
            />
          )}
          {layout === "day" && (
            <DayView
              day={startOfDay(anchor)}
              occurrences={occurrences}
              hours={hours}
              now={now}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={openDay}
              onSlotCreate={(day, hour) => createDayDraft(day, hour)}
              onSelectEvent={(event) => onSelectEvent?.(event)}
            />
          )}
          {layout === "agenda" && (
            <AgendaView
              range={range}
              occurrences={occurrences}
              tasks={tasks}
              calendarOf={calendarOf}
              selectEnabled={selectEnabled}
              onSelectEvent={(event) => onSelectEvent?.(event)}
            />
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------- helpers -------------------------------- */

const LAYOUT_LABELS: Record<CalendarLayout, string> = {
  month: "Month",
  week: "Week",
  day: "Day",
  agenda: "Agenda",
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function titleFor(layout: CalendarLayout, anchor: Date): string {
  if (layout === "month")
    return `${MONTHS[anchor.getMonth()]} ${anchor.getFullYear()}`;
  if (layout === "day") return dayKey(anchor);
  if (layout === "week") {
    const start = startOfWeek(anchor);
    const end = addDays(start, 6);
    return `${dayKey(start)} – ${dayKey(end)}`;
  }
  return "Next 30 days";
}
