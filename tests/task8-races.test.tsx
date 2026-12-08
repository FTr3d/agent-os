// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Note, Project, Task } from "../shared/types";
import { api } from "../src/api";
import { DraftStore } from "../src/drafts";
import { Work } from "../src/components/Work";
import { TaskBoard } from "../src/components/TaskBoard";
import { Projects } from "../src/components/Projects";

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
};

test("a retained reverted brief keeps its dirty baseline after an accepted save", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  const update = vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  render(<Work initialTask={baseTask} onTaskChange={vi.fn()} />);

  const brief = (await screen.findByLabelText("Work brief")) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Submitted B");
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

  // Revert to the old committed text while the PATCH is unanswered.
  await user.clear(brief);
  await user.type(brief, "Committed A");
  patch.resolve({ ...baseTask, brief: "Submitted B", revision: 2 });
  await waitFor(() =>
    expect(DraftStore.get("task-workflows:task:task_race:brief")).toBe(
      "Committed A",
    ),
  );
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("a brief accepted during Run keeps its revision even when a newer edit invalidates the simulation", async () => {
  const user = userEvent.setup();
  const first = deferred<Task>();
  const second = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  const update = vi
    .spyOn(api, "updateTask")
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const simulate = vi.spyOn(api, "simulate");
  render(<Work initialTask={baseTask} onTaskChange={vi.fn()} />);

  const brief = (await screen.findByLabelText("Work brief")) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "First edit");
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));

  await user.clear(brief);
  await user.type(brief, "Newer edit");
  first.resolve({ ...baseTask, brief: "First edit", revision: 2 });
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Work brief") as HTMLTextAreaElement).value,
    ).toBe("Newer edit"),
  );
  expect(simulate).not.toHaveBeenCalled();

  const save = screen.getByRole("button", { name: "Save brief" });
  await waitFor(() => expect((save as HTMLButtonElement).disabled).toBe(false));
  await user.click(save);
  await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
  expect(update.mock.calls[1][0].revision).toBe(2);
  expect(update.mock.calls[1][1]).toEqual({ brief: "Newer edit" });
  second.resolve({ ...baseTask, brief: "Newer edit", revision: 3 });
  await waitFor(() =>
    expect(DraftStore.hasUnsaved()).toBe(false),
  );
});

test("a Work mutation resolving after unmount never calls its navigation callback", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  const onTaskChange = vi.fn();
  const view = render(<Work initialTask={baseTask} onTaskChange={onTaskChange} />);

  const brief = (await screen.findByLabelText("Work brief")) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Late brief");
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));

  view.unmount();
  await act(async () => {
    patch.resolve({ ...baseTask, brief: "Late brief", revision: 2 });
    await Promise.resolve();
  });
  expect(onTaskChange).not.toHaveBeenCalled();
});

test("New task keeps the create form open when it clears a selected Kanban task", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  function Harness() {
    const [selected, setSelected] = useState<string | undefined>(baseTask.id);
    return (
      <TaskBoard
        openWork={vi.fn()}
        initialTaskId={selected}
        onSelectionChange={setSelected}
      />
    );
  }
  render(<Harness />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  await user.click(screen.getByRole("button", { name: "New task" }));
  await screen.findByRole("heading", { name: "New task" });
  expect(screen.getByLabelText("Task title")).toBeTruthy();
  await user.type(screen.getByLabelText("Task title"), "Created from edit");
  expect(
    (screen.getByLabelText("Task title") as HTMLInputElement).value,
  ).toBe("Created from edit");
});

const baseProject: Project = {
  id: "project_race",
  title: "Race project",
  outcome: "Keep its identity",
  status: "active",
  taskIds: [],
  notePaths: [],
  revision: 1,
  createdAt: "2026-12-07T10:00:00.000Z",
  updatedAt: "2026-12-07T10:00:00.000Z",
  archivedAt: null,
};

test("a project-created note resolving after unmount does not navigate", async () => {
  const user = userEvent.setup();
  const create = deferred<{ project: Project; note: Note }>();
  vi.spyOn(api, "projects").mockResolvedValue([baseProject]);
  vi.spyOn(api, "tasks").mockResolvedValue([]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  vi.spyOn(api, "addNoteToProject").mockReturnValue(create.promise);
  const openNote = vi.fn();
  const view = render(
    <Projects
      initialProjectId={baseProject.id}
      openWork={vi.fn()}
      openNote={openNote}
    />,
  );

  await screen.findByRole("heading", { name: "Race project" });
  await user.click(screen.getByRole("button", { name: "New note" }));
  const path = (await screen.findByLabelText("Note path")) as HTMLInputElement;
  await user.clear(path);
  await user.type(path, "Projects/late.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  await waitFor(() => expect(api.addNoteToProject).toHaveBeenCalledTimes(1));

  view.unmount();
  await act(async () => {
    create.resolve({
      project: { ...baseProject, notePaths: ["Projects/late.md"], revision: 2 },
      note: { path: "Projects/late.md", content: "", revision: "2" },
    });
    await Promise.resolve();
  });
  expect(openNote).not.toHaveBeenCalled();
});
