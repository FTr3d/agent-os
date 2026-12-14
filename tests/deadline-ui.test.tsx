// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DeadlineBadge } from "../src/components/calendar/DeadlineBadge";
import { CalendarView } from "../src/components/calendar/CalendarView";
import { api } from "../src/api";
import type { Calendar, Event, Task } from "../shared/types";
import { deadlineSystemCalendar } from "../shared/types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/* ------------------------------- fixtures ------------------------------- */

const ALL_DAY_TASK: Task = {
  id: "t-1",
  title: "File report",
  brief: "Bring receipts",
  status: "ready",
  outcome: "",
  revision: 1,
  dueAt: "2026-12-24",
  dueAllDay: true,
};

const TIMED_TASK: Task = {
  id: "t-2",
  title: "Ship the build",
  brief: "Green first",
  status: "ready",
  outcome: "",
  revision: 3,
  dueAt: "2026-12-24T17:30:00+01:00",
  dueAllDay: false,
};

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

function mkRow(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  return {
    calendar_id: "deadlines",
    uid: "deadline:" + (overrides.task_id ?? overrides.id),
    description: "",
    location: "",
    starts_at: "2026-12-24",
    ends_at: "2026-12-24",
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
    task_id: ALL_DAY_TASK.id,
    note_path: null,
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

function CalendarSurface({
  events,
  tasks,
  calendarKind = CALENDARS,
  onSelectEvent = (): void => {},
  onTaskChange,
}: {
  events: Event[];
  tasks: Task[];
  calendarKind?: Pick<
    Calendar,
    "id" | "name" | "color" | "kind" | "read_only"
  >[];
  onSelectEvent?: (event: Event) => void;
  onTaskChange?: (task: Task) => void;
}) {
  const onAnchor = vi.fn();
  return (
    <>
      <CalendarView
        anchor={new Date(2026, 11, 15)}
        viewConfig={{ layout: "month", calendars: calendarKind }}
        events={events}
        tasks={tasks}
        onSelectEvent={onSelectEvent}
        onTaskChange={onTaskChange}
        onAnchorChange={onAnchor}
      />
    </>
  );
}

/* --------------------------- DeadlineBadge unit -------------------------- */

test("the badge edits the due shape only: fixed title text, no calendar choice", () => {
  render(
    <DeadlineBadge
      task={ALL_DAY_TASK}
      onSave={vi.fn()}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByTestId("deadline-task-title").textContent).toBe(
    "File report",
  );
  expect(screen.getByTestId("deadline-fixed-note").textContent).toMatch(
    /title and the calendar are fixed/i,
  );
  // No title input and no calendar selector: the row is generated, its
  // identity fields are not editable.
  expect(screen.queryByTestId("event-editor-title")).toBeNull();
  expect(screen.queryByTestId("event-editor-calendar")).toBeNull();
  // The seed is the task's own due shape.
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  expect(due.type).toBe("date");
  expect(due.value).toBe("2026-12-24");
});

test("a date-only due saves the date and the all-day shape", () => {
  const onSave = vi.fn();
  render(
    <DeadlineBadge
      task={ALL_DAY_TASK}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByTestId("deadline-due"), {
    target: { value: "2026-12-25" },
  });
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({ dueAt: "2026-12-25", dueAllDay: true });
});

test("a timed due saves an absolute instant and keeps the task's own shape", () => {
  const onSave = vi.fn();
  render(
    <DeadlineBadge
      task={TIMED_TASK}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  // A datetime due seeds the datetime input from the task's instant.
  expect(due.type).toBe("datetime-local");
  expect(due.value).not.toBe("");
  fireEvent.change(due, { target: { value: "2026-12-24T16:45" } });
  fireEvent.click(screen.getByTestId("deadline-save"));
  // A touched draft resolves the wall input in the task's own offset token
  // (defined fold choice, finding 2) — minute-granular inputs get an
  // explicit ":00" seconds pair.
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-12-24T16:45:00+01:00",
    dueAllDay: false,
  });
});

test("the all-day toggle converts the draft with it", () => {
  const onSave = vi.fn();
  render(
    <DeadlineBadge
      task={TIMED_TASK}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId("deadline-all-day"));
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  expect(due.type).toBe("date");
  expect(due.value).toBe("2026-12-24");
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledWith({ dueAt: "2026-12-24", dueAllDay: true });
});

test("a cleared due disables the save", () => {
  const onSave = vi.fn();
  render(
    <DeadlineBadge
      task={ALL_DAY_TASK}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  // A date input can never hold an impossible date (the browser sanitizes
  // the value), so the guarded draft is the empty one: no save without a
  // due date on the form.
  fireEvent.change(screen.getByTestId("deadline-due"), {
    target: { value: "" },
  });
  const save = screen.getByTestId("deadline-save") as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(save);
  expect(onSave).not.toHaveBeenCalled();
});

test("removing the deadline asks its confirmation first", () => {
  const onDelete = vi.fn();
  render(
    <DeadlineBadge
      task={ALL_DAY_TASK}
      onSave={vi.fn()}
      onDelete={onDelete}
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByTestId("deadline-delete-question")).toBeNull();
  fireEvent.click(screen.getByTestId("deadline-delete"));
  expect(
    screen.getByTestId("deadline-delete-question").textContent,
  ).toMatch(/clear the task's due date/i);
  expect(onDelete).not.toHaveBeenCalled();

  // Keeping keeps the row and the due date.
  fireEvent.click(screen.getByTestId("deadline-delete-cancel"));
  expect(screen.queryByTestId("deadline-delete-question")).toBeNull();
  expect(onDelete).not.toHaveBeenCalled();

  // Confirming dispatches the clear.
  fireEvent.click(screen.getByTestId("deadline-delete"));
  fireEvent.click(screen.getByTestId("deadline-delete-confirm"));
  expect(onDelete).toHaveBeenCalledTimes(1);
});

/* --------------------- CalendarView deadline routing --------------------- */

test("selecting a deadline row opens the due editor and routes only through the due path", async () => {
  const onSelectEvent = vi.fn();
  const setTaskDue = vi
    .spyOn(api, "setTaskDue")
    .mockResolvedValue({
      ...ALL_DAY_TASK,
      dueAt: null,
      dueAllDay: false,
      revision: 2,
    });
  render(
    <CalendarSurface
      events={[mkRow({ id: "row-1", title: "File report (due)" })]}
      tasks={[ALL_DAY_TASK]}
      onSelectEvent={onSelectEvent}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: /File report/ }));
  const badge = await screen.findByTestId("deadline-badge");
  expect(badge).toBeTruthy();
  expect(screen.getByTestId("deadline-task-title").textContent).toBe(
    "File report",
  );
  // The ordinary event editor never opens for a generated row.
  expect(onSelectEvent).not.toHaveBeenCalled();

  // Deleting confirms, then calls the task's due route with a null due —
  // and never the events route.
  fireEvent.click(screen.getByTestId("deadline-delete"));
  fireEvent.click(screen.getByTestId("deadline-delete-confirm"));
  await waitFor(() =>
    expect(setTaskDue).toHaveBeenCalledWith(ALL_DAY_TASK, null, false),
  );
  expect(onSelectEvent).not.toHaveBeenCalled();
});

test("ordinary event rows keep opening the owner's event editor", () => {
  const onSelectEvent = vi.fn();
  const ordinary = mkRow({
    id: "e-1",
    title: "Standup",
    calendar_id: WORK.id,
    task_id: null,
    all_day: false,
    starts_at: new Date(2026, 11, 24, 9).toISOString(),
    ends_at: new Date(2026, 11, 24, 10).toISOString(),
  });
  render(
    <CalendarSurface
      events={[
        ordinary,
        mkRow({ id: "row-1", title: "File report (due)" }),
      ]}
      tasks={[ALL_DAY_TASK]}
      onSelectEvent={onSelectEvent}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Standup/ }));
  expect(onSelectEvent).toHaveBeenCalledWith(ordinary);
  expect(screen.queryByTestId("deadline-badge")).toBeNull();

  // The deadline chip beside it routes to its badge.
  fireEvent.click(screen.getByRole("button", { name: /File report/ }));
  expect(screen.getByTestId("deadline-badge")).toBeTruthy();
  expect(onSelectEvent).toHaveBeenCalledTimes(1);
});

