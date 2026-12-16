// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Task } from "../../shared/types";
import { api } from "../../src/client/api";
import { DraftStore } from "../../src/app/drafts";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  DraftStore.clearAll();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

const baseTask: Task = {
  id: "task_race",
  title: "Race task",
  brief: "Committed A",
  status: "ready",
  outcome: "",
  revision: 1,
  dueAt: null,
  dueAllDay: false,
};

test("New task keeps the create form open when it clears a selected Kanban task", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  function Harness() {
    const [selected, setSelected] = useState<string | undefined>(baseTask.id);
    return (
      <TaskBoard initialTaskId={selected} onSelectionChange={setSelected} />
    );
  }
  render(<Harness />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  await user.click(screen.getByRole("button", { name: "New task" }));
  await screen.findByRole("heading", { name: "New task" });
  expect(screen.getByLabelText("Task title")).toBeTruthy();
  await user.type(screen.getByLabelText("Task title"), "Created from edit");
  expect((screen.getByLabelText("Task title") as HTMLInputElement).value).toBe(
    "Created from edit",
  );
});

test("an already-mounted Kanban consumer keeps a background-accepted baseline", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);

  const first = render(<TaskBoard initialTaskId={baseTask.id} />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  const panelBrief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(panelBrief);
  await user.type(panelBrief, "B");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  first.unmount();

  render(<TaskBoard initialTaskId={baseTask.id} />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  await act(async () => {
    patch.resolve({ ...baseTask, brief: "B", revision: 2 });
    await Promise.resolve();
  });

  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "A");
  expect(brief.value).toBe("A");
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("stale accepted responses cannot clear or regress a newer accepted baseline", () => {
  DraftStore.set("race", "B", "A");
  const v1 = DraftStore.getVersion("race");
  DraftStore.set("race", "C", "B");
  const v2 = DraftStore.getVersion("race");
  DraftStore.set("race", "B", "B");

  DraftStore.accept("race", "C", "C", v2, 3, "task_race");
  expect(DraftStore.get("race")).toBe("B");
  expect(DraftStore.hasUnsaved()).toBe(true);

  // Older equality response after the newer acceptance must not clear B.
  DraftStore.accept("race", "B", "B", v1, 2, "task_race");
  expect(DraftStore.get("race")).toBe("B");
  expect(DraftStore.hasUnsaved()).toBe(true);
  DraftStore.clearAll();

  // Older unequal response must not regress the baseline from C to B.
  DraftStore.set("race", "D", "C");
  DraftStore.accept("race", "C", "C", undefined, 3, "task_race");
  DraftStore.accept("race", "B", "B", undefined, 2, "task_race");
  DraftStore.setInput("race", "C", "stale-fallback");
  expect(DraftStore.get("race")).toBe("C");
  expect(DraftStore.hasUnsaved()).toBe(false);
  DraftStore.clearAll();
});

test("a late Kanban save after unmount never publishes selection or clears another form", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  const onSelectionChange = vi.fn();
  const view = render(
    <TaskBoard
      initialTaskId={baseTask.id}
      onSelectionChange={onSelectionChange}
    />,
  );
  await screen.findByRole("heading", { name: "Prepare & move" });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Late Kanban brief");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));

  view.unmount();
  await act(async () => {
    patch.resolve({
      ...baseTask,
      brief: "Late Kanban brief",
      revision: 2,
    });
    await Promise.resolve();
  });
  expect(onSelectionChange).not.toHaveBeenCalled();
});

test("history selection changes while discard confirmation is open preserve both records", async () => {
  const user = userEvent.setup();
  const second: Task = { ...baseTask, id: "task_race_b", title: "Race task B" };
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask, second]);
  DraftStore.set(
    "task-workflows:task:task_race_b:brief",
    "Unreviewed B draft",
    "B committed",
  );
  const view = render(<TaskBoard initialTaskId={baseTask.id} />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Reviewed A draft");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByRole("alertdialog");

  view.rerender(<TaskBoard initialTaskId={second.id} />);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(DraftStore.get("task-workflows:task:task_race:brief")).toBe(
    "Reviewed A draft",
  );
  expect(DraftStore.get("task-workflows:task:task_race_b:brief")).toBe(
    "Unreviewed B draft",
  );
});

