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

  const brief = (await screen.findByLabelText(
    "Work brief",
  )) as HTMLTextAreaElement;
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

  const brief = (await screen.findByLabelText(
    "Work brief",
  )) as HTMLTextAreaElement;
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
  await waitFor(() => expect(DraftStore.hasUnsaved()).toBe(false));
});

test("a Work mutation resolving after unmount never calls its navigation callback", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  const onTaskChange = vi.fn();
  const view = render(
    <Work initialTask={baseTask} onTaskChange={onTaskChange} />,
  );

  const brief = (await screen.findByLabelText(
    "Work brief",
  )) as HTMLTextAreaElement;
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
  expect((screen.getByLabelText("Task title") as HTMLInputElement).value).toBe(
    "Created from edit",
  );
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

test("a final completion accepted after unmount advances the retained outcome baseline", async () => {
  const user = userEvent.setup();
  const doing: Task = { ...baseTask, status: "doing", outcome: "A" };
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([doing]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);
  const view = render(<Work initialTask={doing} onTaskChange={vi.fn()} />);

  const outcome = (await screen.findByLabelText(
    /Verified outcome/,
  )) as HTMLTextAreaElement;
  await user.clear(outcome);
  await user.type(outcome, "B");
  await user.click(screen.getByRole("button", { name: "Complete task" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  await user.clear(outcome);
  await user.type(outcome, "A");

  view.unmount();
  await act(async () => {
    patch.resolve({
      ...doing,
      status: "done",
      outcome: "B",
      revision: 2,
    });
    await Promise.resolve();
  });
  expect(DraftStore.get("task-workflows:task:task_race:outcome")).toBe("A");
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("an already-mounted Kanban consumer keeps a background-accepted baseline", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);

  const work = render(<Work initialTask={baseTask} onTaskChange={vi.fn()} />);
  const workBrief = (await screen.findByLabelText(
    "Work brief",
  )) as HTMLTextAreaElement;
  await user.clear(workBrief);
  await user.type(workBrief, "B");
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  work.unmount();

  render(<TaskBoard initialTaskId={baseTask.id} openWork={vi.fn()} />);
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
      openWork={vi.fn()}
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

test("a late project create after unmount does not patch the destination surface", async () => {
  const user = userEvent.setup();
  const create = deferred<Project>();
  vi.spyOn(api, "projects").mockResolvedValue([baseProject]);
  vi.spyOn(api, "tasks").mockResolvedValue([]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  vi.spyOn(api, "createProject").mockReturnValue(create.promise);
  const onStateChange = vi.fn();
  const view = render(
    <Projects
      openWork={vi.fn()}
      openNote={vi.fn()}
      onStateChange={onStateChange}
    />,
  );
  await screen.findByRole("heading", { name: "Race project" });
  await user.click(screen.getByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Late project");
  onStateChange.mockClear();
  await user.click(screen.getByRole("button", { name: "Create project" }));
  await waitFor(() => expect(api.createProject).toHaveBeenCalledTimes(1));

  view.unmount();
  await act(async () => {
    create.resolve({
      ...baseProject,
      id: "project_late",
      title: "Late project",
      revision: 2,
    });
    await Promise.resolve();
  });
  expect(onStateChange).not.toHaveBeenCalled();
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
  const view = render(
    <TaskBoard initialTaskId={baseTask.id} openWork={vi.fn()} />,
  );
  await screen.findByRole("heading", { name: "Prepare & move" });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Reviewed A draft");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await screen.findByRole("alertdialog");

  view.rerender(<TaskBoard initialTaskId={second.id} openWork={vi.fn()} />);
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(DraftStore.get("task-workflows:task:task_race:brief")).toBe(
    "Reviewed A draft",
  );
  expect(DraftStore.get("task-workflows:task:task_race_b:brief")).toBe(
    "Unreviewed B draft",
  );
});

test("a missing deep-linked project falls back to and publishes the visible project", async () => {
  vi.spyOn(api, "projects").mockResolvedValue([baseProject]);
  vi.spyOn(api, "tasks").mockResolvedValue([]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  const onStateChange = vi.fn();
  render(
    <Projects
      initialProjectId="missing-project"
      openWork={vi.fn()}
      openNote={vi.fn()}
      onStateChange={onStateChange}
    />,
  );
  await screen.findByRole("heading", { name: "Race project" });
  await waitFor(() =>
    expect(onStateChange).toHaveBeenCalledWith({ entityId: baseProject.id }),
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

test("Cancel warns for a cross-surface retained draft against the accepted baseline", async () => {
  const user = userEvent.setup();
  const patch = deferred<Task>();
  vi.spyOn(api, "tasks").mockResolvedValue([baseTask]);
  vi.spyOn(api, "updateTask").mockReturnValue(patch.promise);

  const work = render(<Work initialTask={baseTask} onTaskChange={vi.fn()} />);
  const workBrief = (await screen.findByLabelText(
    "Work brief",
  )) as HTMLTextAreaElement;
  await user.clear(workBrief);
  await user.type(workBrief, "B");
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await waitFor(() => expect(api.updateTask).toHaveBeenCalledTimes(1));
  work.unmount();

  render(<TaskBoard initialTaskId={baseTask.id} openWork={vi.fn()} />);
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

test("a later authoritative task read supersedes an older accepted baseline", async () => {
  const user = userEvent.setup();
  DraftStore.accept(
    "task-workflows:task:task_race:brief",
    "B",
    "B",
    undefined,
    2,
    "task_race",
  );
  const fresh: Task = { ...baseTask, brief: "C", revision: 3 };
  vi.spyOn(api, "tasks").mockResolvedValue([fresh]);
  render(<Work initialTask={fresh} onTaskChange={vi.fn()} />);
  await screen.findByRole("heading", { name: "Race task" });
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "B");
  expect(brief.value).toBe("B");
  expect(DraftStore.hasUnsaved()).toBe(true);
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
      openWork={vi.fn()}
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
      openWork={vi.fn()}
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

test("a created project absent from the authoritative refresh falls back to the visible project", async () => {
  const user = userEvent.setup();
  vi.spyOn(api, "projects").mockResolvedValue([baseProject]);
  vi.spyOn(api, "tasks").mockResolvedValue([]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  vi.spyOn(api, "createProject").mockResolvedValue({
    ...baseProject,
    id: "project_late",
    title: "Late project",
    revision: 2,
  });
  const onStateChange = vi.fn();
  render(
    <Projects
      openWork={vi.fn()}
      openNote={vi.fn()}
      onStateChange={onStateChange}
    />,
  );
  await screen.findByRole("heading", { name: "Race project" });
  await user.click(screen.getByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Late project");
  await user.click(screen.getByRole("button", { name: "Create project" }));

  await screen.findByRole("heading", { name: "Race project" });
  expect(screen.queryByRole("heading", { name: "Late project" })).toBeNull();
  await waitFor(() =>
    expect(onStateChange.mock.calls.at(-1)?.[0]?.entityId).toBe(baseProject.id),
  );
  expect(
    onStateChange.mock.calls.some(
      (call: unknown[]) =>
        (call[0] as { entityId?: string }).entityId === "project_late",
    ),
  ).toBe(false);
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

test("Projects inline brief editor observes a newer authoritative task revision", async () => {
  const user = userEvent.setup();
  const project: Project = { ...baseProject, taskIds: [baseTask.id] };
  const fresh: Task = {
    ...baseTask,
    brief: "C",
    status: "inbox",
    revision: 3,
  };
  DraftStore.accept(
    "task-workflows:task:task_race:brief",
    "B",
    "B",
    undefined,
    2,
    baseTask.id,
  );
  vi.spyOn(api, "projects").mockResolvedValue([project]);
  vi.spyOn(api, "tasks").mockResolvedValue([fresh]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  render(
    <Projects
      initialProjectId={project.id}
      openWork={vi.fn()}
      openNote={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Race project" });
  await user.click(screen.getByRole("button", { name: "Edit brief" }));
  const brief = (await screen.findByLabelText(
    /Brief for/,
  )) as HTMLTextAreaElement;
  expect(brief.value).toBe("C");
  await user.clear(brief);
  await user.type(brief, "B");
  expect(brief.value).toBe("B");
  expect(DraftStore.isDirty("task-workflows:task:task_race:brief")).toBe(true);
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("Projects inline outcome editor observes a newer authoritative task revision", async () => {
  const user = userEvent.setup();
  const project: Project = { ...baseProject, taskIds: [baseTask.id] };
  const fresh: Task = {
    ...baseTask,
    status: "doing",
    outcome: "C",
    revision: 3,
  };
  DraftStore.accept(
    "task-workflows:task:task_race:outcome",
    "B",
    "B",
    undefined,
    2,
    baseTask.id,
  );
  vi.spyOn(api, "projects").mockResolvedValue([project]);
  vi.spyOn(api, "tasks").mockResolvedValue([fresh]);
  vi.spyOn(api, "entries").mockResolvedValue([]);
  render(
    <Projects
      initialProjectId={project.id}
      openWork={vi.fn()}
      openNote={vi.fn()}
    />,
  );
  await screen.findByRole("heading", { name: "Race project" });
  await user.click(screen.getByRole("button", { name: "Complete…" }));
  const outcome = (await screen.findByLabelText(
    /Outcome for/,
  )) as HTMLInputElement;
  expect(outcome.value).toBe("C");
  await user.clear(outcome);
  await user.type(outcome, "B");
  expect(outcome.value).toBe("B");
  expect(DraftStore.isDirty("task-workflows:task:task_race:outcome")).toBe(
    true,
  );
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("an older authoritative read cannot regress a newer read baseline", () => {
  DraftStore.observeRead("read", "C", 3, "record");
  DraftStore.observeRead("read", "B", 2, "record");
  DraftStore.setInput("read", "B", "B");
  expect(DraftStore.get("read")).toBe("B");
  expect(DraftStore.isDirty("read")).toBe(true);
  DraftStore.clearAll();
});