test("saving a due in the badge writes the task due shape and refreshes the range", async () => {
  const setTaskDue = vi
    .spyOn(api, "setTaskDue")
    .mockResolvedValue({ ...ALL_DAY_TASK, dueAt: "2026-12-25", revision: 3 });
  const onSelectEvent = vi.fn();
  render(
    <CalendarSurface
      events={[mkRow({ id: "row-1", title: "File report (due)" })]}
      tasks={[ALL_DAY_TASK]}
      onSelectEvent={onSelectEvent}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /File report/ }));
  await screen.findByTestId("deadline-badge");
  fireEvent.change(screen.getByTestId("deadline-due"), {
    target: { value: "2026-12-25" },
  });
  fireEvent.click(screen.getByTestId("deadline-save"));
  await waitFor(() =>
    expect(setTaskDue).toHaveBeenCalledWith(ALL_DAY_TASK, "2026-12-25", true),
  );
});

/* ------------------- switch retarget and draft identity ------------------ */

test("switching deadline chips retargets the editor, resets the draft and the confirmation", async () => {
  const setTaskDue = vi
    .spyOn(api, "setTaskDue")
    .mockResolvedValue({
      ...ALL_DAY_TASK,
      id: "t-b",
      title: "Task B",
      brief: "Other row",
      dueAt: "2027-01-02",
      revision: 3,
    });
  const taskA: Task = {
    ...ALL_DAY_TASK,
    id: "t-a",
    title: "Task A",
    dueAt: "2026-12-24",
    dueAllDay: true,
    revision: 1,
  };
  const taskB: Task = {
    ...ALL_DAY_TASK,
    id: "t-b",
    title: "Task B",
    brief: "Other row",
    dueAt: "2026-12-30",
    dueAllDay: true,
    revision: 2,
  };
  render(
    <CalendarSurface
      events={[
        mkRow({ id: "row-a", title: "Row A", task_id: taskA.id }),
        mkRow({
          id: "row-b",
          title: "Row B",
          task_id: taskB.id,
          starts_at: "2026-12-30",
          ends_at: "2026-12-30",
        }),
      ]}
      tasks={[taskA, taskB]}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: /Row A/ }));
  expect(screen.getByTestId("deadline-task-title").textContent).toBe("Task A");
  expect((screen.getByTestId("deadline-due") as HTMLInputElement).value).toBe(
    "2026-12-24",
  );

  // An open delete confirmation belongs to task A…
  fireEvent.click(screen.getByTestId("deadline-delete"));
  expect(screen.getByTestId("deadline-delete-question")).toBeTruthy();

  // …and switching to row B without closing remounts the editor on task B:
  // B's own seed, no A draft, confirmation closed.
  fireEvent.click(screen.getByRole("button", { name: /Row B/ }));
  expect(screen.getByTestId("deadline-task-title").textContent).toBe("Task B");
  expect((screen.getByTestId("deadline-due") as HTMLInputElement).value).toBe(
    "2026-12-30",
  );
  expect(screen.queryByTestId("deadline-delete-question")).toBeNull();

  // Saving therefore writes B's own shape to B, never A's date onto B.
  fireEvent.click(screen.getByTestId("deadline-save"));
  await waitFor(() =>
    expect(setTaskDue).toHaveBeenCalledTimes(1),
  );
  expect(setTaskDue).toHaveBeenCalledWith(taskB, "2026-12-30", true);
});

