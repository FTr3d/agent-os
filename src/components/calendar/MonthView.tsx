import type { CSSProperties } from "react";
import type { Event } from "../../../shared/types";
import {
  addDays,
  buildMonthGrid,
  dayKey,
  formatTime,
  sameDay,
  startOfDay,
  withAlpha,
  occurrenceKey,
  type Occurrence,
} from "./date";

/**
 * Month renderer (calendar plan Task 3). 42 cells starting Monday — the grid
 * helper in `./date` owns the math. Three event chips per day, then a "+N
 * more" that opens the Day view (the single-column Day view carries no
 * all-day cap, so the drill-in reveals every event). Interactions: an empty
 * cell body creates an event draft at 09:00 (plan line 114); a cell with
 * events drills into the Day view; the day-number button always opens the
 * Day view. Create/select controls disable with a visible reason while the
 * editor and selection seams are unwired.
 */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_CHIPS = 3;

export const CREATE_REASON =
  "Event creation arrives with the calendar forms update";
export const SELECT_REASON =
  "Event selection arrives with the calendar forms update";

export function MonthView({
  anchor,
  occurrences,
  now = new Date(),
  selectEnabled = true,
  createEnabled = true,
  colorOf,
  onOpenDay,
  onCellCreate,
  onSelectEvent,
}: {
  anchor: Date;
  occurrences: Occurrence[];
  /** The current instant (ticked by CalendarView); drives the today mark. */
  now?: Date;
  selectEnabled?: boolean;
  createEnabled?: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onCellCreate: (day: Date) => void;
  onSelectEvent: (event: Event) => void;
}) {
  const grid = buildMonthGrid(anchor);
  const today = startOfDay(now);
  const thisMonth = anchor.getMonth();
  const byDay = new Map<string, Occurrence[]>();
  for (const occurrence of occurrences) {
    let day = startOfDay(occurrence.start);
    const last = startOfDay(new Date(occurrence.end.getTime() - 1));
    while (day.getTime() <= last.getTime()) {
      const key = dayKey(day);
      const list = byDay.get(key);
      if (list) list.push(occurrence);
      else byDay.set(key, [occurrence]);
      day = addDays(day, 1);
    }
  }

  const rows: Date[][] = [];
  for (let index = 0; index < grid.length; index += 7)
    rows.push(grid.slice(index, index + 7));

  return (
    <div className="calendar-month">
      <div className="calendar-weekdays">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>
      <div className="calendar-month-grid">
        {rows.map((row) => (
          <div className="calendar-month-row" key={dayKey(row[0])}>
            {row.map((day) => (
              <MonthCell
                key={day.getTime()}
                day={day}
                dim={day.getMonth() !== thisMonth}
                today={sameDay(day, today)}
                occurrences={byDay.get(dayKey(day)) ?? []}
                selectEnabled={selectEnabled}
                createEnabled={createEnabled}
                colorOf={colorOf}
                onOpenDay={onOpenDay}
                onCellCreate={onCellCreate}
                onSelectEvent={onSelectEvent}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function MonthCell({
  day,
  dim,
  today,
  occurrences,
  selectEnabled,
  createEnabled,
  colorOf,
  onOpenDay,
  onCellCreate,
  onSelectEvent,
}: {
  day: Date;
  dim: boolean;
  today: boolean;
  occurrences: Occurrence[];
  selectEnabled: boolean;
  createEnabled: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onCellCreate: (day: Date) => void;
  onSelectEvent: (event: Event) => void;
}) {
  const key = dayKey(day);
  const shown = occurrences.slice(0, MAX_CHIPS);
  const rest = occurrences.length - shown.length;
  const classes = ["calendar-day", dim ? "dim" : "", today ? "today" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={classes}
      aria-label={key}
      onClick={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest("button"))
          return;
        // Plan line 114: an empty cell click creates at 09:00. A cell that
        // already has events drills into the Day view; the day-number button
        // always navigates.
        if (occurrences.length === 0) {
          if (createEnabled) onCellCreate(day);
          return;
        }
        onOpenDay(day);
      }}
    >
      <div className="calendar-day-head">
        <button
          type="button"
          className="calendar-dnum"
          aria-label={`${day.getDate()} — open day view, ${key}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenDay(day);
          }}
        >
          {day.getDate()}
        </button>
        <button
          type="button"
          className="calendar-plus"
          aria-label={"New event on " + key}
          title={createEnabled ? "New event on " + key : CREATE_REASON}
          disabled={!createEnabled}
          onClick={(e) => {
            e.stopPropagation();
            onCellCreate(day);
          }}
        >
          +
        </button>
      </div>
      <div className="calendar-chips">
        {shown.map((occurrence) => (
          <button
            key={occurrenceKey(occurrence)}
            type="button"
            className="calendar-chip"
            style={
              {
                "--c": colorOf(occurrence.event),
                "--cbg": withAlpha(colorOf(occurrence.event), 0.16),
              } as CSSProperties
            }
            title={
              selectEnabled
                ? occurrence.event.title
                : occurrence.event.title + " — " + SELECT_REASON
            }
            disabled={!selectEnabled}
            onClick={(e) => {
              e.stopPropagation();
              onSelectEvent(occurrence.event);
            }}
          >
            {!occurrence.event.all_day && (
              <span className="time">{formatTime(occurrence.start)}</span>
            )}
            <span className="label">{occurrence.event.title}</span>
          </button>
        ))}
        {rest > 0 && (
          <button
            type="button"
            className="calendar-more"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDay(day);
            }}
          >
            +{rest} more
          </button>
        )}
      </div>
    </div>
  );
}
