import type { CSSProperties } from "react";
import type { Event } from "../../../shared/types";
import {
  DEFAULT_WORK_HOURS,
  addDays,
  dayContains,
  dayKey,
  formatHour,
  formatWallMinutes,
  layoutDay,
  sameDay,
  startOfDay,
  wallMinutes,
  withAlpha,
  occurrenceKey,
  type Occurrence,
  type WorkingHours,
} from "./date";

/**
 * Week renderer (calendar plan Task 3): a Monday-anchored hour grid with an
 * all-day row, per-column overlap lanes and the current-time line. The grid
 * shows the working window (plan default 07:00–22:00); events outside it
 * stay on the agenda rather than stretching the columns. Spanning timed
 * events — past midnight or outside the window — are clipped to the day and
 * to the window, never re-timed. Grid coordinates come from wall-clock
 * parts (`wallMinutes`) and column bounds from `addDays`, so DST transition
 * days (23- and 25-hour local days) place events at the hour their wall
 * time names. The Day view renders the same grid with one column and no
 * all-day cap: the month's "+N more" drill-in must reveal every all-day
 * event of that day.
 */

export const HOUR_HEIGHT = 44;

export function WeekView({
  start,
  occurrences,
  hours,
  now,
  selectEnabled,
  createEnabled,
  colorOf,
  onOpenDay,
  onSlotCreate,
  onSelectEvent,
}: {
  /** The week's first day (the grid helper's Monday start). */
  start: Date;
  occurrences: Occurrence[];
  hours?: WorkingHours;
  /** The current instant (ticked by CalendarView); drives today + now line. */
  now?: Date;
  /** Create/select handlers exist; disabled controls get a visible reason. */
  selectEnabled?: boolean;
  createEnabled?: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onSlotCreate: (day: Date, hour: number) => void;
  onSelectEvent: (event: Event) => void;
}) {
  return (
    <HourGridView
      start={start}
      days={7}
      occurrences={occurrences}
      hours={hours}
      now={now}
      selectEnabled={selectEnabled}
      createEnabled={createEnabled}
      colorOf={colorOf}
      onOpenDay={onOpenDay}
      onSlotCreate={onSlotCreate}
      onSelectEvent={onSelectEvent}
    />
  );
}