/* ------------------- absolute-identity round-trip (DST) ------------------ */

test("an untouched timed save dispatches the task's own absolute token (fall-back fold and seconds included)", () => {
  const onSave = vi.fn();
  // The second 02:30 during Europe/Amsterdam's fall-back hour; the browser
  // could never round-trip this wall time back to this exact fold.
  const fold: Task = {
    ...TIMED_TASK,
    id: "t-fold",
    title: "Fold row",
    dueAt: "2026-10-25T02:30:00+01:00",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={fold}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-10-25T02:30:00+01:00",
    dueAllDay: false,
  });
});

test("an untouched timed save never truncates seconds from the task's token", () => {
  const onSave = vi.fn();
  const precise: Task = {
    ...TIMED_TASK,
    id: "t-seconds",
    title: "Precision row",
    dueAt: "2026-12-24T17:30:45+01:00",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={precise}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-12-24T17:30:45+01:00",
    dueAllDay: false,
  });
});

test("an edited timed draft resolves the new wall time in the task's own offset", () => {
  const onSave = vi.fn();
  const fold: Task = {
    ...TIMED_TASK,
    id: "t-edit",
    title: "Fold row",
    dueAt: "2026-10-25T02:30:00+01:00",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={fold}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByTestId("deadline-due"), {
    target: { value: "2026-10-25T03:30" },
  });
  fireEvent.click(screen.getByTestId("deadline-save"));
  // A defined, unambiguous choice: the wall input carries the task's stored
  // offset token (minute-granular inputs get an explicit ":00"), never the
  // engine's silent pick for the repeated hour.
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-10-25T03:30:00+01:00",
    dueAllDay: false,
  });
});

