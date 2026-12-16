// @vitest-environment jsdom
import React from "react";
import { chooseCalendarOption } from "../helpers/calendar-select";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../../src/client/api";
import {
  CalendarView,
  type CalendarViewConfig,
} from "../../src/components/calendar/CalendarView";
import { AgendaView } from "../../src/components/calendar/AgendaView";
import { DayView } from "../../src/components/calendar/DayView";
import { MonthView } from "../../src/components/calendar/MonthView";
import { WeekView } from "../../src/components/calendar/WeekView";
import {
  addMonths,
  buildMonthGrid,
  calendarFetchRange,
  dayContains,
  dayKey,
  eventSpan,
  expandVisible,
  formatWallMinutes,
  layoutDay,
  startOfDay,
  startOfWeek,
  wallMinutes,
  type Occurrence,
} from "../../src/components/calendar/date";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";
import type {
  Calendar,
  Event,
  EventListOptions,
  Task,
} from "../../shared/types";
import { BUILTIN_EVENT_TYPES } from "../../shared/types";
import { expandEventRange } from "../../shared/calendar/recurrence";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/* ------------------------------- fixtures ------------------------------- */

const WORK: Calendar = {
  id: "c-work",
  name: "Work",
  color: "#6aa6ff",
  kind: "local",
  revision: 1,
  read_only: false,
  settings: { deadlinePosition: "end", deadlineMinutes: 30 },
};

function mkEvent(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  return {
    calendar_id: WORK.id,
    uid: "uid-" + overrides.id,
    description: "",
    location: "",
    starts_at: at(new Date(), 10),
    ends_at: at(new Date(), 11),
    all_day: false,
    timezone: "UTC",
    rrule: null,
    exdates: [],
    rdates: [],
    recurrence_id: null,
    status: "confirmed",
    type: "meeting",
    source: "local",
    etag: null,
    revision: 1,
    task_id: null,
    note_path: null,
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

function mkTask(id: string, title: string): Task {
  return {
    brief: "A brief.",
    status: "inbox",
    outcome: "",
    revision: 1,
    dueAt: null,
    dueAllDay: false,
    id,
    title,
  };
}

/** Absolute ISO instant for `day`'s local {hour, minute}. */
function at(day: Date, hour: number, minute = 0): string {
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    hour,
    minute,
  ).toISOString();
}

/** Tuesday 15 December 2026 — its month grid runs Mon 30 Nov to Sun 10 Jan. */
const ANCHOR = new Date(2026, 11, 15);
const CONFIG: CalendarViewConfig = { layout: "month", calendars: [WORK] };
const DAY = 86_400_000;

/* ----------------------------- date helpers ----------------------------- */

describe("calendar date helpers", () => {
  test("buildMonthGrid returns 42 cells anchored on Monday", () => {
    const grid = buildMonthGrid(ANCHOR);
    expect(grid).toHaveLength(42);
    expect(grid[0].getDay()).toBe(1); // Monday
    expect(grid[0].getMonth()).toBe(10); // 30 November 2026
    expect(grid[0].getDate()).toBe(30);
    expect(grid[41].getMonth()).toBe(0); // ends 10 January 2027
    expect(grid[41].getDate()).toBe(10);
  });

  test("calendarFetchRange covers the month grid, the agenda window and pads a day", () => {
    const range = calendarFetchRange(ANCHOR);
    const grid = buildMonthGrid(ANCHOR);
    expect(new Date(range.from).getTime()).toBeLessThanOrEqual(
      grid[0].getTime() - DAY,
    );
    expect(new Date(range.to).getTime()).toBeGreaterThanOrEqual(
      startOfDay(ANCHOR).getTime() + 30 * DAY,
    );
  });

  test("expandVisible keeps boundary and spanning events, drops the rest", () => {
    const range = {
      start: startOfDay(new Date(2026, 11, 8)),
      end: startOfDay(new Date(2026, 11, 9)),
    };
    const kept = mkEvent({
      id: "kept",
      title: "Inside",
      starts_at: at(new Date(2026, 11, 8), 23),
      ends_at: at(new Date(2026, 11, 9), 0, 30),
    });
    const outside = mkEvent({
      id: "outside",
      title: "Later",
      starts_at: at(new Date(2026, 11, 9), 1),
      ends_at: at(new Date(2026, 11, 9), 2),
    });
    const cancelled = mkEvent({
      id: "cancelled",
      title: "Cancelled",
      starts_at: "2026-12-08T10:00:00Z",
      ends_at: "2026-12-08T11:00:00Z",
      status: "cancelled",
    });
    const visible = expandVisible([cancelled, outside, kept], range);
    expect(visible).toHaveLength(1);
    expect(visible[0].event.id).toBe("kept");
  });

  test("addMonths clamps month-end days in both directions", () => {
    // Jan 31 + 1 month lands on Feb's last day, never rolls into March.
    expect(dayKey(addMonths(new Date(2027, 0, 31), 1))).toBe("2027-02-28");
    // Mar 31 - 1 month is Feb 28, still not March.
    expect(dayKey(addMonths(new Date(2026, 2, 31), -1))).toBe("2026-02-28");
    // A leap February takes the 29th.
    expect(dayKey(addMonths(new Date(2028, 0, 31), 1))).toBe("2028-02-29");
    // Unclamped months keep their day; crossing years keeps the step.
    expect(dayKey(addMonths(new Date(2026, 5, 15), 1))).toBe("2026-07-15");
    expect(dayKey(addMonths(new Date(2026, 0, 31), -1))).toBe("2025-12-31");
    expect(dayKey(addMonths(new Date(2026, 11, 13), 1))).toBe("2027-01-13");
  });

  test("the day boundary helper spans 23- and 25-hour local days", () => {
    const amsterdam = () => {
      vi.stubEnv("TZ", "Europe/Amsterdam");
      const dayStart = startOfDay(new Date(2026, 9, 25)); // EU fall-back day
      const occ = eventSpan(
        mkEvent({
          id: "late",
          title: "Nightly",
          starts_at: at(dayStart, 23, 30),
          ends_at: at(dayStart, 23, 45),
        }),
      ) as Occurrence;
      return dayContains(occ, dayStart);
    };
    expect(amsterdam()).toBe(true);
  });

  test("minute labels floor second-bearing instants (never 09:60)", () => {
    expect(formatWallMinutes(540)).toBe("09:00");
    expect(formatWallMinutes(600)).toBe("10:00");
    expect(formatWallMinutes(599.98)).toBe("09:59");
    // 09:59:45 — the re-review's concrete failure now labels 09:59.
    expect(
      formatWallMinutes(wallMinutes(new Date(2026, 11, 16, 9, 59, 45))),
    ).toBe("09:59");
    expect(
      formatWallMinutes(wallMinutes(new Date(2026, 11, 16, 10, 0, 30))),
    ).toBe("10:00");
  });

  test("a second-bearing event labels the visible window, never minute 60", () => {
    const tick = eventSpan(
      mkEvent({
        id: "tick",
        title: "Second tick",
        starts_at: new Date(2026, 11, 16, 9, 59, 45).toISOString(),
        ends_at: new Date(2026, 11, 16, 10, 0, 30).toISOString(),
      }),
    ) as Occurrence;
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 16)}
        occurrences={[tick]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const ev = container.querySelector(".calendar-ev") as HTMLElement;
    expect(ev.textContent).toContain("09:59–10:00");
  });

  test("layoutDay spreads overlapping timed events across lanes", () => {
    const at = (hour: number, minute = 0) =>
      new Date(2026, 11, 16, hour, minute);
    const entries: Occurrence[] = [
      {
        event: mkEvent({ id: "e1", title: "One" }),
        start: at(10),
        end: at(11),
      },
      {
        event: mkEvent({ id: "e2", title: "Two" }),
        start: at(10, 30),
        end: at(11, 30),
      },
      {
        event: mkEvent({ id: "e3", title: "Three" }),
        start: at(11),
        end: at(12),
      },
    ];
    const placed = layoutDay(entries);
    expect(placed).toHaveLength(3);
    expect(placed[0].lane).toBe(0);
    expect(placed[1].lane).toBe(1);
    expect(placed[2].lane).toBe(0); // reuses the lane freed at 11:00
    expect(placed.every((entry) => entry.lanes === 2)).toBe(true);
  });
});

