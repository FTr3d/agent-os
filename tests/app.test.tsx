// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import App from "../src/App";
import { DraftStore } from "../src/drafts";
let root: string, server: Server;
const nativeFetch = globalThis.fetch;
beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  DraftStore.clearAll();
  root = await mkdtemp(join(tmpdir(), "agent-os-ui-"));
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(base + input, init),
  );
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(root, { recursive: true, force: true });
});
test("shell exposes honest state and X create edit save preview rename trash restore lifecycle", async () => {
  const user = userEvent.setup();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<App />);
  expect(await screen.findByText("Hermes disconnected")).toBeTruthy();
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Notes/test.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.clear(editor);
  await user.type(editor, "# My note <script>alert(1)</script>");
  await user.click(screen.getByRole("button", { name: "Save note" }));
  await screen.findByText("Saved to disk");
  await user.click(screen.getByRole("button", { name: "Preview" }));
  expect(screen.getByTestId("note-preview").textContent).toContain("<script>");
  expect(document.querySelector("script")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Rename / move" }));
  await user.clear(screen.getByLabelText("New path"));
  await user.type(screen.getByLabelText("New path"), "Notes/renamed.md");
  await user.click(screen.getByRole("button", { name: "Apply rename" }));
  await screen.findByText("Renamed on disk");
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Move to trash",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Move to trash" }));
  await screen.findByText("Moved to trash");
  await user.click(screen.getByRole("button", { name: /Trash/ }));
  await user.click(
    await screen.findByRole("button", { name: "Restore Notes/renamed.md" }),
  );
  await screen.findByText("Restored to disk");
  await user.click(screen.getByRole("button", { name: "Files" }));
  await user.click(
    await screen.findByRole("button", { name: "Notes/renamed.md" }),
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toContain("My note"),
  );
});
test("unsaved X drafts survive theme and filter, blocked navigation and stale-write conflicts", async () => {
  const user = userEvent.setup();
  const { unmount } = render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "conflict.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "my draft");
  await user.click(screen.getByRole("button", { name: /appearance/ }));
  await user.type(screen.getByLabelText("Filter paths"), "other");
  expect((editor as HTMLTextAreaElement).value).toBe("my draft");
  await user.click(screen.getByRole("button", { name: "Today" }));
  const leave = await screen.findByRole("alertdialog");
  expect(leave.textContent).toContain("Leave Notes");
  await user.click(screen.getByRole("button", { name: "Stay" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(
    screen.getByRole("button", { name: "Notes" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(screen.getByLabelText("Markdown editor")).toBe(editor);
  const note = await (await fetch("/api/file?path=conflict.md")).json();
  await fetch("/api/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...note, content: "external edit" }),
  });
  await user.click(screen.getByRole("button", { name: "Save note" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Note changed",
  );
  expect((editor as HTMLTextAreaElement).value).toBe("my draft");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await user.click(screen.getByRole("button", { name: "Reload from disk" }));
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toBe("external edit"),
  );
  unmount();
});
test("clicking the active X Workspace preserves the unsaved navigation guard", async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "draft.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "Keep this unsaved draft");
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Today" }));
  expect(await screen.findByRole("alertdialog")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Stay" }));
  expect(screen.getByLabelText("Markdown editor")).toBe(editor);
  expect((editor as HTMLTextAreaElement).value).toBe("Keep this unsaved draft");
});
test("rename submission refuses edits made after opening the rename form", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "original.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Rename / move",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Rename / move" }));
  await user.clear(screen.getByLabelText("New path"));
  await user.type(screen.getByLabelText("New path"), "renamed.md");
  await user.type(editor, "Keep this unsaved draft");
  await user.click(screen.getByRole("button", { name: "Apply rename" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Save before renaming",
  );
  expect(
    (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
  ).toBe("Keep this unsaved draft");
  expect(screen.getByRole("heading", { name: "original.md" })).toBeTruthy();
  expect((screen.getByLabelText("New path") as HTMLInputElement).value).toBe(
    "renamed.md",
  );
  expect(screen.getByText("● Unsaved changes")).toBeTruthy();
  const original = await fetch("/api/file?path=original.md");
  expect(original.status).toBe(200);
  expect((await original.json()).content).toBe("");
  expect((await fetch("/api/file?path=renamed.md")).status).toBe(404);
});
test("projects workspace adds and advances tasks, links notes, gates completion and archives reversibly", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Notes/brief.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  await screen.findByRole("heading", { name: "Notes/brief.md" });

  await user.click(screen.getByRole("button", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Ship projects");
  await user.selectOptions(screen.getByLabelText("Initial status"), "active");
  await user.click(screen.getByRole("button", { name: "Create project" }));
  await screen.findByRole("heading", { name: "Ship projects" });
  expect(screen.getByText(/No outcome yet/)).toBeTruthy();

  await user.type(screen.getByLabelText("New task title"), "First task");
  await user.click(screen.getByRole("button", { name: "Add task" }));
  await screen.findByText("Task added to Kanban.");
  await user.click(await screen.findByRole("button", { name: "Add brief" }));
  await user.type(screen.getByLabelText(/Brief for/), "Do the work");
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await user.click(await screen.findByRole("button", { name: "Ready" }));
  await user.click(await screen.findByRole("button", { name: "Start" }));
  await user.click(await screen.findByRole("button", { name: "Complete…" }));
  await user.type(screen.getByLabelText(/Outcome for/), "Done by hand");
  await user.click(screen.getByRole("button", { name: "Mark done" }));
  await screen.findByText(/Done by hand/);

  await user.click(screen.getByRole("button", { name: "Completed" }));
  expect((await screen.findByRole("alert")).textContent).toContain("outcome");
  await user.type(screen.getByLabelText(/Outcome/), "Verified by hand");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  const completed = screen.getByRole("button", { name: "Completed" });
  await waitFor(() =>
    expect((completed as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(completed);
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Completed" })
        .getAttribute("aria-pressed"),
    ).toBe("true"),
  );

  await user.click(screen.getByRole("button", { name: "Archive" }));
  await screen.findByText(/Project archived/);
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Ship projects" })).toBeNull(),
  );
  await user.click(screen.getByLabelText(/Show archived/));
  await user.click(await screen.findByRole("button", { name: "Restore" }));
  await screen.findByText("Project restored.");

  const linkSelect = screen.getByLabelText(/Link an existing note/);
  await waitFor(() =>
    expect((linkSelect as HTMLSelectElement).disabled).toBe(false),
  );
  await user.selectOptions(linkSelect, "Notes/brief.md");
  const linkButton = screen.getByRole("button", { name: "Link note" });
  await waitFor(() =>
    expect((linkButton as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(linkButton);
  await user.click(await screen.findByRole("button", { name: "Open in X ↗" }));
  expect(
    await screen.findByRole("heading", { name: "Notes/brief.md" }),
  ).toBeTruthy();
  expect(
    (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
  ).toBe("");
});
test("projects search and status filters narrow the workspace list", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  for (const [title, status] of [
    ["Alpha launch", "active"],
    ["Beta cleanup", "planned"],
  ] as const) {
    await user.click(
      await screen.findByRole("button", { name: "New project" }),
    );
    await user.type(screen.getByLabelText("Project title"), title);
    await user.selectOptions(screen.getByLabelText("Initial status"), status);
    await user.click(screen.getByRole("button", { name: "Create project" }));
    await screen.findByRole("heading", { name: title });
  }
  await user.type(screen.getByLabelText("Filter projects"), "beta");
  expect(screen.queryByText("Alpha launch")).toBeNull();
  expect(screen.getAllByText("Beta cleanup").length).toBeGreaterThan(0);
  await user.clear(screen.getByLabelText("Filter projects"));
  await user.click(screen.getByRole("button", { name: "Filter: Planned" }));
  expect(screen.queryByText("Alpha launch")).toBeNull();
  expect(screen.getAllByText("Beta cleanup").length).toBeGreaterThan(0);
});
test("task UI carries prepared brief into explicitly simulated Work and records a verified outcome", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Kanban" }));
  await user.click(screen.getByRole("button", { name: "New task" }));
  await user.type(screen.getByLabelText("Task title"), "Ship vertical slice");
  await user.type(screen.getByLabelText(/Brief/), "Verify editable filesystem");
  await user.click(screen.getByRole("button", { name: "Create task" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Edit / move" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Edit / move" }));
  await user.selectOptions(screen.getByLabelText("Status"), "ready");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await user.click(await screen.findByRole("button", { name: "Open Work ↗" }));
  expect(
    await screen.findByText("Simulation only", { exact: false }),
  ).toBeTruthy();
  expect(
    (screen.getByLabelText("Work brief") as HTMLTextAreaElement).value,
  ).toBe("Verify editable filesystem");
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText(/SIMULATION — no agent ran/);
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Edit / move" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Edit / move" }));
  await user.selectOptions(screen.getByLabelText("Status"), "doing");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Edit / move" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Edit / move" }));
  await user.selectOptions(screen.getByLabelText("Status"), "done");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  expect((await screen.findByRole("alert")).textContent).toContain("outcome");
  await user.type(
    screen.getByLabelText(/Outcome/),
    "All acceptance checks passed manually",
  );
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await screen.findByText("✓ All acceptance checks passed manually");
});

async function createTaskFixture(
  title: string,
  brief: string,
  status: "inbox" | "ready" | "doing" = "ready",
) {
  const created = (await (
    await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, brief }),
    })
  ).json()) as { id: string; revision: number };
  if (status === "inbox") return created;
  const response = await fetch("/api/tasks/" + created.id, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision: created.revision, status }),
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as typeof created & { status: string };
}