/* ------------------- one offset coordinate system (N1) ------------------- */

test("a timed edit runs on the task's stored clock: seed, shown offset and save agree", () => {
  const onSave = vi.fn();
  // Browser-UTC/task-+01:00 mismatch (the re-review's N1 reproduction: a
  // UTC browser would render this instant as 16:30, and mixing that clock
  // with the stored +01:00 offset silently moved the time by an hour).
  const mismatch: Task = {
    ...TIMED_TASK,
    id: "t-offset",
    title: "Stored-clock row",
    dueAt: "2026-12-24T17:30:00+01:00",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={mismatch}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  // The seed is the stored token's own wall clock (17:30 +01:00 — 16:30Z),
  // not the browser's local rendering.
  expect(due.value).toBe("2026-12-24T17:30");
  // The offset the save composes into is shown in the form.
  expect(screen.getByTestId("deadline-offset-note").textContent).toContain(
    "+01:00",
  );

  // Change ONLY the date, leaving the shown 17:30 untouched: the saved
  // instant is the same-clock next-day (2026-12-25T16:30Z), never the
  // browser-rendered 15:30Z.
  fireEvent.change(due, { target: { value: "2026-12-25T17:30" } });
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-12-25T17:30:00+01:00",
    dueAllDay: false,
  });
  expect(Date.parse("2026-12-25T17:30:00+01:00")).toBe(
    Date.parse("2026-12-25T16:30:00Z"),
  );
});

/* --------------- all-day → timed conversion (N2) --------------- */

test("a date-only due converts to timed with the browser's own offset and saves the instant", () => {
  const onSave = vi.fn();
  render(
    <DeadlineBadge
      task={ALL_DAY_TASK}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );

  // All-day → timed: 09:00 on the due date, resolved in the browser's own
  // offset for that local wall date — a usable, defined instant, not a
  // floating wall time that could never save.
  fireEvent.click(screen.getByTestId("deadline-all-day"));
  expect((screen.getByTestId("deadline-due") as HTMLInputElement).value).toBe(
    "2026-12-24T09:00",
  );
  // The conversion's offset is defined (evaluated at the selected date's
  // noon) and displayed before it is used.
  const [year, month, day] = "2026-12-24".split("-").map(Number);
  const expected = `${new Date(year, month - 1, day, 12).getTimezoneOffset() <= 0 ? "+" : "-"}${String(
    Math.floor(Math.abs(new Date(year, month - 1, day, 12).getTimezoneOffset()) / 60),
  ).padStart(2, "0")}:${String(
    Math.abs(new Date(year, month - 1, day, 12).getTimezoneOffset()) % 60,
  ).padStart(2, "0")}`;
  expect(screen.getByTestId("deadline-offset-note").textContent).toContain(
    expected,
  );

  // Save is enabled and dispatches the exact absolute instant.
  const save = screen.getByTestId("deadline-save") as HTMLButtonElement;
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({
    dueAt: `2026-12-24T09:00:00${expected}`,
    dueAllDay: false,
  });
});

/* ---------------- minute-precision stored tokens (N3) --------------- */

test("a minute-precision due ending in :00 seeds the whole stored hour:minute and saves the exact instant", () => {
  const onSave = vi.fn();
  // The N3 reproduction: a valid minute-precision token whose MINUTES are
  // zero — the previous display strip (`/:00$/`) turned "17:00" into "17"
  // and the input rendered blank.
  const zeroMinutes: Task = {
    ...TIMED_TASK,
    id: "t-whole-hour",
    title: "Whole-hour row",
    dueAt: "2026-12-24T17:00+01:00",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={zeroMinutes}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  // The seed is nonempty and exactly the stored hour:minute.
  expect(due.value).toBe("2026-12-24T17:00");
  // A date-only edit dispatches the exact intended instant (16:00Z).
  fireEvent.change(due, { target: { value: "2026-12-25T17:00" } });
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-12-25T17:00:00+01:00",
    dueAllDay: false,
  });
  expect(Date.parse("2026-12-25T17:00:00+01:00")).toBe(
    Date.parse("2026-12-25T16:00:00Z"),
  );
});