test("Notes-compatible explicit baseline reconciliation still works", () => {
  DraftStore.set("note", "newer", "old");
  expect(DraftStore.clearIfUnchanged("note", "submitted")).toBe(false);
  DraftStore.set("note", "saved", "saved");
  expect(DraftStore.hasUnsaved()).toBe(false);
  // A stale useDraft fallback cannot overwrite the explicitly saved baseline.
  DraftStore.setInput("note", "later", "old-fallback");
  expect(DraftStore.hasUnsaved()).toBe(true);
  DraftStore.clear("note");
  expect(DraftStore.hasUnsaved()).toBe(false);
  DraftStore.clearAll();
});

test("Cancel warns for a retained draft against the accepted baseline", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);

  const first = render(<TaskBoard initialTaskId={baseTask.id} />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  const panelBrief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(panelBrief);
  await user.type(panelBrief, "B");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  first.unmount();

  render(<TaskBoard initialTaskId={baseTask.id} />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  await act(async () => {
    patch.resolve({ ...baseTask, brief: "B", revision: 2 });
    await Promise.resolve();
  });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, baseTask.brief);
  expect(DraftStore.hasUnsaved()).toBe(true);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Discard unsaved task changes");
  expect(DraftStore.get("task-workflows:task:task_race:brief")).toBe(
    baseTask.brief,
  );
  expect(DraftStore.hasUnsaved()).toBe(true);
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    baseTask.brief,
  );
});

test("a pending save cannot close a replacement record in the same Kanban mount", async () => {
  const user = userEvent.setup();
  const second: Task = { ...baseTask, id: "task_race_b", title: "Race task B" };
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask, second]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  const onSelectionChange = vi.fn();
  const view = render(
    <TaskBoard
      initialTaskId={baseTask.id}
      onSelectionChange={onSelectionChange}
    />,
  );
  await screen.findByRole("heading", { name: "Prepare & move" });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Saved A");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));

  view.rerender(
    <TaskBoard
      initialTaskId={second.id}
      onSelectionChange={onSelectionChange}
    />,
  );
  await screen.findByRole("heading", { name: "Prepare & move" });
  await act(async () => {
    patch.resolve({ ...baseTask, brief: "Saved A", revision: 2 });
    await Promise.resolve();
  });
  expect(screen.getByLabelText("Task title")).toHaveProperty(
    "value",
    "Race task B",
  );
  expect(onSelectionChange).not.toHaveBeenCalled();
});

test("authoritative reads and Notes explicit reconciliation share one baseline authority", () => {
  DraftStore.observeRead("note", "A", 1, "note-a");
  DraftStore.setInput("note", "B", "A");
  expect(DraftStore.isDirty("note")).toBe(true);
  DraftStore.observeRead("note", "C", 2, "note-a");
  expect(DraftStore.isDirty("note")).toBe(true);
  DraftStore.setInput("note", "C", "A");
  expect(DraftStore.isDirty("note")).toBe(false);
  DraftStore.set("note", "D", "D");
  expect(DraftStore.isDirty("note")).toBe(false);
  DraftStore.clearAll();
});

test("an older authoritative read cannot regress a newer read baseline", () => {
  DraftStore.observeRead("read", "C", 3, "record");
  DraftStore.observeRead("read", "B", 2, "record");
  DraftStore.setInput("read", "B", "B");
  expect(DraftStore.get("read")).toBe("B");
  expect(DraftStore.isDirty("read")).toBe(true);
  DraftStore.clearAll();
});