async function getTaskFixture(id: string) {
  return (await (await fetch("/api/tasks")).json()) as Array<{
    id: string;
    status: string;
    outcome: string;
    brief: string;
    revision: number;
  }>;
}

async function createProjectFixture(
  title: string,
  taskIds: string[] = [],
  outcome = "",
) {
  return (await (
    await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        outcome,
        status: "active",
        taskIds,
        notePaths: [],
      }),
    })
  ).json()) as { id: string; revision: number; archivedAt: string | null };
}

test("inboxTasksAreNotReportedAllDone", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Inbox only", "", "inbox");
  await createProjectFixture(
    "Inbox project",
    [task.id],
    "A project with only inbox work",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Inbox project" });
  expect(screen.queryByText(/All linked tasks are done/)).toBeNull();
  expect(screen.getByText(/still in Inbox/)).toBeTruthy();
});

test("projectActionsStayInPlace", async () => {
  const user = userEvent.setup();
  await createProjectFixture("Other project", [], "Other");
  const project = await createProjectFixture(
    "Stable project",
    [],
    "Keep the detail pane selected",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Stable project/ }),
  );
  await screen.findByRole("heading", { name: "Stable project" });

  await user.click(screen.getByRole("button", { name: "Active" }));
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Active" })
        .getAttribute("aria-pressed"),
    ).toBe("true"),
  );
  expect(screen.getByRole("heading", { name: "Stable project" })).toBeTruthy();

  await user.type(screen.getByLabelText("New task title"), "In place task");
  await user.click(screen.getByRole("button", { name: "Add task" }));
  await screen.findByText("Task added to Kanban.");
  expect(screen.getByRole("heading", { name: "Stable project" })).toBeTruthy();
  expect(
    screen
      .getByRole("button", { name: /Stable project/ })
      .getAttribute("aria-current"),
  ).toBe("true");
  expect(new URLSearchParams(window.location.search).get("surface")).toBe(
    "Projects",
  );
  const projects = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
    taskIds: string[];
  }>;
  expect(projects.find((item) => item.id === project.id)?.taskIds).toHaveLength(
    1,
  );
});