test("a midnight Z due seeds 00:00 whole and a date-only edit keeps the same clock", () => {
  const onSave = vi.fn();
  const midnight: Task = {
    ...TIMED_TASK,
    id: "t-midnight",
    title: "Midnight row",
    dueAt: "2026-12-24T00:00Z",
    dueAllDay: false,
  };
  render(
    <DeadlineBadge
      task={midnight}
      onSave={onSave}
      onDelete={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  const due = screen.getByTestId("deadline-due") as HTMLInputElement;
  expect(due.value).toBe("2026-12-24T00:00");
  fireEvent.change(due, { target: { value: "2026-12-25T00:00" } });
  fireEvent.click(screen.getByTestId("deadline-save"));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith({
    dueAt: "2026-12-25T00:00:00Z",
    dueAllDay: false,
  });
  expect(Date.parse("2026-12-25T00:00:00Z")).toBe(
    Date.parse("2026-12-25T00:00:00+00:00"),
  );
});

/* ---------------- parent-state adoption on save and clear ---------------- */

/**
 * The owning surface's real state: the task list lives in React state and
 * adopts a successful due write through the same onTaskChange wiring
 * TaskBoard uses (finding 5).
 */
function TaskProviderHarness({
  onSelectEvent,
}: {
  onSelectEvent?: (event: Event) => void;
}): React.ReactElement {
  const [tasks, setTasks] = useState<Task[]>([ALL_DAY_TASK]);
  return (
    <CalendarView
      anchor={new Date(2026, 11, 15)}
      viewConfig={{ layout: "month", calendars: CALENDARS }}
      events={[mkRow({ id: "row-1", title: "File report (due)" })]}
      tasks={tasks}
      onSelectEvent={onSelectEvent}
      onTaskChange={(next) =>
        setTasks((rows) =>
          rows.map((task) => (task.id === next.id ? next : task)),
        )
      }
      onAnchorChange={(): void => {}}
    />
  );
}

test("save closes reopen clear runs against parent-held state, never the write's pre-image", async () => {
  const setTaskDue = vi
    .spyOn(api, "setTaskDue")
    .mockResolvedValueOnce({ ...ALL_DAY_TASK, dueAt: "2026-12-25", revision: 2 })
    .mockResolvedValueOnce({
      ...ALL_DAY_TASK,
      dueAt: null,
      dueAllDay: false,
      revision: 3,
    });
  render(<TaskProviderHarness onSelectEvent={() => {}} />);

  // Select the row, save a moved due, and let the write settle (the save
  // control re-enables once the write's continuation has flushed).
  fireEvent.click(screen.getByRole("button", { name: /File report/ }));
  const badge = await screen.findByTestId("deadline-badge");
  expect(badge).toBeTruthy();
  fireEvent.change(screen.getByTestId("deadline-due"), {
    target: { value: "2026-12-25" },
  });
  fireEvent.click(screen.getByTestId("deadline-save"));
  await waitFor(() =>
    expect(setTaskDue).toHaveBeenNthCalledWith(
      1,
      ALL_DAY_TASK,
      "2026-12-25",
      true,
    ),
  );
  await waitFor(() =>
    expect(
      (screen.getByTestId("deadline-save") as HTMLButtonElement).disabled,
    ).toBe(false),
  );

  // Close and reselect: the panel seeds from the parent's adopted row, not
  // the write's pre-image.
  fireEvent.click(screen.getByTestId("deadline-cancel"));
  expect(screen.queryByTestId("deadline-badge")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /File report/ }));
  await screen.findByTestId("deadline-badge");
  expect((screen.getByTestId("deadline-due") as HTMLInputElement).value).toBe(
    "2026-12-25",
  );

  // Confirmed removal therefore edits the fresh revision (no 409): the
  // exact task object is the fresh revision-2 row.
  fireEvent.click(screen.getByTestId("deadline-delete"));
  fireEvent.click(screen.getByTestId("deadline-delete-confirm"));
  await waitFor(() =>
    expect(setTaskDue).toHaveBeenNthCalledWith(
      2,
      { ...ALL_DAY_TASK, dueAt: "2026-12-25", revision: 2 },
      null,
      false,
    ),
  );
});