export function HourGridView({
  start,
  days,
  occurrences,
  hours = DEFAULT_WORK_HOURS,
  now = new Date(),
  selectEnabled = true,
  createEnabled = true,
  colorOf,
  onOpenDay,
  onSlotCreate,
  onSelectEvent,
}: {
  start: Date;
  days: number;
  occurrences: Occurrence[];
  hours?: WorkingHours;
  now?: Date;
  selectEnabled?: boolean;
  createEnabled?: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onSlotCreate: (day: Date, hour: number) => void;
  onSelectEvent: (event: Event) => void;
}) {
  const firstDay = startOfDay(start);
  const cols = Array.from({ length: days }, (_, index) =>
    addDays(firstDay, index),
  );
  const today = startOfDay(now);
  const windowStart = hours.start * 60;
  const windowEnd = hours.end * 60;
  const visibleHours = hours.end - hours.start;

  const timedByDay = cols.map((day) =>
    occurrences.filter(
      (occurrence) => !occurrence.event.all_day && dayContains(occurrence, day),
    ),
  );
  const allDayByDay = cols.map((day) =>
    occurrences.filter(
      (occurrence) => occurrence.event.all_day && dayContains(occurrence, day),
    ),
  );

  return (
    <div className="calendar-week">
      <div
        className="calendar-week-head"
        style={{ "--cols": String(days) } as CSSProperties}
      >
        <div className="gutter" />
        {cols.map((day) => (
          <div
            className={"wd" + (sameDay(day, today) ? " today" : "")}
            key={dayKey(day)}
          >
            <span className="dow">{dow(day)}</span>
            <span className="dnum2">{day.getDate()}</span>
          </div>
        ))}
      </div>
      <div
        className="calendar-allday"
        style={{ "--cols": String(days) } as CSSProperties}
      >
        <div className="gutter">All day</div>
        {cols.map((day, index) => {
          const list = allDayByDay[index];
          // The week keeps the prototype's two-chip row; the single-column
          // Day view is the overflow target and shows them all.
          const cap = days === 1 ? Number.MAX_SAFE_INTEGER : 2;
          const shown = list.slice(0, cap);
          const rest = list.length - shown.length;
          return (
            <div className="adcol" key={dayKey(day)}>
              {shown.map((occurrence) => (
                <AllDayChip
                  key={occurrenceKey(occurrence)}
                  occurrence={occurrence}
                  color={colorOf(occurrence.event)}
                  selectEnabled={selectEnabled}
                  onSelectEvent={onSelectEvent}
                />
              ))}
              {rest > 0 && (
                <button
                  type="button"
                  className="calendar-more"
                  onClick={() => onOpenDay(day)}
                >
                  +{rest} more
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div
        className="calendar-week-scroll"
        style={
          {
            height: `${visibleHours * HOUR_HEIGHT}px`,
            maxHeight: `min(${visibleHours * HOUR_HEIGHT}px, 68vh)`,
          } as CSSProperties
        }
      >
        <div
          className="calendar-hours"
          style={{ "--cols": String(days) } as CSSProperties}
        >
          <div className="hour-gutter">
            {Array.from({ length: visibleHours }, (_, index) => (
              <div className="hour-label" key={index}>
                {formatHour(hours.start + index)}
              </div>
            ))}
          </div>
          {cols.map((day, index) => (
            <HourColumn
              key={dayKey(day)}
              day={day}
              entries={timedByDay[index]}
              hours={hours}
              today={sameDay(day, today)}
              nowWall={wallMinutes(now)}
              selectEnabled={selectEnabled}
              createEnabled={createEnabled}
              colorOf={colorOf}
              onOpenDay={onOpenDay}
              onSlotCreate={onSlotCreate}
              onSelectEvent={onSelectEvent}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function HourColumn({
  day,
  entries,
  hours,
  today,
  nowWall,
  selectEnabled,
  createEnabled,
  colorOf,
  onOpenDay,
  onSlotCreate,
  onSelectEvent,
}: {
  day: Date;
  entries: Occurrence[];
  hours: WorkingHours;
  today: boolean;
  nowWall: number;
  selectEnabled: boolean;
  createEnabled: boolean;
  colorOf: (event: Event) => string;
  onOpenDay: (day: Date) => void;
  onSlotCreate: (day: Date, hour: number) => void;
  onSelectEvent: (event: Event) => void;
}) {
  const dayStart = startOfDay(day);
  // The next local midnight, not midnight plus 24 elapsed hours: on DST
  // transition days the local day is 23 or 25 hours long.
  const dayEnd = addDays(dayStart, 1);
  const dayEndMs = dayEnd.getTime();
  const windowStart = hours.start * 60;
  const windowEnd = hours.end * 60;
  const placed = layoutDay(entries);
  return (
    <div className={"cal-col" + (today ? " today" : "")}>
      {Array.from({ length: hours.end - hours.start }, (_, index) => {
        const hour = hours.start + index;
        return (
          <button
            type="button"
            className="calendar-slot"
            style={{ top: index * HOUR_HEIGHT }}
            key={hour}
            disabled={!createEnabled}
            title={
              createEnabled
                ? undefined
                : CREATE_UNAVAILABLE
            }
            aria-label={"New event " + dayKey(day) + " " + formatHour(hour)}
            onClick={() => onSlotCreate(day, hour)}
          />
        );
      })}
      {placed.map((placement) => {
        const { occurrence } = placement;
        // Wall-clock coordinates (the hour ruler's units), not elapsed
        // milliseconds since midnight: a 09:00 instant on a spring-forward
        // day sits at the 09:00 ruler position. Starts at/before the column
        // clip to midnight 00:00; ends at/past the next midnight clip to the
        // day's full wall length. The stored instants are never rewritten.
        const startMin =
          occurrence.start.getTime() <= dayStart.getTime()
            ? 0
            : wallMinutes(occurrence.start);
        const endMin =
          occurrence.end.getTime() >= dayEndMs
            ? 24 * 60
            : wallMinutes(occurrence.end);
        const from = Math.max(startMin, windowStart);
        // The repeated hour shares one ruler row. A positive interval can
        // run backwards on that ruler. Give it its elapsed height while
        // keeping the actual wall-clock endpoints in the label.
        const elapsed = (occurrence.end.getTime() - occurrence.start.getTime()) / 60_000;
        const folded = endMin <= startMin && elapsed > 0;
        const to = Math.min(folded ? startMin + elapsed : endMin, windowEnd);
        if (folded && startMin < windowStart) return null;
        if (to <= from) return null;
        const height = Math.max(18, ((to - from) / 60) * HOUR_HEIGHT - 2);
        const width = 100 / placement.lanes;
        return (
          <button
            type="button"
            className={"calendar-ev" + (height < 34 ? " short" : "")}
            key={occurrenceKey(occurrence)}
            data-lane={String(placement.lane)}
            disabled={!selectEnabled}
            title={
              selectEnabled
                ? occurrence.event.title
                : `${occurrence.event.title} — ${SELECT_UNAVAILABLE}`
            }
            style={
              {
                "--c": colorOf(occurrence.event),
                "--cbg": withAlpha(colorOf(occurrence.event), 0.2),
                top: `${((from - windowStart) / 60) * HOUR_HEIGHT}px`,
                height: `${height}px`,
                left: `calc(${placement.lane * width}% + 2px)`,
                width: `calc(${width}% - 4px)`,
              } as CSSProperties
            }
            onClick={() => onSelectEvent(occurrence.event)}
          >
            <span className="et">{occurrence.event.title}</span>
            <span className="em">
              {formatWallMinutes(from)}–{formatWallMinutes(folded ? endMin : to)}
            </span>
          </button>
        );
      })}
      {today &&
        nowWall >= windowStart &&
        nowWall < windowEnd && (
          <div
            className="calendar-nowline"
            style={{ top: ((nowWall - windowStart) / 60) * HOUR_HEIGHT }}
            aria-hidden="true"
          />
        )}
    </div>
  );
}

function AllDayChip({
  occurrence,
  color,
  selectEnabled,
  onSelectEvent,
}: {
  occurrence: Occurrence;
  color: string;
  selectEnabled: boolean;
  onSelectEvent: (event: Event) => void;
}) {
  return (
    <button
      type="button"
      className="calendar-chip"
      style={
        {
          "--c": color,
          "--cbg": withAlpha(color, 0.16),
        } as CSSProperties
      }
      title={
        selectEnabled
          ? occurrence.event.title
          : occurrence.event.title + " — " + SELECT_UNAVAILABLE
      }
      disabled={!selectEnabled}
      onClick={() => onSelectEvent(occurrence.event)}
    >
      <span className="label">{occurrence.event.title}</span>
    </button>
  );
}

const CREATE_UNAVAILABLE = "Event creation arrives with the calendar forms update";
const SELECT_UNAVAILABLE = "Event selection arrives with the calendar forms update";

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function dow(day: Date): string {
  return DOW[day.getDay()];
}
