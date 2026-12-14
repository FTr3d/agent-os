// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../src/api";
import { DeadlineBadge } from "../src/components/calendar/DeadlineBadge";
import { CalendarView } from "../src/components/calendar/CalendarView";
import { TaskBoard } from "../src/components/TaskBoard";
import type { Calendar, Event, EventType, Task } from "../shared/types";
import { BUILTIN_EVENT_TYPES, deadlineSystemCalendar } from "../shared/types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

const CALENDARS: Pick<
  Calendar,
  "id" | "name" | "color" | "kind" | "read_only"
>[] = [WORK, deadlineSystemCalendar()];

function mkEvent(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  return {
    calendar_id: WORK.id,
    uid: "uid-" + overrides.id,
    description: "",
    location: "",
    starts_at: "2026-12-15T10:00:00.000Z",
    ends_at: "2026-12-15T11:00:00.000Z",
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

/** A generated deadline row: the system calendar, the task's due as its date. */
function mkDeadlineRow(
  task: Task,
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  return {
    calendar_id: "deadlines",
    uid: "deadline:" + task.id,
    description: "",
    location: "",
    starts_at: task.dueAt ?? "2026-12-24",
    ends_at: task.dueAt ?? "2026-12-24",
    all_day: true,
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
    task_id: task.id,
    note_path: null,
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

function mkTask(overrides: Partial<Task> & Pick<Task, "id" | "title">): Task {
  return {
    brief: "A brief.",
    status: "inbox",
    outcome: "",
    revision: 1,
    dueAt: null,
    dueAllDay: false,
    ...overrides,
  };
}

/* -------------------------- screen-reader surface ------------------------ */

/**
 * Task 12: the calendar surface is keyboard and screen-reader land. These
 * suites mount the FULLY WIRED surface (`TaskBoard view="calendar"` with its
 * api mocked, exactly as the browser renders it) and assert what an
 * assistive name or a key press reaches — never geometry.
 */

function mockBundle(options: { events?: Event[]; tasks?: Task[] } = {}) {
  vi.spyOn(api, "tasks").mockResolvedValue(options.tasks ?? []);
  vi.spyOn(api, "listCalendars").mockResolvedValue(
    CALENDARS as unknown as Calendar[],
  );
  vi.spyOn(api, "listEvents").mockResolvedValue(options.events ?? []);
  vi.spyOn(api, "listEventTypes").mockResolvedValue(
    BUILTIN_EVENT_TYPES as unknown as EventType[],
  );
}

describe("Kanban view switch", () => {
  test("the switch is a named group whose selected view is pressed", async () => {
    mockBundle();
    render(<TaskBoard view="board" />);
    const group = screen.getByRole("group", { name: "Kanban view" });
    const buttons = group.querySelectorAll("button");
    expect([
      ...buttons,
    ].map((button) => button.textContent)).toEqual([
      "Board",
      "Calendar",
      "List",
    ]);
    expect(
      [...buttons].map((button) => button.getAttribute("aria-pressed")),
    ).toEqual(["true", "false", "false"]);
    // The pressed state follows the URL token the owning shell writes;
    // navigation.test and the browser pass cover that flip in context.
    expect(buttons[1].getAttribute("aria-pressed")).toBe("false");
  });
});

describe("calendar toolbar", () => {
  test("period and layout controls all carry accessible names and pressed state", async () => {
    mockBundle({ events: [mkEvent({ id: "e1", title: "Standup" })] });
    render(<TaskBoard view="calendar" />);
    expect(
      await screen.findByTestId("calendar-view"),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Previous period" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next period" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Today" })).toBeTruthy();
    const layout = screen.getByRole("group", { name: "Calendar layout" });
    const layouts = [...layout.querySelectorAll("button")].map((button) => ({
      name: button.textContent,
      pressed: button.getAttribute("aria-pressed"),
    }));
    expect(layouts).toEqual([
      { name: "Month", pressed: "true" },
      { name: "Week", pressed: "false" },
      { name: "Day", pressed: "false" },
      { name: "Agenda", pressed: "false" },
    ]);
    for (const name of ["Saved views", "Event types", "Import"])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  test("month cells keep named day-number and create buttons", async () => {
    mockBundle({ events: [mkEvent({ id: "e1", title: "Standup" })] });
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    const numbers = document.querySelectorAll(".calendar-dnum");
    expect(numbers.length).toBe(42);
    for (const button of Array.from(numbers))
      expect(
        /open day view, \d{4}-\d{2}-\d{2}/.test(button.ariaLabel ?? ""),
      ).toBe(true);
    const pluses = document.querySelectorAll(".calendar-plus");
    for (const button of Array.from(pluses))
      expect(
        /New event on \d{4}-\d{2}-\d{2}/.test(button.ariaLabel ?? ""),
      ).toBe(true);
    // event chips: the title is what a pointer reads; the chip's text
    // announces the time and title
    const chip = document.querySelector(".calendar-chip") as HTMLElement;
    expect((chip.getAttribute("title") ?? chip.textContent ?? "")).toContain(
      "Standup",
    );
  });

  test("every button the surface renders has an accessible name", async () => {
    mockBundle({
      events: [
        mkEvent({ id: "e1", title: "Standup" }),
        mkEvent({
          id: "e2",
          title: "Planning offsite",
          starts_at: "2026-12-18",
          ends_at: "2026-12-18",
          all_day: true,
        }),
      ],
      tasks: [mkTask({ id: "t1", title: "Report" })],
    });
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    const unnamed = Array.from(
      document.querySelectorAll<HTMLButtonElement>("button"),
    ).filter((button) => {
      const label =
        button.getAttribute("aria-label") ??
        button.getAttribute("title") ??
        button.textContent;
      return (label ?? "").trim() === "";
    });
    expect(unnamed).toEqual([]);
  });

  test("the editor labels its fields; Escape dismisses the swap dialog and keeps the draft", async () => {
    const user = userEvent.setup();
    mockBundle({
      events: [
        mkEvent({ id: "e1", title: "Standup" }),
        mkEvent({ id: "e2", title: "Retro" }),
      ],
    });
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");

    await user.click(screen.getByText("Standup"));
    const editor = await screen.findByTestId("event-editor");
    expect(editor.getAttribute("aria-label")).toBe("Edit event");
    // an edit keeps its row's calendar, so the calendar picker is a
    // new-event-only control; the other fields are all labelled
    for (const label of [
      "Event title",
      "Event type",
      "Event start",
      "Event end",
      "Event location",
      "Event notes",
    ])
      expect(screen.getByLabelText(label), `labelled: ${label}`).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Save changes" }),
    ).toBeTruthy();

    // a dirty draft, then another selection -> the confirm dialog asks
    await user.type(screen.getByLabelText("Event title"), " (moved)");
    fireEvent.click(screen.getByText("Retro"));
    await screen.findByText("Discard the unsaved event draft?");
    // Escape — the generic dialog path for every confirm dialog — keeps it
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByText("Discard the unsaved event draft?"),
      ).toBeNull(),
    );
    expect(
      (screen.getByLabelText("Event title") as HTMLInputElement).value,
    ).toBe("Standup (moved)");
  });
});

describe("deadline row editor", () => {
  test("the generated row opens a labelled due editor with fixed identity, not the event editor", async () => {
    const user = userEvent.setup();
    const task = mkTask({
      id: "t-1",
      title: "File report",
      dueAt: "2026-12-24",
      dueAllDay: true,
    });
    render(
      <CalendarView
        anchor={new Date(2026, 11, 15)}
        viewConfig={{ layout: "month", calendars: CALENDARS }}
        events={[mkDeadlineRow(task, { id: "row-1", title: "File report" })]}
        tasks={[task]}
        onSelectEvent={vi.fn()}
        onCreateEvent={vi.fn()}
        onImport={vi.fn()}
        onAnchorChange={vi.fn()}
      />,
    );
    await user.click(screen.getByText("File report"));
    const badge = await screen.findByTestId("deadline-badge");
    expect(badge.getAttribute("aria-label")).toBe("Deadline");
    expect(screen.getByTestId("deadline-task-title").textContent).toBe(
      "File report",
    );
    // the row's identity is announced, never offered as an editable field
    expect(screen.queryByLabelText("Event title")).toBeNull();
    // the form's controls are reachable by name
    expect(screen.getByLabelText("All day")).toBeTruthy();
    expect(screen.getByLabelText("Due date")).toBeTruthy();
    expect(
      (screen.getByLabelText("Due date") as HTMLInputElement).value,
    ).toBe("2026-12-24");
    // the timed shape swaps the visible label to "Due time" and the
    // input's accessible name follows it
    fireEvent.click(screen.getByLabelText("All day"));
    expect(screen.getByLabelText("Due time")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Save due date" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Remove deadline…" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});
