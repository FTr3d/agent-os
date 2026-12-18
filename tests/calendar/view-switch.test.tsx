// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../../src/client/api";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";
import {
  TaskList,
  sortTasksForList,
} from "../../src/components/kanban/TaskList";
import { ViewSwitch } from "../../src/components/kanban/ViewSwitch";
import type { KanbanView } from "../../src/app/navigation";
import type { Task } from "../../shared/types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function mkTask(
  overrides: Partial<Task> & { id: string; title: string },
): Task {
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("list order", () => {
  test("dated tasks ascend by due instant, undated last, title breaks ties", () => {
    const late = mkTask({
      id: "late",
      title: "Late",
      dueAt: "2026-12-27T09:00:00Z",
    });
    const sooner = mkTask({
      id: "sooner",
      title: "Sooner",
      dueAt: "2026-12-26T10:00:00Z",
    });
    const allDay = mkTask({
      id: "allday",
      title: "All day",
      dueAt: "2026-12-25",
      dueAllDay: true,
    });
    const beta = mkTask({
      id: "beta",
      title: "Beta",
      dueAt: "2026-12-25T09:00:00Z",
    });
    const alpha = mkTask({
      id: "alpha",
      title: "Alpha",
      dueAt: "2026-12-25T09:00:00Z",
    });
    const zed = mkTask({ id: "zed", title: "Zebra", dueAt: null });
    const apple = mkTask({ id: "apple", title: "Apple", dueAt: null });
    const order = sortTasksForList([
      late,
      zed,
      beta,
      allDay,
      apple,
      sooner,
      alpha,
    ]).map((task) => task.id);
    // Same date: the timed 00:00Z/09:00Z pair precedes nothing else, the
    // 2026-12-25 all-day date parses as midnight UTC, so it leads its day;
    // title breaks instant ties (alpha before beta).
    expect(order).toEqual([
      "allday",
      "alpha",
      "beta",
      "sooner",
      "late",
      "apple",
      "zed",
    ]);
  });

  test("an unparsable token counts as undated instead of throwing", () => {
    const broken = mkTask({
      id: "broken",
      title: "Broken",
      dueAt: "not-a-date",
    });
    const plain = mkTask({ id: "plain", title: "Plain" });
    // Both undated: the block orders by title, and "Broken" precedes "Plain".
    expect(sortTasksForList([broken, plain]).map((task) => task.id)).toEqual([
      "broken",
      "plain",
    ]);
  });

  test("sorts a copy and leaves the input array untouched", () => {
    // The input is deliberately NOT in list order (undated first), so an
    // in-place sort would flip the original-order assertion too.
    const input = [
      mkTask({ id: "a", title: "A" }),
      mkTask({ id: "b", title: "B", dueAt: "2026-01-05" }),
    ];
    const sorted = sortTasksForList(input);
    expect(sorted).not.toBe(input);
    expect(sorted.map((task) => task.id)).toEqual(["b", "a"]);
    expect(input.map((task) => task.id)).toEqual(["a", "b"]);
  });
});

describe("TaskList", () => {
  test("renders status chip, title and due-date text per row", () => {
    render(
      <TaskList
        tasks={[
          mkTask({
            id: "t1",
            title: "Timed task",
            status: "doing",
            dueAt: "2026-12-26T09:30:00+01:00",
          }),
          mkTask({
            id: "t2",
            title: "All-day task",
            status: "done",
            outcome: "shipped",
            dueAt: "2026-12-31",
            dueAllDay: true,
          }),
          mkTask({ id: "t3", title: "Undated task", status: "ready" }),
        ]}
      />,
    );
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    // Row order: dated ascending (2026-12-26 before 2026-12-31), undated last.
    expect(rows[0].textContent).toContain("Timed task");
    expect(within(rows[0]).getByText("In progress")).toBeTruthy();
    expect(within(rows[0]).getByText("Due 2026-12-26 09:30")).toBeTruthy();
    expect(rows[1].textContent).toContain("All-day task");
    expect(within(rows[1]).getByText("Done")).toBeTruthy();
    expect(within(rows[1]).getByText("Due 2026-12-31")).toBeTruthy();
    expect(rows[2].textContent).toContain("Undated task");
    expect(within(rows[2]).getByText("Ready")).toBeTruthy();
    expect(within(rows[2]).getByText("No due date")).toBeTruthy();
  });

  test("shows the empty state when no tasks exist", () => {
    render(<TaskList tasks={[]} />);
    expect(
      screen.getByText("No tasks yet. Capture the next one on the board."),
    ).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});

describe("ViewSwitch", () => {
  function Harness({ initial }: { initial: KanbanView }) {
    const [value, setValue] = React.useState(initial);
    return <ViewSwitch value={value} onChange={setValue} />;
  }

  test("exposes accessible labels with aria-pressed on the active view", () => {
    const onChange = vi.fn();
    render(<ViewSwitch value="board" onChange={onChange} />);
    const group = screen.getByRole("group", { name: "Kanban view" });
    const board = within(group).getByRole("button", { name: "Board" });
    const calendar = within(group).getByRole("button", { name: "Calendar" });
    const list = within(group).getByRole("button", { name: "List" });
    expect(board.getAttribute("aria-pressed")).toBe("true");
    expect(calendar.getAttribute("aria-pressed")).toBe("false");
    expect(list.getAttribute("aria-pressed")).toBe("false");
  });

  test("reports every token through onChange and moves the selection", async () => {
    const user = userEvent.setup();
    render(<Harness initial="board" />);
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Board" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    await user.click(screen.getByRole("button", { name: "Calendar" }));
    expect(
      screen
        .getByRole("button", { name: "Calendar" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("TaskBoard views", () => {
  function boardTasks() {
    return [
      mkTask({
        id: "t1",
        title: "Dated first",
        status: "doing",
        dueAt: "2026-12-26T10:00:00Z",
      }),
      mkTask({ id: "t2", title: "Undated card", status: "ready" }),
    ];
  }

  test("board view keeps the four columns and reports view changes", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue(boardTasks());
    const onViewChange = vi.fn();
    const user = userEvent.setup();
    render(<TaskBoard view="board" onViewChange={onViewChange} />);
    expect(await screen.findByText("Dated first")).toBeTruthy();
    for (const name of ["Inbox", "Ready", "In progress", "Done"]) {
      expect(screen.getByRole("heading", { name })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "Refresh board" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New task" })).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Board" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(onViewChange).toHaveBeenCalledWith("list");
  });

  test("calendar view renders the calendar surface instead of a placeholder", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue(boardTasks());
    vi.spyOn(api, "listCalendars").mockResolvedValue([]);
    vi.spyOn(api, "listEvents").mockResolvedValue([]);
    const onViewChange = vi.fn();
    render(<TaskBoard view="calendar" onViewChange={onViewChange} />);
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByTestId("calendar-placeholder")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Inbox" })).toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.queryByRole("button", { name: "Refresh board" })).toBeNull();
  });

  test("list view renders the sorted tasks; the switch moves the view", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue(boardTasks());
    vi.spyOn(api, "listCalendars").mockResolvedValue([]);
    vi.spyOn(api, "listEvents").mockResolvedValue([]);
    // The App passes the URL's view down; a harness mirrors that contract.
    function Harness({ initial }: { initial: KanbanView }) {
      const [view, setView] = React.useState<KanbanView>(initial);
      return <TaskBoard view={view} onViewChange={setView} />;
    }
    render(<Harness initial="list" />);
    await screen.findByText("Dated first");
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("Dated first");
    expect(rows[1].textContent).toContain("Undated card");
    expect(screen.getByText("Due 2026-12-26 10:00")).toBeTruthy();
    expect(screen.getByText("No due date")).toBeTruthy();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Calendar" }));
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Board" }));
    expect(await screen.findByText("Dated first")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh board" })).toBeTruthy();
  });

  test("an empty board shows the list empty state", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    render(<TaskBoard view="list" />);
    expect(
      await screen.findByText(
        "No tasks yet. Capture the next one on the board.",
      ),
    ).toBeTruthy();
  });

  test("view switching is a no-op without a parent callback", async () => {
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    const user = userEvent.setup();
    render(<TaskBoard />);
    await screen.findByRole("button", { name: "Refresh board" });
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryByRole("listitem")).toBeNull();
  });
});