test("workCompletesWithRequiredOutcome", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Complete me",
    "Finish the verified slice",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Complete me" });

  await user.click(screen.getByRole("button", { name: "Complete task" }));
  expect((await screen.findByRole("alert")).textContent).toContain("outcome");
  let tasks = await getTaskFixture(task.id);
  expect(tasks.find((item) => item.id === task.id)?.status).toBe("ready");

  await user.type(
    screen.getByLabelText(/Verified outcome/),
    "Checked the rendered result by hand",
  );
  await user.click(screen.getByRole("button", { name: "Complete task" }));
  await screen.findByText(/Task completed and moved to Done/);
  tasks = await getTaskFixture(task.id);
  const done = tasks.find((item) => item.id === task.id);
  expect(done?.status).toBe("done");
  expect(done?.outcome).toBe("Checked the rendered result by hand");
  expect(screen.getAllByText(/Done/).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Complete task" })).toBeNull();
});

test("simulationDoesNotCompleteTask", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Simulate only",
    "Inspect a deterministic checklist",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Simulate only" });
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText(/SIMULATION — no agent ran/);
  expect(screen.getAllByText(/never marks a task Done/).length).toBeGreaterThan(
    0,
  );
  const tasks = await getTaskFixture(task.id);
  const stillReady = tasks.find((item) => item.id === task.id);
  expect(stillReady?.status).toBe("ready");
  expect(stillReady?.outcome).toBe("");
});

