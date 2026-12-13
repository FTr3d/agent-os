import type { CSSProperties } from "react";
import type { Event, Task } from "../../../shared/types";
import {
  FALLBACK_CALENDAR_COLOR,
  dayKey,
  formatTime,
  type Occurrence,
  type VisibleRange,
} from "./date";

const SELECT_UNAVAILABLE =
  "Event selection arrives with the calendar forms update";

/**
 * Agenda renderer (calendar plan Task 3): the next 30 days as one grouped
 * list — a date header per day, then rows carrying the calendar colour bar,
 * the event's type label (the types/glyph table is Task 5's data; until it
 * lands the row shows the stored `type` id verbatim), the calendar name, the
 * optional location and the linked task's title. No deadline rows, no client
 * computation — events render exactly as the server returns them.
 */

export function AgendaView({
  range,
  occurrences,
  tasks,
  calendarOf,
  selectEnabled = true,
  onSelectEvent,
}: {
  /** The 30-day window shown. */
  range: VisibleRange;
  occurrences: Occurrence[];
  tasks: Task[];
  calendarOf: (event: Event) => { name: string; color: string } | null;
  selectEnabled?: boolean;
  onSelectEvent: (event: Event) => void;
}) {
  const groups = new Map<string, Occurrence[]>();
  for (const occurrence of occurrences) {
    const key = dayKey(occurrence.start);
    const list = groups.get(key);
    if (list) list.push(occurrence);
    else groups.set(key, [occurrence]);
  }
  const keys = [...groups.keys()].sort();
  if (keys.length === 0) {
    return (
      <div className="calendar-agenda-empty">
        <strong>Nothing scheduled</strong>
        <span>No events in this range.</span>
      </div>
    );
  }
  return (
    <div className="calendar-agenda">
      {keys.map((key) => {
        const day = parseKey(key);
        const list = (groups.get(key) ?? []).slice().sort(byStart);
        return (
          <section key={key} aria-label={dayHeaderLabel(day, list)}>
            <h2>{dayHeader(day)}</h2>
            {list.map((occurrence) => (
              <AgendaRow
                key={occurrence.event.id}
                occurrence={occurrence}
                taskTitle={
                  occurrence.event.task_id
                    ? (tasks.find((task) => task.id === occurrence.event.task_id)
                        ?.title ?? null)
                    : null
                }
                color={
                  calendarOf(occurrence.event)?.color ??
                  FALLBACK_CALENDAR_COLOR
                }
                calendarName={calendarOf(occurrence.event)?.name ?? null}
                selectEnabled={selectEnabled}
                onSelectEvent={() => onSelectEvent(occurrence.event)}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function AgendaRow({
  occurrence,
  taskTitle,
  color,
  calendarName,
  selectEnabled,
  onSelectEvent,
}: {
  occurrence: Occurrence;
  taskTitle: string | null;
  color: string;
  calendarName: string | null;
  selectEnabled: boolean;
  onSelectEvent: () => void;
}) {
  const event = occurrence.event;
  return (
    <button
      type="button"
      className="calendar-arow"
      style={{ "--c": color } as CSSProperties}
      title={
        selectEnabled
          ? undefined
          : event.title + " — " + SELECT_UNAVAILABLE
      }
      disabled={!selectEnabled}
      onClick={onSelectEvent}
    >
      <span className="time">
        {event.all_day
          ? "All day"
          : `${formatTime(occurrence.start)}–${formatTime(occurrence.end)}`}
      </span>
      <span className="bar" aria-hidden="true" />
      <span className="body">
        <span className="ttl">
          <span className="calendar-type">{event.type}</span>
          {event.title}
        </span>
        <span className="meta">
          <span className="cal-name">{calendarName || "Calendar"}</span>
          {event.location && <span className="loc">{event.location}</span>}
          {taskTitle && <span className="linked-task">{taskTitle}</span>}
        </span>
      </span>
    </button>
  );
}

/* ------------------------------ formatting ------------------------------ */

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
const DOW = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function parseKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function dayHeader(day: Date): string {
  return `${DOW[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()].slice(0, 3)}`;
}

function dayHeaderLabel(day: Date, list: Occurrence[]): string {
  return `${dayHeader(day)} — ${list.length === 1 ? "1 event" : list.length + " events"}`;
}

function byStart(a: Occurrence, b: Occurrence): number {
  return (
    a.start.getTime() - b.start.getTime() ||
    a.end.getTime() - b.end.getTime() ||
    a.event.title.localeCompare(b.event.title)
  );
}