/* ------------------------------- month view ----------------------------- */

describe("MonthView", () => {
  test("renders 42 day cells starting on Monday", () => {
    const { container } = render(
      <MonthView
        anchor={ANCHOR}
        occurrences={[]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(container.querySelectorAll(".calendar-day")).toHaveLength(42);
    const headers = container.querySelectorAll(".calendar-weekdays span");
    expect(headers[0].textContent).toBe("Mon");
    expect(headers[6].textContent).toBe("Sun");
  });

  test("weeks stack as six single-column rows of seven cells", () => {
    const { container } = render(
      <MonthView
        anchor={ANCHOR}
        occurrences={[]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const grid = container.querySelector(".calendar-month-grid") as HTMLElement;
    // The outer grid's DIRECT children are the six week rows — jsdom has no
    // pixel metrics, so the rendered structure is the row-position contract.
    const rows = grid.querySelectorAll(":scope > .calendar-month-row");
    expect(rows).toHaveLength(6);
    rows.forEach((row) =>
      expect(row.querySelectorAll(":scope > .calendar-day")).toHaveLength(7),
    );
    // First row's first cell is the grid's Monday, 30 November.
    expect(
      (grid.querySelectorAll(".calendar-day")[0] as HTMLElement).getAttribute(
        "aria-label",
      ),
    ).toBe("2026-11-30");
  });

  test("the month stylesheet keeps one week column per row", () => {
    // jsdom gives import.meta.url an http scheme; resolve from the vitest
    // project root instead.
    const css = readFileSync(
      join(process.cwd(), "src/components/calendar/calendar.css"),
      "utf8",
    );
    const gridRule = css.match(
      /\.calendar-month-grid\s*{[^}]*}/,
    )?.[0] as string;
    expect(gridRule).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(gridRule).not.toContain("repeat(7");
    const rowRule = css.match(/\.calendar-month-row\s*{[^}]*}/)?.[0] as string;
    expect(rowRule).toContain("repeat(7");
  });

  test("an all-day multi-day event draws a chip on every covered day", () => {
    const trip = mkEvent({
      id: "trip",
      title: "Family trip",
      starts_at: "2026-12-11",
      ends_at: "2026-12-13",
      all_day: true,
    });
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={monthOccurrences([trip])}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Family trip")).toHaveLength(3);
  });

  test("a timed event crossing midnight lands on both days", () => {
    const night = mkEvent({
      id: "night",
      title: "Late train",
      starts_at: at(new Date(2026, 11, 16), 22),
      ends_at: at(new Date(2026, 11, 17), 2),
    });
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={monthOccurrences([night])}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(screen.getAllByText("Late train")).toHaveLength(2);
  });

  test("cells cap at three chips and fold the rest into +N more", () => {
    const four = [1, 2, 3, 4].map((index) =>
      mkEvent({
        id: "e" + index,
        title: "Event " + index,
        starts_at: at(new Date(2026, 11, 15), index),
        ends_at: at(new Date(2026, 11, 15), index, 30),
      }),
    );
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={monthOccurrences(four)}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const cell = screen.getByLabelText("2026-12-15");
    expect(cell.querySelectorAll(".calendar-chip")).toHaveLength(3);
    expect(within(cell).getByText("+1 more")).toBeTruthy();
  });

  test("dnum and plus buttons open the day view and draft on a cell", async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    const onCellCreate = vi.fn();
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={[]}
        colorOf={() => WORK.color}
        onOpenDay={onOpenDay}
        onCellCreate={onCellCreate}
        onSelectEvent={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "15 — open day view, 2026-12-15" }),
    );
    expect(onOpenDay).toHaveBeenCalledTimes(1);
    const day = onOpenDay.mock.calls[0][0] as Date;
    expect(dayKey(day)).toBe("2026-12-15");

    await user.click(
      screen.getByRole("button", { name: "New event on 2026-12-14" }),
    );
    expect(onCellCreate).toHaveBeenCalledTimes(1);
    expect(dayKey(onCellCreate.mock.calls[0][0] as Date)).toBe("2026-12-14");
  });

  test("an empty cell body creates at 09:00; a populated one drills in", async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    const onCellCreate = vi.fn();
    const chipDay = mkEvent({
      id: "chipday",
      title: "Chip day",
      starts_at: at(new Date(2026, 11, 16), 9),
      ends_at: at(new Date(2026, 11, 16), 10),
    });
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={monthOccurrences([chipDay])}
        colorOf={() => WORK.color}
        onOpenDay={onOpenDay}
        onCellCreate={onCellCreate}
        onSelectEvent={vi.fn()}
      />,
    );
    // Plan line 114: an empty cell click creates an event at 09:00.
    await user.click(screen.getByLabelText("2026-12-15"));
    expect(onCellCreate).toHaveBeenCalledTimes(1);
    expect(dayKey(onCellCreate.mock.calls[0][0] as Date)).toBe("2026-12-15");
    expect(onOpenDay).not.toHaveBeenCalled();
    // A cell holding events drills into the Day view instead.
    await user.click(screen.getByLabelText("2026-12-16"));
    expect(onOpenDay).toHaveBeenCalledTimes(1);
    expect(dayKey(onOpenDay.mock.calls[0][0] as Date)).toBe("2026-12-16");
    expect(onCellCreate).toHaveBeenCalledTimes(1);
  });

  test("unwired creation leaves the empty cell inert and the plus disabled", async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    render(
      <MonthView
        anchor={ANCHOR}
        occurrences={[]}
        createEnabled={false}
        colorOf={() => WORK.color}
        onOpenDay={onOpenDay}
        onCellCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(
      (
        screen.getByRole("button", {
          name: "New event on 2026-12-15",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await user.click(screen.getByLabelText("2026-12-15"));
    expect(onOpenDay).not.toHaveBeenCalled();
  });
});

/* --------------------------- week and day views ------------------------- */

describe("WeekView and DayView", () => {
  // Monday 14 December 2026 — the week holding the fixture events.
  const weekStart = new Date(2026, 11, 14);
  const timed = mkEvent({
    id: "standup",
    title: "Standup",
    starts_at: at(new Date(2026, 11, 16), 9, 30),
    ends_at: at(new Date(2026, 11, 16), 10),
  });
  const allDay = mkEvent({
    id: "trip",
    title: "Family trip",
    starts_at: "2026-12-14",
    ends_at: "2026-12-16",
    all_day: true,
  });
  /** The renderer's entry type: one event with its derived display span. */
  function occ(event: Event): Occurrence {
    return eventSpan(event) as Occurrence;
  }

  test("all-day events sit in the all-day row, timed ones in the columns", () => {
    const { container } = render(
      <WeekView
        start={weekStart}
        occurrences={[occ(timed), occ(allDay)]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const allday = container.querySelector(".calendar-allday") as HTMLElement;
    expect(within(allday).getAllByText("Family trip")).toHaveLength(3);
    expect(within(allday).queryByText("Standup")).toBeNull();
    const ev = container.querySelector(".calendar-ev") as HTMLElement;
    expect(ev.textContent).toContain("Standup");
    // The working window 07:00–22:00 is 15 labeled hours.
    expect(container.querySelectorAll(".hour-label")).toHaveLength(15);
    expect(
      (container.querySelector(".hour-label") as HTMLElement).textContent,
    ).toBe("07:00");
  });

  test("hourly occurrences of one series have separate positions and click targets", async () => {
    const day = new Date(2026, 11, 16);
    const rows = [9, 10, 11].map((hour) =>
      mkEvent({
        id: "series",
        title: "Hourly",
        rrule: "FREQ=HOURLY;COUNT=3",
        starts_at: at(day, hour, 0),
        ends_at: at(day, hour, 30),
        recurrence_id: at(day, hour, 0),
      }),
    );
    const onSelectEvent = vi.fn();
    const { container } = render(
      <DayView
        day={day}
        occurrences={rows.map((row) => occ(row))}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={onSelectEvent}
      />,
    );
    const buttons = [
      ...container.querySelectorAll<HTMLElement>(".calendar-ev"),
    ];
    expect(new Set(buttons.map((button) => button.style.top)).size).toBe(3);
    await userEvent.click(buttons[1]);
    expect(onSelectEvent).toHaveBeenCalledWith(rows[1]);
  });

  test("overlapping timed events occupy separate lanes in one column", () => {
    const later = mkEvent({
      id: "review",
      title: "Review",
      starts_at: at(new Date(2026, 11, 16), 9, 45),
      ends_at: at(new Date(2026, 11, 16), 10, 45),
    });
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 16)}
        occurrences={[occ(timed), occ(later)]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const lanes = [
      ...container.querySelectorAll(".calendar-ev[data-lane]"),
    ].map((node) => node.getAttribute("data-lane"));
    expect(lanes).toContain("0");
    expect(lanes).toContain("1");
  });

  test("slot buttons create drafts and every control is labeled", async () => {
    const user = userEvent.setup();
    const onSlotCreate = vi.fn();
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 16)}
        occurrences={[occ(timed)]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={onSlotCreate}
        onSelectEvent={vi.fn()}
      />,
    );
    await user.click(
      screen.getByRole("button", { name: "New event 2026-12-16 09:00" }),
    );
    expect(onSlotCreate).toHaveBeenCalledTimes(1);
    const [day, hour] = onSlotCreate.mock.calls[0];
    expect(dayKey(day)).toBe("2026-12-16");
    expect(hour).toBe(9);

    // Keyboard accessibility: every interactive control is a real button
    // carrying a non-empty accessible name.
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      const name = (
        button.getAttribute("aria-label") ??
        (button.getAttribute("title") ?? "") + (button.textContent ?? "")
      ).trim();
      expect(name.length).toBeGreaterThan(0);
    }
  });

  test("a timed event outside the working window stays off the columns", () => {
    const late = mkEvent({
      id: "late",
      title: "Nightly",
      starts_at: at(new Date(2026, 11, 16), 23),
      ends_at: at(new Date(2026, 11, 16), 23, 59),
    });
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 16)}
        occurrences={[occ(late)]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(container.querySelector(".calendar-ev")).toBeNull();
    expect(container.textContent).not.toContain("Nightly");
  });

  test("the day drill-in shows every all-day event of the day", async () => {
    const events = [1, 2, 3].map((index) =>
      mkEvent({
        id: "all-" + index,
        title: "All day " + index,
        starts_at: "2026-12-16",
        ends_at: "2026-12-16",
        all_day: true,
      }),
    );
    const three = events.map((event) => eventSpan(event) as Occurrence);
    const onSelectEvent = vi.fn();
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 16)}
        occurrences={three}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={onSelectEvent}
      />,
    );
    // The single-column Day view is the "+N more" target: nothing may stay
    // hidden after drilling in.
    for (const index of [1, 2, 3])
      expect(screen.getByText("All day " + index)).toBeTruthy();
    expect(
      (container.querySelector(".calendar-allday") as HTMLElement).textContent,
    ).not.toContain("more");
    // M1: the revealed third chip is actually selectable, handing back the
    // exact server event object the renderer received.
    const user = userEvent.setup();
    await user.click(screen.getByText("All day 3"));
    expect(onSelectEvent).toHaveBeenCalledTimes(1);
    expect(onSelectEvent.mock.calls[0][0]).toBe(events[2]);
  });

  test("the week all-day row keeps its two-chip overflow affordance", async () => {
    const user = userEvent.setup();
    const onOpenDay = vi.fn();
    const three = ["2026-12-16", "2026-12-16", "2026-12-16"].map(
      (day, index) =>
        eventSpan(
          mkEvent({
            id: "all-" + index,
            title: "All day " + index,
            starts_at: day,
            ends_at: day,
            all_day: true,
          }),
        ) as Occurrence,
    );
    const { container } = render(
      <WeekView
        start={new Date(2026, 11, 14)}
        occurrences={three}
        colorOf={() => WORK.color}
        onOpenDay={onOpenDay}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const allday = container.querySelector(".calendar-allday") as HTMLElement;
    // Two-chip row: ids 0 and 1 visible, the fold hides the third.
    expect(within(allday).getByText("All day 0")).toBeTruthy();
    expect(within(allday).getByText("All day 1")).toBeTruthy();
    expect(within(allday).queryByText("All day 2")).toBeNull();
    const more = within(allday).getByText("+1 more");
    // The overflow opens the Day view, where the same day shows everything.
    await user.click(more);
    expect(onOpenDay).toHaveBeenCalledTimes(1);
    expect(dayKey(onOpenDay.mock.calls[0][0] as Date)).toBe("2026-12-16");
  });

  test("the repeated hour keeps a positive interval visible with its actual local times", () => {
    vi.stubEnv("TZ", "America/New_York");
    const meeting = mkEvent({
      id: "fold",
      title: "Repeated hour",
      starts_at: "2026-11-01T01:45:00-04:00",
      ends_at: "2026-11-01T01:15:00-05:00",
    });
    const { container } = render(
      <DayView
        day={new Date(2026, 10, 1)}
        hours={{ start: 0, end: 4 }}
        occurrences={[occ(meeting)]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const chip = container.querySelector<HTMLElement>(".calendar-ev");
    expect(chip?.textContent).toContain("01:45–01:15");
    expect(chip?.style.height).toBe("20px");
  });

  test("grid placement stays on the wall clock through DST changes", () => {
    // Amsterdam: the changeover day's 09:00 carries +02. jsdom has no
    // offsets, so run these probes in Amsterdam time.
    vi.stubEnv("TZ", "Europe/Amsterdam");
    // Guard: without the stub this token reads 09:00Z, and the assertions
    // below would stop covering the spring-forward wall clock.
    expect(new Date(2026, 2, 29, 9, 0).toISOString()).toBe(
      "2026-03-29T07:00:00.000Z",
    );
    const spring = eventSpan(
      mkEvent({
        id: "spring",
        title: "Spring",
        starts_at: at(new Date(2026, 2, 29), 9),
        ends_at: at(new Date(2026, 2, 29), 10),
      }),
    ) as Occurrence;
    const { container } = render(
      <DayView
        day={new Date(2026, 2, 29)}
        occurrences={[spring]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const ev = container.querySelector(".calendar-ev") as HTMLElement;
    // 09:00 on the ruler: (540 - 420) / 60 * 44 = 88px, one 44px row high.
    expect(ev.style.top).toBe("88px");
    expect(ev.style.height).toBe("42px");
    expect(ev.textContent).toContain("09:00–10:00");
  });

  test("a cross-midnight span clips into the next column at its visible hours", () => {
    const night = eventSpan(
      mkEvent({
        id: "night",
        title: "Late train",
        starts_at: at(new Date(2026, 11, 16), 23, 30),
        ends_at: at(new Date(2026, 11, 17), 9),
      }),
    ) as Occurrence;
    const { container } = render(
      <DayView
        day={new Date(2026, 11, 17)}
        occurrences={[night]}
        colorOf={() => WORK.color}
        onOpenDay={vi.fn()}
        onSlotCreate={vi.fn()}
        onSelectEvent={vi.fn()}
      />,
    );
    const ev = container.querySelector(".calendar-ev") as HTMLElement;
    // Visible portion on day 2: 07:00–09:00 → top 0, 2 rows minus padding.
    expect(ev.style.top).toBe("0px");
    expect(ev.style.height).toBe("86px");
    expect(ev.textContent).toContain("07:00–09:00");
  });
});

/* ------------------------------- agenda view ---------------------------- */

describe("AgendaView", () => {
  test("groups by day with calendar, type and linked task", () => {
    const linked = mkEvent({
      id: "review",
      title: "Calendar design review",
      task_id: "t1",
      location: "Studio",
    });
    render(
      <AgendaView
        range={{
          start: startOfDay(new Date(2026, 11, 13)),
          end: startOfDay(new Date(2027, 0, 12)),
        }}
        occurrences={[eventSpan(linked) as Occurrence]}
        tasks={[mkTask("t1", "Calendar spec: import + views")]}
        calendarOf={() => ({ name: WORK.name, color: WORK.color })}
        onSelectEvent={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", {
      name: /Calendar design review/,
    });
    expect(row.textContent).toContain("Work");
    expect(row.textContent).toContain("meeting");
    expect(row.textContent).toContain("Studio");
    expect(row.textContent).toContain("Calendar spec: import + views");
  });

  test("an empty window shows the nothing-scheduled state", () => {
    render(
      <AgendaView
        range={{
          start: startOfDay(new Date(2026, 11, 13)),
          end: startOfDay(new Date(2027, 0, 12)),
        }}
        occurrences={[]}
        tasks={[]}
        calendarOf={() => null}
        onSelectEvent={vi.fn()}
      />,
    );
    expect(screen.getByText("Nothing scheduled")).toBeTruthy();
  });
});

/* ------------------------------ calendar view --------------------------- */

describe("CalendarView", () => {
  test("an empty calendar offers import and create", async () => {
    const user = userEvent.setup();
    const onCreateEvent = vi.fn();
    const onImport = vi.fn();
    render(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={CONFIG}
        events={[]}
        tasks={[]}
        onCreateEvent={onCreateEvent}
        onImport={onImport}
        onAnchorChange={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Import a calendar" }));
    expect(onImport).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Create an event" }));
    expect(onCreateEvent).toHaveBeenCalledTimes(1);
    const draft = onCreateEvent.mock.calls[0][0];
    expect(new Date(draft.startsAt).getHours()).toBe(9);
    expect(new Date(draft.startsAt).getMonth()).toBe(11);
  });

  test("unwired seams render disabled with a visible reason", () => {
    render(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={CONFIG}
        events={[]}
        tasks={[]}
        onAnchorChange={vi.fn()}
      />,
    );
    // Honest-control rule: unavailable actions are disabled AND explain
    // themselves, they never look live and do nothing.
    expect(screen.getByTestId("calendar-seam-hint").textContent).toContain(
      "calendar forms update",
    );
    expect(
      (
        screen.getByRole("button", {
          name: "Import a calendar",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Create an event",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  test("supplied handlers receive keyboard reachability, identity and payload", async () => {
    const user = userEvent.setup();
    const onSelectEvent = vi.fn();
    const onCreateEvent = vi.fn();
    const onImport = vi.fn();
    const standup = mkEvent({ id: "standup", title: "Standup" });
    render(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={CONFIG}
        events={[standup]}
        tasks={[]}
        onSelectEvent={onSelectEvent}
        onCreateEvent={onCreateEvent}
        onImport={onImport}
        onAnchorChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("calendar-seam-hint")).toBeNull();
    // Keyboard: the month create affordance activates from Enter.
    const plus = screen.getByRole("button", {
      name: "New event on 2026-12-16",
    });
    plus.focus();
    await user.keyboard("{Enter}");
    expect(onCreateEvent).toHaveBeenCalledTimes(1);
    const draft = onCreateEvent.mock.calls[0][0];
    expect(new Date(draft.startsAt).getDate()).toBe(16);
    expect(new Date(draft.startsAt).getHours()).toBe(9);
    // Selection hands back the exact server event object.
    await user.click(screen.getByRole("button", { name: /Standup/ }));
    expect(onSelectEvent).toHaveBeenCalledTimes(1);
    expect(onSelectEvent.mock.calls[0][0]).toBe(standup);
  });

  test("the today mark and now line advance on the shared minute tick", () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "Date"],
      now: new Date(2026, 11, 15, 10, 0, 0),
    });
    const { container } = render(
      <CalendarView
        anchor={new Date(2026, 11, 15)}
        viewConfig={{ ...CONFIG, layout: "day" }}
        events={
          [
            mkEvent({
              id: "standup",
              title: "Standup",
              starts_at: at(new Date(2026, 11, 15), 9, 30),
              ends_at: at(new Date(2026, 11, 15), 10),
            }),
          ] as Event[]
        }
        tasks={[]}
        onAnchorChange={vi.fn()}
      />,
    );
    const line = () =>
      container.querySelector(".calendar-nowline") as HTMLElement | null;
    // 10:00 sits (600 - 420) / 60 * 44 = 132px below the window top.
    expect(line()?.style.top).toBe("132px");
    // One controlled hour on the clock moves the marker without input.
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(line()?.style.top).toBe("176px"); // 11:00
  });

  test("layout buttons report config changes; month opens the day view", async () => {
    const user = userEvent.setup();
    const onConfigChange = vi.fn();
    const onAnchorChange = vi.fn();
    render(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={CONFIG}
        events={[mkEvent({ id: "standup", title: "Standup" })]}
        tasks={[]}
        onAnchorChange={onAnchorChange}
        onConfigChange={onConfigChange}
      />,
    );
    await user.click(
      within(screen.getByRole("group", { name: "Calendar layout" })).getByRole(
        "button",
        { name: "Week" },
      ),
    );
    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ layout: "week" }),
    );

    await user.click(
      screen.getByRole("button", { name: "14 — open day view, 2026-12-14" }),
    );
    expect(onConfigChange).toHaveBeenCalledWith(
      expect.objectContaining({ layout: "day" }),
    );
    expect(onAnchorChange).toHaveBeenCalledTimes(1);
  });

  test("renders each layout: week gutter, agenda group, day column", () => {
    const standup = mkEvent({
      id: "standup",
      title: "Standup",
      starts_at: at(new Date(2026, 11, 16), 9, 30),
      ends_at: at(new Date(2026, 11, 16), 10),
    });
    const { rerender, container } = render(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={{ ...CONFIG, layout: "week" }}
        events={[standup]}
        tasks={[]}
        onAnchorChange={vi.fn()}
      />,
    );
    expect(screen.getByText("All day")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();

    rerender(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={{ ...CONFIG, layout: "agenda" }}
        events={[standup]}
        tasks={[]}
        onAnchorChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Standup/ })).toBeTruthy();

    rerender(
      <CalendarView
        anchor={ANCHOR}
        viewConfig={{ ...CONFIG, layout: "day" }}
        events={[
          mkEvent({
            id: "standup",
            title: "Standup",
            starts_at: at(new Date(2026, 11, 15), 9, 30),
            ends_at: at(new Date(2026, 11, 15), 10),
          }),
        ]}
        tasks={[]}
        onAnchorChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(container.querySelector(".calendar-allday")).toBeTruthy();
    expect(container.querySelector(".calendar-hours")).toBeTruthy();
  });
});

/* -------------------------- TaskBoard integration ----------------------- */

describe("TaskBoard calendar view", () => {
  test("the placeholder is replaced by the wired calendar surface", async () => {
    const user = userEvent.setup();
    const today = startOfDay(new Date());
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({ id: "standup", title: "Standup" }),
    ]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    render(<TaskBoard view="calendar" />);
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByTestId("calendar-placeholder")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Calendar" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Calendar layout" })).toBeTruthy();
    // Task 5 wired the editor seam and Task 6 wired the import seam, so no
    // seam hint remains (the "Import a calendar" CTA itself lives in the
    // empty state, covered by the import UI suite).
    expect(screen.queryByTestId("calendar-seam-hint")).toBeNull();
    const create = screen.getByRole("button", {
      name: `New event on ${dayKey(today)}`,
    }) as HTMLButtonElement;
    expect(create.disabled).toBe(false);
    await user.click(create);
    const editor = await screen.findByTestId("event-editor");
    expect(editor.getAttribute("aria-label")).toBe("New event");
    // The Task 5 template chips belong to NEW events only.
    expect(screen.getByTestId("event-templates")).toBeTruthy();
    expect(screen.getByTestId("event-template-deep-work")).toBeTruthy();
    // The type selector defaults to the documented `meeting` vocabulary.
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).value,
    ).toBe("meeting");

    // An existing event edits: same editor, no template chips.
    await user.click(screen.getByTestId("event-editor-cancel"));
    expect(screen.queryByTestId("event-editor")).toBeNull();
    await user.click(screen.getByText("Standup"));
    const editView = await screen.findByTestId("event-editor");
    expect(editView.getAttribute("aria-label")).toBe("Edit event");
    expect(screen.queryByTestId("event-templates")).toBeNull();
  });

  test("the editor draft survives navigation, failed fetches and board switches", async () => {
    const user = userEvent.setup();
    const today = startOfDay(new Date());
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    const listEvents = vi
      .spyOn(api, "listEvents")
      .mockResolvedValue([mkEvent({ id: "standup", title: "Standup" })]);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");

    await user.click(
      screen.getByRole("button", { name: `New event on ${dayKey(today)}` }),
    );
    await screen.findByTestId("event-editor");
    await user.type(screen.getByTestId("event-editor-title"), "Evening sync");
    await user.type(
      screen.getByTestId("event-editor-notes"),
      "Keep the draft warm",
    );
    await chooseCalendarOption(user, "event-editor-type", /Deep work/);

    // A fetched range change (period navigation) never unmounts the editor:
    // the loading paragraph replaces the grids only.
    await user.click(screen.getByRole("button", { name: "Next period" }));
    await waitFor(() =>
      expect(
        (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
      ).toBe("Evening sync"),
    );
    expect(
      (screen.getByTestId("event-editor-notes") as HTMLTextAreaElement).value,
    ).toBe("Keep the draft warm");
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).value,
    ).toBe("deep-work");

    // A failed range fetch keeps the draft; the retry path restores the
    // calendar beside the still-mounted editor.
    listEvents.mockRejectedValueOnce(
      new Error("The range could not be loaded."),
    );
    await user.click(screen.getByRole("button", { name: "Previous period" }));
    await screen.findByTestId("calendar-error");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Evening sync");
    await user.click(screen.getByRole("button", { name: "Retry calendar" }));
    await screen.findByTestId("calendar-view");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Evening sync");

    // Switching to the Board and back keeps the editor mounted with its
    // values; the draft is never silently dropped by a view change.
    await user.click(screen.getByRole("button", { name: "Board" }));
    expect(await screen.findByTestId("event-editor")).toBeTruthy();
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Evening sync");
    await user.click(screen.getByRole("button", { name: "Calendar" }));
    await screen.findByTestId("calendar-view");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Evening sync");
    expect(
      (screen.getByTestId("event-editor-notes") as HTMLTextAreaElement).value,
    ).toBe("Keep the draft warm");
  });

  test("a failed type refresh keeps every last-good row available and retry recovers", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    // One Standup inside EVERY requested range, so an event chip is always
    // selectable regardless of the visible period.
    vi.spyOn(api, "listEvents").mockImplementation(
      async (options?: EventListOptions) => {
        // One Standup inside EVERY requested range (range start + 3 days), so
        // an event chip is always selectable regardless of the visible period.
        const start = options?.from
          ? new Date(Date.parse(options.from))
          : new Date();
        start.setDate(start.getDate() + 3);
        const base = mkEvent({ id: "standup", title: "Standup" });
        base.starts_at = start.toISOString();
        base.ends_at = new Date(start.getTime() + 3600_000).toISOString();
        return [base];
      },
    );
    // Bundled load succeeds; the reload after period navigation fails; the
    // manager's Retry lands. Last-good rows must survive the failure.
    const listEventTypes = vi
      .spyOn(api, "listEventTypes")
      .mockResolvedValueOnce(BUILTIN_EVENT_TYPES)
      .mockRejectedValueOnce(new Error("Event types could not be loaded."))
      .mockResolvedValueOnce(BUILTIN_EVENT_TYPES);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    expect(listEventTypes).toHaveBeenCalledTimes(1);

    // The successful refresh: the manager lists rows with no error.
    await user.click(screen.getByTestId("calendar-types-toggle"));
    const firstPanel = await screen.findByTestId("type-panel");
    expect(
      within(firstPanel).getByTestId("event-type-row-meeting"),
    ).toBeTruthy();
    expect(screen.queryByTestId("event-types-error")).toBeNull();
    await user.click(screen.getByTestId("calendar-types-toggle"));

    // A period navigation refreshes the vocabulary and FAILS: the surface
    // notice appears and the LAST-GOOD rows are kept in the owner state.
    await user.click(screen.getByRole("button", { name: "Next period" }));
    await screen.findByTestId("calendar-view");
    await screen.findByTestId("calendar-types-hint");
    expect(listEventTypes).toHaveBeenCalledTimes(2);

    // The builder renders its error ADDITIVELY: the checkboxes of the
    // still-valid last-good rows stay visible beside it.
    await user.click(screen.getByTestId("calendar-views-toggle"));
    const builder = await screen.findByTestId("view-builder");
    expect(
      within(builder).getByText(
        "Event types could not be loaded; existing type filters still apply. Retry from the Event types panel.",
      ),
    ).toBeTruthy();
    for (const row of BUILTIN_EVENT_TYPES)
      expect(within(builder).getByTestId(`view-type-${row.id}`)).toBeTruthy();

    // The editor's selector still finds the last-good rows too.
    await user.click(screen.getByTestId("calendar-views-toggle")); // close builder
    await user.click(screen.getByText("Standup"));
    const editor = await screen.findByTestId("event-editor");
    expect(editor.getAttribute("aria-label")).toBe("Edit event");
    const select = within(editor).getByTestId(
      "event-editor-type",
    ) as HTMLButtonElement;
    await user.click(select);
    expect(
      await screen.findByRole("option", { name: /Deep work/ }),
    ).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(document.body.style.pointerEvents).not.toBe("none"),
    );
    expect(select.value).toBe("meeting");

    // The manager shows the failure AND all rows; Retry recovers.
    await user.click(screen.getByTestId("event-editor-cancel"));
    await user.click(screen.getByTestId("calendar-types-toggle"));
    const failedPanel = await screen.findByTestId("type-panel");
    await screen.findByTestId("event-types-error");
    for (const row of BUILTIN_EVENT_TYPES)
      expect(
        within(failedPanel).getByTestId(`event-type-row-${row.id}`),
      ).toBeTruthy();
    await user.click(within(failedPanel).getByTestId("event-types-retry"));
    await waitFor(() =>
      expect(screen.queryByTestId("event-types-error")).toBeNull(),
    );
    expect(
      within(failedPanel).getByTestId("event-type-row-meeting"),
    ).toBeTruthy();
    expect(listEventTypes).toHaveBeenCalledTimes(3);
  });

  test("selecting a later expanded occurrence opens the series scope, never the master PATCH", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    /** The stored master: Tuesdays 09:00, first on 2026-12-01. */
    const master: Event = mkEvent({
      id: "e-series",
      title: "Weekly review",
      rrule: "FREQ=WEEKLY;BYDAY=TU",
      starts_at: new Date(2026, 11, 1, 9).toISOString(),
      ends_at: new Date(2026, 11, 1, 10).toISOString(),
    });
    const frozenMaster = JSON.parse(JSON.stringify(master));
    let lastListing: Event[] = [];
    const listEvents = vi.spyOn(api, "listEvents").mockImplementation(
      async (options?: EventListOptions) =>
        (lastListing = expandEventRange(
          [master],
          {
            from: options?.from ? Date.parse(options.from) : null,
            to: options?.to ? Date.parse(options.to) : null,
          },
          () => true,
        )),
    );
    const updateEvent = vi.spyOn(api, "updateEvent");
    const createEvent = vi.spyOn(api, "createEvent");
    const deleteEvent = vi.spyOn(api, "deleteEvent");
    const createException = vi
      .spyOn(api, "createException")
      .mockResolvedValue({ ...master, title: "Moved review" });
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    // The ranged listing returned real expanded occurrences (not a master
    // row), frozen here to compare byte-for-byte after the attempt.
    expect(lastListing.length).toBeGreaterThan(1);
    expect(lastListing.some((row) => row.starts_at !== master.starts_at)).toBe(
      true,
    );
    const frozenListing = JSON.stringify(lastListing);

    // The month grid shows the sequence; the SECOND chip chronologically is
    // a later occurrence (the first is the master's own start).
    const chips = screen.getAllByText("Weekly review");
    expect(chips.length).toBeGreaterThan(1);
    await user.click(chips[1]);
    // The series editor (Task 8): the scope dialog replaces the plain save,
    // so the ordinary PATCH is unreachable without an explicit scope choice.
    await screen.findByTestId("event-editor-series");
    expect(screen.queryByTestId("event-editor-save")).toBeNull();

    expect(updateEvent).not.toHaveBeenCalled();
    expect(createEvent).not.toHaveBeenCalled();
    expect(deleteEvent).not.toHaveBeenCalled();
    // "This event" is the exception route — never a PATCH on the projection.
    await user.click(screen.getByTestId("series-scope-this"));
    await user.click(screen.getByTestId("event-editor-series-save"));
    await waitFor(() => expect(createException).toHaveBeenCalledTimes(1));
    const written = createException.mock.calls[0][1];
    expect(written.title).toBe("Weekly review");
    expect(Object.keys(written)).toContain("occurrence");
    expect(updateEvent).not.toHaveBeenCalled();
    expect(createEvent).not.toHaveBeenCalled();
    expect(deleteEvent).not.toHaveBeenCalled();
    // Master row and the full expansion sequence unchanged, byte-for-byte.
    expect(JSON.parse(JSON.stringify(master))).toEqual(frozenMaster);
    expect(JSON.stringify(lastListing)).toBe(frozenListing);
  });

  test("a series projection opens with the fetched master as the rule anchor", async () => {
    const user = userEvent.setup();
    const now = startOfDay(new Date());
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    /** The stored master: monthly on today's day, first occurrence today. */
    const master: Event = mkEvent({
      id: "e-series",
      title: "Monthly review",
      rrule: `FREQ=MONTHLY;BYMONTHDAY=${now.getDate()};COUNT=5`,
      starts_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        9,
      ).toISOString(),
      ends_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        10,
      ).toISOString(),
    });
    vi.spyOn(api, "listEvents").mockImplementation(
      async (options?: EventListOptions) => {
        return expandEventRange(
          [master],
          {
            from: options?.from ? Date.parse(options.from) : null,
            to: options?.to ? Date.parse(options.to) : null,
          },
          () => true,
        );
      },
    );
    const getEvent = vi.spyOn(api, "getEvent").mockResolvedValue(master);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    await user.click(screen.getAllByText("Monthly review")[0]);
    // The master fetch rides the projection open (Task 8 round 1): the
    // recurrence builder's rule context must be the stored master.
    await waitFor(() => expect(getEvent).toHaveBeenCalledWith("e-series"));
    expect(await screen.findByTestId("event-editor-series")).toBeTruthy();
  });

  test("a delayed master fetch blocks recurrence editing, then an untouched all save sends no rule", async () => {
    const user = userEvent.setup();
    const now = startOfDay(new Date());
    const tomorrowKey = dayKey(new Date(now.getTime() + 86_400_000));
    const tomorrow = `${tomorrowKey}T09:00:00Z`;
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    /** Implicit yearly on the master's own day, one off-pattern addition. */
    const master: Event = mkEvent({
      id: "e-year",
      title: "Yearly kick-off",
      rrule: "FREQ=YEARLY;COUNT=3",
      rdates: [tomorrow],
      starts_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        9,
      ).toISOString(),
      ends_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        10,
      ).toISOString(),
    });
    /** The addition's projection: one day off the rule's own date. */
    const addition: Event = mkEvent({
      ...master,
      starts_at: tomorrow,
      ends_at: `${tomorrowKey}T10:00:00Z`,
      recurrence_id: tomorrow,
    });
    vi.spyOn(api, "listEvents").mockImplementation(
      async (options?: EventListOptions) => [
        ...expandEventRange(
          [master],
          {
            from: options?.from ? Date.parse(options.from) : null,
            to: options?.to ? Date.parse(options.to) : null,
          },
          () => true,
        ),
        addition,
      ],
    );
    let resolve!: (row: Event) => void;
    const getEvent = vi.spyOn(api, "getEvent").mockImplementation(
      () =>
        new Promise<Event>((res) => {
          resolve = res;
        }),
    );
    const updateEvent = vi.spyOn(api, "updateEvent").mockResolvedValue(master);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    const memberRows = screen.getAllByText("Yearly kick-off");
    expect(memberRows.length).toBeGreaterThan(1);
    await user.click(memberRows[memberRows.length - 1]);
    expect(getEvent).toHaveBeenCalledWith("e-year");
    await screen.findByTestId("event-editor-series");
    await user.click(screen.getByTestId("series-scope-all"));
    // In flight: the honest note replaces the recurrence controls and the
    // save is blocked — the projection's date is never the rule anchor.
    expect(screen.getByTestId("event-editor-rec-loading")).toBeTruthy();
    const seriesSave = screen.getByTestId(
      "event-editor-series-save",
    ) as HTMLButtonElement;
    expect(seriesSave.disabled).toBe(true);
    // The master lands late: the builder re-seeds on the real anchor and
    // the save unlocks.
    resolve(master);
    await waitFor(() =>
      expect(screen.queryByTestId("event-editor-rec-loading")).toBeNull(),
    );
    await waitFor(() => expect(seriesSave.disabled).toBe(false));
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(seriesSave);
    await waitFor(() => expect(updateEvent).toHaveBeenCalledTimes(1));
    const written = updateEvent.mock.calls[0][1] as Record<string, unknown>;
    // Untouched recurrence: no rule rides the patch — the stored
    // `FREQ=YEARLY;COUNT=3` (and its off-pattern addition) is preserved.
    expect("rrule" in written).toBe(false);
  });

  test("a rejected master fetch leaves the rule raw-original; a title-only save sends no rule", async () => {
    const user = userEvent.setup();
    const now = startOfDay(new Date());
    const tomorrowKey = dayKey(new Date(now.getTime() + 86_400_000));
    const tomorrow = `${tomorrowKey}T09:00:00Z`;
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    const master: Event = mkEvent({
      id: "e-year",
      title: "Yearly kick-off",
      rrule: "FREQ=YEARLY;COUNT=3",
      rdates: [tomorrow],
      starts_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        9,
      ).toISOString(),
      ends_at: new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        10,
      ).toISOString(),
    });
    const addition: Event = mkEvent({
      ...master,
      starts_at: tomorrow,
      ends_at: `${tomorrowKey}T10:00:00Z`,
      recurrence_id: tomorrow,
    });
    vi.spyOn(api, "listEvents").mockImplementation(
      async (options?: EventListOptions) => [
        ...expandEventRange(
          [master],
          {
            from: options?.from ? Date.parse(options.from) : null,
            to: options?.to ? Date.parse(options.to) : null,
          },
          () => true,
        ),
        addition,
      ],
    );
    vi.spyOn(api, "getEvent").mockRejectedValueOnce(new Error("offline"));
    const updateEvent = vi.spyOn(api, "updateEvent").mockResolvedValue(master);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    const memberRows = screen.getAllByText("Yearly kick-off");
    expect(memberRows.length).toBeGreaterThan(1);
    await user.click(memberRows[memberRows.length - 1]);
    await screen.findByTestId("event-editor-series");
    // The recurrence area mounts under the "all" scope only.
    await user.click(screen.getByTestId("series-scope-all"));
    // Degraded: the raw field holds the ORIGINAL rule verbatim — no
    // BYMONTH/<off-pattern day> rewrite seeded from the projection.
    const raw = screen.getByTestId("event-editor-rec-raw") as HTMLInputElement;
    expect(raw.value).toBe("FREQ=YEARLY;COUNT=3");
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=YEARLY;COUNT=3",
    );
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    await waitFor(() => expect(updateEvent).toHaveBeenCalledTimes(1));
    const written = updateEvent.mock.calls[0][1] as Record<string, unknown>;
    expect("rrule" in written).toBe(false);
  });

  test("a pending switch never fetches a different master until discard", async () => {
    const user = userEvent.setup();
    const master = mkEvent({
      id: "series",
      title: "Series",
      rrule: "FREQ=WEEKLY",
    });
    const getEvent = vi.spyOn(api, "getEvent").mockResolvedValue(master);
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      { ...master, recurrence_id: master.starts_at },
    ]);
    render(<TaskBoard view="calendar" />);
    await screen.findByText("Series");
    await user.click(
      screen.getByRole("button", {
        name: `New event on ${dayKey(new Date())}`,
      }),
    );
    await user.type(await screen.findByTestId("event-editor-title"), "Draft");
    for (const action of ["Keep editing", "Discard draft"]) {
      await user.click(screen.getByText("Series"));
      const dialog = await screen.findByRole("alertdialog");
      expect(getEvent).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole("button", { name: action }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    }
    expect(getEvent).toHaveBeenCalledExactlyOnceWith(master.id);
  });

  test("switching events with a dirty draft asks before discarding", async () => {
    const user = userEvent.setup();
    const today = startOfDay(new Date());
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue(BUILTIN_EVENT_TYPES);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({ id: "standup", title: "Standup" }),
    ]);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    await user.click(
      screen.getByRole("button", { name: `New event on ${dayKey(today)}` }),
    );
    await screen.findByTestId("event-editor");
    await user.type(screen.getByTestId("event-editor-title"), "Evening sync");

    // Selecting a different event while the draft is dirty asks first.
    await user.click(screen.getByText("Standup"));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Discard the unsaved event draft?");
    await user.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // Kept: still the same draft, still dirty.
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Evening sync");
    expect(screen.getByTestId("event-editor-save").textContent).toBe(
      "Create event",
    );

    // Discarding swaps to the selected event's edit form.
    await user.click(screen.getByText("Standup"));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(
      within(confirm).getByRole("button", { name: "Discard draft" }),
    );
    const editor = await screen.findByTestId("event-editor");
    expect(editor.getAttribute("aria-label")).toBe("Edit event");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Standup");
    expect(screen.queryByTestId("event-templates")).toBeNull();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  test("the agenda groups fetched events with linked-task titles", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tasks").mockResolvedValue([
      mkTask("t1", "Calendar spec: import + views"),
    ]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({
        id: "review",
        title: "Calendar design review",
        task_id: "t1",
      }),
    ]);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    await user.click(
      within(screen.getByRole("group", { name: "Calendar layout" })).getByRole(
        "button",
        { name: "Agenda" },
      ),
    );
    expect(await screen.findByText("Calendar design review")).toBeTruthy();
    expect(screen.getByText("Calendar spec: import + views")).toBeTruthy();
    expect(document.querySelector(".calendar-agenda")).toBeTruthy();
  });

  test("overflow guards stay in place across layouts", async () => {
    const user = userEvent.setup();
    const today = startOfDay(new Date());
    const monday = startOfWeek(today);
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({ id: "standup", title: "Standup" }),
    ]);
    render(<TaskBoard view="calendar" />);
    const root = await screen.findByTestId("calendar-view");
    // The containment chain lives on the scoped wrapper classes; jsdom has
    // no layout, so the structural seams are the testable surface.
    expect(root.className).toContain("calendar-view");
    expect(document.querySelector(".calendar-month-grid")).toBeTruthy();

    await user.click(
      within(screen.getByRole("group", { name: "Calendar layout" })).getByRole(
        "button",
        { name: "Week" },
      ),
    );
    expect(
      screen.getByRole("button", {
        name: `New event ${dayKey(monday)} 07:00`,
      }),
    ).toBeTruthy();
    expect(document.querySelector(".calendar-week-scroll")).toBeTruthy();
    expect(document.querySelector(".calendar-hours")).toBeTruthy();

    await user.click(
      within(screen.getByRole("group", { name: "Calendar layout" })).getByRole(
        "button",
        { name: "Day" },
      ),
    );
    expect(
      screen.getByRole("button", {
        name: `New event ${dayKey(startOfDay(today))} 07:00`,
      }),
    ).toBeTruthy();
  });

  test("anchor changes show loading, never the old range as settled", async () => {
    let resolveFirst!: (events: Event[]) => void;
    let resolveSecond!: (events: Event[]) => void;
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    const listEvents = vi
      .spyOn(api, "listEvents")
      .mockImplementationOnce(
        () =>
          new Promise<Event[]>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Event[]>((resolve) => {
            resolveSecond = resolve;
          }),
      );
    const user = userEvent.setup();
    render(<TaskBoard view="calendar" />);
    expect(await screen.findByTestId("calendar-loading")).toBeTruthy();
    await act(async () => {
      resolveFirst([mkEvent({ id: "standup", title: "Standup" })]);
    });
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(listEvents).toHaveBeenCalledTimes(1);

    // Moving the anchor starts a new range: the stale data must not render
    // under the new heading while the new range is unqueried.
    await user.click(screen.getByRole("button", { name: "Next period" }));
    expect(await screen.findByTestId("calendar-loading")).toBeTruthy();
    expect(screen.queryByText("Standup")).toBeNull();
    await act(async () => {
      resolveSecond([]);
    });
    // The disjoint month settles genuinely empty, not as old data success.
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByText("Standup")).toBeNull();
    expect(screen.getByText("Nothing on the calendar yet")).toBeTruthy();
  });

  test("a failed range shows a retry path and never fakes loading or empty", async () => {
    let rejectFirst!: (reason: Error) => void;
    let resolveRetry!: (events: Event[]) => void;
    let resolveEmpty!: (events: Event[]) => void;
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK]);
    const listEvents = vi
      .spyOn(api, "listEvents")
      .mockImplementationOnce(
        () =>
          new Promise<Event[]>((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Event[]>((resolve) => {
            resolveRetry = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<Event[]>((resolve) => {
            resolveEmpty = resolve;
          }),
      );
    const user = userEvent.setup();
    render(<TaskBoard view="calendar" />);
    await act(async () => {
      rejectFirst(new Error("calendar unavailable"));
    });
    const notice = await screen.findByTestId("calendar-error");
    expect(notice.textContent).toContain("calendar unavailable");
    // A failed/unqueried range must not render the first-run empty state —
    // and once the request settled, it must stop claiming to load.
    expect(screen.queryByTestId("calendar-view")).toBeNull();
    expect(screen.queryByText("Nothing on the calendar yet")).toBeNull();
    expect(screen.queryByTestId("calendar-loading")).toBeNull();

    // Retry: while the request is pending, loading may show beside the
    // notice; a success clears the error and renders.
    await user.click(screen.getByRole("button", { name: "Retry calendar" }));
    expect(screen.getByTestId("calendar-error")).toBeTruthy();
    expect(screen.getByTestId("calendar-loading")).toBeTruthy();
    await act(async () => {
      resolveRetry([mkEvent({ id: "standup", title: "Standup" })]);
    });
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByTestId("calendar-error")).toBeNull();
    expect(screen.queryByTestId("calendar-loading")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();

    // A later range settles empty first (nav stays reachable): the old
    // month's data is not shown during the pending switch, and no stale
    // surface appears for a range with no accepted data.
    await user.click(screen.getByRole("button", { name: "Next period" }));
    expect(await screen.findByTestId("calendar-loading")).toBeTruthy();
    await act(async () => {
      resolveEmpty([]);
    });
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByText("Standup")).toBeNull();
    expect(screen.getByText("Nothing on the calendar yet")).toBeTruthy();
    expect(listEvents).toHaveBeenCalledTimes(3);

    // Going back re-keys the fetch to the accepted range; when that refresh
    // fails, the honest state is error + retry with NO stale surface, NO
    // fake loading, and no first-run empty state.
    let rejectBack!: (reason: Error) => void;
    listEvents.mockImplementationOnce(
      () =>
        new Promise<Event[]>((_, reject) => {
          rejectBack = reject;
        }),
    );
    await user.click(screen.getByRole("button", { name: "Previous period" }));
    await act(async () => {
      rejectBack(new Error("calendar unavailable again"));
    });
    expect(await screen.findByTestId("calendar-error")).toBeTruthy();
    expect(screen.queryByTestId("calendar-error")!.textContent).toContain(
      "calendar unavailable again",
    );
    expect(screen.queryByTestId("calendar-view")).toBeNull();
    expect(screen.queryByTestId("calendar-loading")).toBeNull();
    expect(screen.queryByText("Nothing on the calendar yet")).toBeNull();

    // Retry from there recovers the accepted range cleanly.
    let resolveRecovered!: (events: Event[]) => void;
    vi.spyOn(api, "listEvents").mockImplementationOnce(
      () =>
        new Promise<Event[]>((resolve) => {
          resolveRecovered = resolve;
        }),
    );
    await user.click(screen.getByRole("button", { name: "Retry calendar" }));
    await act(async () => {
      resolveRecovered([mkEvent({ id: "standup", title: "Standup" })]);
    });
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByTestId("calendar-error")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(listEvents).toHaveBeenCalledTimes(5);
  });
});

describe("calendar stylesheet", () => {
  const css = readFileSync(
    join(process.cwd(), "src/components/calendar/calendar.css"),
    "utf8",
  );

  test("keeps functional text at or above the 11px label floor", () => {
    const sizes = [...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((match) =>
      parseFloat(match[1]),
    );
    expect(sizes.length).toBeGreaterThan(5);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(11);
  });
});

/* ------------------------------- helpers -------------------------------- */

/** Occurrences the way CalendarView derives them for the anchor's month. */
function monthOccurrences(events: Event[]): Occurrence[] {
  const grid = buildMonthGrid(ANCHOR);
  return expandVisible(events, {
    start: grid[0],
    end: new Date(grid[0].getTime() + 42 * DAY),
  });
}