test("taskBriefDraftSurvivesNavigation", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Draft task",
    "Original committed brief",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Draft task" });
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Draft brief survives a surface change");
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(await screen.findByRole("button", { name: "Edit / move" }));
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Draft brief survives a surface change",
  );
  await user.click(screen.getByRole("button", { name: "Work" }));
  expect(
    (screen.getByLabelText("Work brief") as HTMLTextAreaElement).value,
  ).toBe("Draft brief survives a surface change");
  const tasks = await getTaskFixture(task.id);
  expect(tasks.find((item) => item.id === task.id)?.brief).toBe(
    "Original committed brief",
  );
});

test("projectDraftsSurviveNavigation", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Draft project");
  await user.type(
    screen.getByLabelText(/Outcome/),
    "A draft outcome is not lost",
  );
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(screen.getByRole("button", { name: "Projects" }));
  expect(
    (screen.getByLabelText("Project title") as HTMLInputElement).value,
  ).toBe("Draft project");
  expect((screen.getByLabelText(/Outcome/) as HTMLTextAreaElement).value).toBe(
    "A draft outcome is not lost",
  );
});

test("archivingOffersUndoWithoutCascade", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Linked task",
    "Keep this task independent",
    "ready",
  );
  const project = await createProjectFixture(
    "Archive stable project",
    [task.id],
    "Archive without touching links",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Archive stable project" });
  const before = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );

  await user.click(screen.getByRole("button", { name: "Archive" }));
  await screen.findByText(/Project archived/);
  expect(screen.getByRole("button", { name: "Undo" })).toBeTruthy();
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Archive stable project" }),
    ).toBeNull(),
  );
  const afterArchive = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );
  expect(afterArchive?.status).toBe(before?.status);
  expect(afterArchive?.revision).toBe(before?.revision);
  const archived = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
    archivedAt: string | null;
  }>;
  expect(
    archived.find((item) => item.id === project.id)?.archivedAt,
  ).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Undo" }));
  await screen.findByText("Project restored.");
  await screen.findByRole("heading", { name: "Archive stable project" });
  const restored = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
    archivedAt: string | null;
  }>;
  expect(
    restored.find((item) => item.id === project.id)?.archivedAt,
  ).toBeNull();
  const afterUndo = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );
  expect(afterUndo?.status).toBe(before?.status);
  expect(afterUndo?.revision).toBe(before?.revision);
});

test("deletingAnArchivedProjectUsesAccessibleConfirmation", async () => {
  const user = userEvent.setup();
  const confirm = vi.spyOn(window, "confirm");
  const project = await createProjectFixture(
    "Delete after archive",
    [],
    "Delete only the metadata",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Delete after archive" });
  await user.click(screen.getByRole("button", { name: "Archive" }));
  await screen.findByText(/Project archived/);
  await user.click(screen.getByLabelText(/Show archived/));
  await screen.findByRole("heading", { name: "Delete after archive" });

  const trigger = screen.getByRole("button", {
    name: "Delete permanently",
  });
  trigger.focus();
  await user.click(trigger);
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Delete this project?");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  expect(confirm).not.toHaveBeenCalled();

  await user.click(trigger);
  await screen.findByRole("alertdialog");
  await user.click(screen.getByRole("button", { name: "Delete project" }));
  await screen.findByText("Project deleted. Tasks and notes remain.");
  const projects = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
  }>;
  expect(projects.some((item) => item.id === project.id)).toBe(false);
});
