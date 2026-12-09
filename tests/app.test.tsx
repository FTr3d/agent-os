// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import { api } from "../src/api";
import App from "../src/App";
import { DraftStore } from "../src/drafts";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: string, server: Server;
const nativeFetch = globalThis.fetch;
beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  DraftStore.clearAll();
  root = await mkdtemp(join(tmpdir(), "agent-os-ui-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await nativeFetch(base + "/health");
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
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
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
  const cancelTrash = await screen.findByRole("alertdialog");
  expect(cancelTrash.textContent).toContain("Move note to trash?");
  await user.click(within(cancelTrash).getByRole("button", { name: "Keep note" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(
    screen.getByRole("heading", { name: "Notes/renamed.md" }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Move to trash" }));
  const trashDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(trashDialog).getByRole("button", { name: "Move to trash" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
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
  await user.click(await screen.findByRole("button", { name: "Utilities" }));
  const utilityMenu = await screen.findByRole("dialog", {
    name: "Workspace menu",
  });
  await user.click(
    within(utilityMenu).getByRole("button", { name: /appearance/ }),
  );
  await user.keyboard("{Escape}");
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
  const reloadDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(reloadDialog).getByRole("button", { name: "Discard changes" }),
  );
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
  await chooseSelect(user, "Initial status", "Active");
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

  // Status stays editable behind the dot-and-word menu trigger.
  const statusTrigger = () =>
    screen.getByRole("button", { name: /Change project status/ });
  expect(statusTrigger().getAttribute("aria-haspopup")).toBe("menu");
  expect(statusTrigger().textContent).toBe("Active");
  await user.click(statusTrigger());
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Completed" }),
  );
  // Completing without an outcome is refused with the same reason.
  expect((await screen.findByRole("alert")).textContent).toContain("outcome");
  await user.type(screen.getByLabelText(/Outcome/), "Verified by hand");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Save project" })).toBeNull(),
  );
  expect(statusTrigger().textContent).toBe("Active");
  await waitFor(() =>
    expect(
      (screen.getByRole("button", {
        name: /Change project status/,
      }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  await user.click(statusTrigger());
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Completed" }),
  );
  await waitFor(() => expect(statusTrigger().textContent).toBe("Completed"));

  const archiveButton = await screen.findByRole("button", { name: "Archive" });
  await waitFor(() =>
    expect((archiveButton as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(archiveButton);
  await screen.findByText(/Project archived/);
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Ship projects" })).toBeNull(),
  );
  await user.click(screen.getByLabelText(/Show archived/));
  await user.click(await screen.findByRole("button", { name: "Restore" }));
  await screen.findByText("Project restored.");

  await chooseSelect(user, "Link an existing note", "Notes/brief.md");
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
    await chooseSelect(
      user,
      "Initial status",
      status === "active" ? "Active" : "Planned",
    );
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
  await chooseSelect(user, "Status", "Ready");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await user.click(await screen.findByRole("button", { name: "Open Work ↗" }));
  expect(screen.queryByText("Simulated output — no agent ran.")).toBeNull();
  expect(
    (screen.getByLabelText("Work brief") as HTMLTextAreaElement).value,
  ).toBe("Verify editable filesystem");
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText("Simulated output — no agent ran.");
  // The adapter's own prefix is merged into the single presentation sentence.
  expect(screen.queryByText(/SIMULATION — no agent ran/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Edit / move" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Edit / move" }));
  await chooseSelect(user, "Status", "In progress");
  await user.click(screen.getByRole("button", { name: "Save task" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Edit / move" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Edit / move" }));
  await chooseSelect(user, "Status", "Done");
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

async function chooseSelect(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
) {
  const trigger = screen.getByRole("combobox", { name: label });
  await waitFor(() =>
    expect((trigger as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(trigger);
  const item = await screen.findByRole("option", { name: option });
  item.focus();
  await user.keyboard("{Enter}");
  // jsdom never runs the CSS exit animation Radix's Presence waits for. Fire a
  // matching animationend event so the portal really unmounts and releases its
  // scroll lock/aria-hidden layer before the next accessible query.
  const content = document.querySelector('[data-slot="select-content"]');
  if (content) {
    const event = new Event("animationend", { bubbles: true });
    Object.defineProperty(event, "animationName", {
      value:
        (content instanceof HTMLElement &&
          getComputedStyle(content).animationName) ||
        "",
    });
    content.dispatchEvent(event);
    await waitFor(() => expect(content.isConnected).toBe(false));
  }
}

function deferNextFetch(match: (input: string, init?: RequestInit) => boolean) {
  const original = globalThis.fetch;
  let releaseGate = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let markSeen = () => {};
  const seen = new Promise<void>((resolve) => {
    markSeen = resolve;
  });
  let used = false;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (!used && match(input, init)) {
      used = true;
      markSeen();
      await gate;
    }
    return original(input, init);
  });
  return {
    seen,
    release: () => releaseGate(),
    restore: () => vi.stubGlobal("fetch", original),
  };
}

function failNextFetch(
  match: (input: string, init?: RequestInit) => boolean,
  status = 409,
  message = "Task changed; reload the latest revision",
) {
  const original = globalThis.fetch;
  let used = false;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (!used && match(input, init)) {
      used = true;
      return new Response(JSON.stringify({ error: message }), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }
    return original(input, init);
  });
  return { restore: () => vi.stubGlobal("fetch", original) };
}

function mockPhoneLayout() {
  return vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: query.includes("max-width: 760px"),
        media: query,
        onchange: null,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {
          return false;
        },
      }) as unknown as MediaQueryList,
  );
}

function dispatchUnload() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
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
  // A status change through the menu keeps the detail pane in place.
  const statusTrigger = () =>
    screen.getByRole("button", { name: /Change project status/ });
  await waitFor(() =>
    expect(
      (statusTrigger() as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  expect(statusTrigger().textContent).toBe("Active");
  await user.click(statusTrigger());
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Paused" }),
  );
  await waitFor(() => expect(statusTrigger().textContent).toBe("Paused"));
  expect(screen.getByRole("heading", { name: "Stable project" })).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
    project.id,
  );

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
    status: string;
    taskIds: string[];
  }>;
  const persisted = projects.find((item) => item.id === project.id);
  expect(persisted?.status).toBe("paused");
  expect(persisted?.taskIds).toHaveLength(1);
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
  await screen.findByText("Simulated output — no agent ran.");
  expect(screen.getAllByText(/never marks a task Done/).length).toBeGreaterThan(
    0,
  );
  const tasks = await getTaskFixture(task.id);
  const stillReady = tasks.find((item) => item.id === task.id);
  expect(stillReady?.status).toBe("ready");
  expect(stillReady?.outcome).toBe("");
});

test("workOutputHidesTheSimulationSentenceForNonSimulatedResults", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Real driver",
    "Inspect with a real adapter",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Real driver" });
  // A real driver reports simulated: false; stub its simulate response.
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (
      typeof input === "string" &&
      input.includes(`/api/tasks/${task.id}/simulate`) &&
      init?.method === "POST"
    ) {
      return new Response(
        JSON.stringify({
          taskId: task.id,
          title: "Real driver",
          brief: "Inspect with a real adapter",
          output: "Real adapter output\nSecond line",
          simulated: false,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return original(input, init);
  });
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText(/Real adapter output/);
  expect(screen.queryByText("Simulated output — no agent ran.")).toBeNull();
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
  const showArchived = screen.getByRole("checkbox", {
    name: /Show archived/,
  });
  await user.click(showArchived);
  await waitFor(() =>
    expect(showArchived.getAttribute("aria-checked")).toBe("true"),
  );

  const trigger = await screen.findByRole(
    "button",
    {
      name: "Delete permanently",
    },
    { timeout: 3000 },
  );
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

test("saveKeepsEditsTypedWhileTheBriefPatchIsPending", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Pending brief",
    "Committed brief",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Pending brief" });
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Submitted A");
  const delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${task.id}`) && init?.method === "PATCH",
  );
  const saving = user.click(screen.getByRole("button", { name: "Save brief" }));
  await delayed.seen;
  await user.clear(brief);
  await user.type(brief, "Newer A edit during pending save");
  delayed.release();
  await saving;
  await screen.findByText(/newer edits are kept unsaved/i);
  expect(
    (screen.getByLabelText("Work brief") as HTMLTextAreaElement).value,
  ).toBe("Newer A edit during pending save");
  expect(DraftStore.get(`task-workflows:task:${task.id}:brief`)).toBe(
    "Newer A edit during pending save",
  );
  const saved = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );
  expect(saved?.brief).toBe("Submitted A");
});

test("completionKeepsAnOutcomeEditedWhileDoneIsPending", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Pending outcome",
    "Committed brief",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Pending outcome" });
  const outcome = screen.getByLabelText(
    /Verified outcome/,
  ) as HTMLTextAreaElement;
  await user.type(outcome, "Submitted outcome");
  const delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${task.id}`) &&
      init?.method === "PATCH" &&
      String(init.body).includes('"status":"done"'),
  );
  const completing = user.click(
    screen.getByRole("button", { name: "Complete task" }),
  );
  await delayed.seen;
  await user.clear(outcome);
  await user.type(outcome, "Newer outcome while pending");
  delayed.release();
  await completing;
  await screen.findByText(/newer edits are kept unsaved/i);
  const saved = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );
  expect(saved?.status).toBe("done");
  expect(saved?.outcome).toBe("Submitted outcome");
  expect(DraftStore.get(`task-workflows:task:${task.id}:outcome`)).toBe(
    "Newer outcome while pending",
  );
  expect(screen.getByText(/newer unsaved outcome/i)).toBeTruthy();
});

test("projectSaveKeepsNewerEditsWhilePending", async () => {
  const user = userEvent.setup();
  const project = await createProjectFixture(
    "Pending project",
    [],
    "Committed outcome",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Pending project/ }),
  );
  await user.click(screen.getByRole("button", { name: "Edit details" }));
  const title = screen.getByLabelText("Project title") as HTMLInputElement;
  await user.clear(title);
  await user.type(title, "Submitted project title");
  const projectDelay = deferNextFetch(
    (input, init) =>
      input.includes(`/api/projects/${project.id}`) && init?.method === "PUT",
  );
  const savingProject = user.click(
    screen.getByRole("button", { name: "Save project" }),
  );
  await projectDelay.seen;
  await user.clear(title);
  await user.type(title, "Newer project title");
  projectDelay.release();
  await savingProject;
  await screen.findByText(/newer edits are kept unsaved/i);
  expect(
    (screen.getByLabelText("Project title") as HTMLInputElement).value,
  ).toBe("Newer project title");
  const projects = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
    title: string;
  }>;
  expect(projects.find((item) => item.id === project.id)?.title).toBe(
    "Submitted project title",
  );
});

test("kanbanSaveKeepsNewerEditsWhilePending", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Pending task",
    "Committed task brief",
    "ready",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Kanban" }));
  await user.click(await screen.findByRole("button", { name: "Edit / move" }));
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Submitted kanban brief");
  const taskDelay = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${task.id}`) && init?.method === "PATCH",
  );
  const savingTask = user.click(
    screen.getByRole("button", { name: "Save task" }),
  );
  await taskDelay.seen;
  await user.clear(brief);
  await user.type(brief, "Newer kanban brief");
  taskDelay.release();
  await savingTask;
  await screen.findByText(/newer edits are kept unsaved/i);
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Newer kanban brief",
  );
  const tasks = await getTaskFixture(task.id);
  expect(tasks.find((item) => item.id === task.id)?.brief).toBe(
    "Submitted kanban brief",
  );
});

test("quickAddAndNewNoteDraftsAreOwnedPerProjectAndProtected", async () => {
  const user = userEvent.setup();
  const alpha = await createProjectFixture("Alpha project", [], "Alpha");
  const beta = await createProjectFixture("Beta project", [], "Beta");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Alpha project/ }),
  );
  await user.type(screen.getByLabelText("New task title"), "A-only task");
  expect(dispatchUnload()).toBe(true);
  await user.click(await screen.findByRole("button", { name: /Beta project/ }));
  expect(
    (screen.getByLabelText("New task title") as HTMLInputElement).value,
  ).toBe("");
  expect(
    (screen.getByRole("button", { name: "Add task" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  dispatchUnload();
  await user.click(
    await screen.findByRole("button", { name: /Alpha project/ }),
  );
  expect(
    (screen.getByLabelText("New task title") as HTMLInputElement).value,
  ).toBe("A-only task");
  await user.click(screen.getByRole("button", { name: "Add task" }));
  await screen.findByText("Task added to Kanban.");
  const projects = (await (await fetch("/api/projects")).json()) as Array<{
    id: string;
    taskIds: string[];
  }>;
  expect(projects.find((item) => item.id === alpha.id)?.taskIds).toHaveLength(
    1,
  );
  expect(projects.find((item) => item.id === beta.id)?.taskIds).toHaveLength(0);

  const newNote = screen.getByRole("button", { name: "New note" });
  await waitFor(() =>
    expect((newNote as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(newNote);
  const notePath = screen.getByLabelText("Note path") as HTMLInputElement;
  expect(notePath.value).toBe("Projects/alpha-project.md");
  await user.clear(notePath);
  await user.type(notePath, "Projects/alpha-custom.md");
  await user.click(await screen.findByRole("button", { name: /Beta project/ }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  expect((screen.getByLabelText("Note path") as HTMLInputElement).value).toBe(
    "Projects/beta-project.md",
  );
  await user.click(
    await screen.findByRole("button", { name: /Alpha project/ }),
  );
  await user.click(screen.getByRole("button", { name: "New note" }));
  expect((screen.getByLabelText("Note path") as HTMLInputElement).value).toBe(
    "Projects/alpha-custom.md",
  );
});

test("lateSimulationResultsDoNotLeakAfterBriefEditOrTaskChange", async () => {
  const user = userEvent.setup();
  const first = await createTaskFixture("Simulation A", "Brief A", "ready");
  const second = await createTaskFixture("Simulation B", "Brief B", "ready");
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(first.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Simulation A" });

  let delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${first.id}/simulate`) &&
      init?.method === "POST",
  );
  let running = user.click(
    screen.getByRole("button", { name: "Run simulated Work" }),
  );
  await delayed.seen;
  expect(
    (
      screen.getByRole("combobox", {
        name: "Prepared task",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Edited while simulation pending");
  delayed.release();
  await running;
  expect(screen.queryByText("Simulated output — no agent ran.")).toBeNull();
  delayed.restore();

  await act(async () => {
    window.history.replaceState(
      {},
      "",
      "/?surface=Work&entityId=" + encodeURIComponent(second.id),
    );
    window.dispatchEvent(new Event("popstate"));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await screen.findByRole("heading", { name: "Simulation B" });
  delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${second.id}/simulate`) &&
      init?.method === "POST",
  );
  running = user.click(
    screen.getByRole("button", { name: "Run simulated Work" }),
  );
  await delayed.seen;
  await act(async () => {
    window.history.replaceState(
      {},
      "",
      "/?surface=Work&entityId=" + encodeURIComponent(first.id),
    );
    window.dispatchEvent(new Event("popstate"));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  await screen.findByRole("heading", { name: "Simulation A" });
  delayed.release();
  await running;
  expect(screen.queryByText("Simulated output — no agent ran.")).toBeNull();
});

test("globalUnloadGuardFollowsUnmountedEntityDraftsButNotResumeMetadata", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Guard task", "Guard brief", "ready");
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Guard task" });
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Hidden guard draft");
  await user.click(screen.getByRole("button", { name: "Today" }));
  expect(dispatchUnload()).toBe(true);
  expect(DraftStore.hasUnsaved()).toBe(true);

  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(await screen.findByRole("button", { name: "Edit / move" }));
  expect(dispatchUnload()).toBe(true);
  await act(async () => {
    DraftStore.clearAll();
  });
  expect(dispatchUnload()).toBe(false);
  expect(DraftStore.hasUnsaved()).toBe(false);
});

test("projectsSelectionFiltersAndWorkOriginRoundTripThroughTheUrl", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Origin task", "Origin brief", "ready");
  const project = await (
    await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: "Origin project",
        outcome: "Ship origin",
        status: "active",
        taskIds: [task.id],
        notePaths: [],
      }),
    })
  ).json();
  window.history.replaceState(
    {},
    "",
    `/?surface=Projects&workspaceId=ws_origin&entityId=${encodeURIComponent(project.id)}&filter=active&query=Origin`,
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Origin project" });
  expect(
    screen
      .getByRole("button", { name: "Filter: Active" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Origin");
  await user.click(screen.getAllByRole("button", { name: "Open Work ↗" })[0]);
  const workParams = new URLSearchParams(window.location.search);
  expect(workParams.get("surface")).toBe("Work");
  expect(workParams.get("origin")).toBe("Projects");
  expect(workParams.get("originId")).toBe(project.id);
  expect(workParams.get("originFilter")).toBe("active");
  expect(workParams.get("originQuery")).toBe("Origin");
  expect(workParams.get("workspaceId")).toBe("ws_origin");
  expect(
    await screen.findByRole("button", { name: /Back to Projects/ }),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: /Back to Projects/ }));
  const returned = new URLSearchParams(window.location.search);
  expect(returned.get("surface")).toBe("Projects");
  expect(returned.get("entityId")).toBe(project.id);
  expect(returned.get("filter")).toBe("active");
  expect(returned.get("query")).toBe("Origin");
  expect(returned.get("workspaceId")).toBe("ws_origin");
  await screen.findByRole("heading", { name: "Origin project" });
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Origin");
});

test("phoneProjectsUseListThenDetailWithAWorkingBackAction", async () => {
  const user = userEvent.setup();
  const project = await createProjectFixture("Phone project", [], "Phone");
  mockPhoneLayout();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  expect(screen.queryByRole("heading", { name: "Phone project" })).toBeNull();
  await user.click(
    await screen.findByRole("button", { name: /Phone project/ }),
  );
  await screen.findByRole("heading", { name: "Phone project" });
  await user.click(screen.getByRole("button", { name: "← Projects" }));
  expect(screen.queryByRole("heading", { name: "Phone project" })).toBeNull();
  expect(screen.getByRole("button", { name: /Phone project/ })).toBeTruthy();
  expect(project.id).toBeTruthy();
});

test("phoneWorkUsesOneSemanticPaneAtATime", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Phone work",
    "Phone work brief",
    "ready",
  );
  mockPhoneLayout();
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Phone work" });
  expect(screen.getByLabelText("Work brief")).toBeTruthy();
  expect(screen.queryByText("Simulated output — no agent ran.")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText("Simulated output — no agent ran.");
  expect(screen.queryByLabelText("Work brief")).toBeNull();
  expect(screen.getByText("Simulated output — no agent ran.")).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: /Back to brief & outcome/ }),
  );
  expect(screen.getByLabelText("Work brief")).toBeTruthy();
});

test("readyCompletionConflictReportsPartialProgressWithoutClaimingRollback", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Partial completion",
    "Committed brief",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Partial completion" });
  await user.type(
    screen.getByLabelText(/Verified outcome/),
    "Outcome that cannot finish",
  );
  const failure = failNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${task.id}`) &&
      init?.method === "PATCH" &&
      String(init.body).includes('"status":"done"'),
  );
  await user.click(screen.getByRole("button", { name: "Complete task" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("remains In progress");
  expect(screen.queryByText(/Task completed and moved to Done/)).toBeNull();
  expect(screen.getAllByText(/In progress/).length).toBeGreaterThan(0);
  expect(DraftStore.get(`task-workflows:task:${task.id}:outcome`)).toBe(
    "Outcome that cannot finish",
  );
  const saved = (await getTaskFixture(task.id)).find(
    (item) => item.id === task.id,
  );
  expect(saved?.status).toBe("doing");
  expect(saved?.outcome).toBe("");
  failure.restore();
});

test("projectsFiltersSurviveSurfaceNavigationAndBrowserBack", async () => {
  const user = userEvent.setup();
  await createProjectFixture("Alpha filter", [], "Alpha");
  await createProjectFixture("Beta filter", [], "Beta");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: "Filter: Planned" }),
  );
  await user.type(screen.getByLabelText("Filter projects"), "Beta");
  expect(new URLSearchParams(window.location.search).get("filter")).toBe(
    "planned",
  );
  expect(new URLSearchParams(window.location.search).get("query")).toBe("Beta");

  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Kanban",
    ),
  );
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Projects",
    ),
  );
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Beta");
  expect(
    screen
      .getByRole("button", { name: "Filter: Planned" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});
test("markdown preview renders rich notes and resolved wikilinks open the note path", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));

  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Target.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  await screen.findByRole("heading", { name: "Target.md" });
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "New note" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );

  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Source.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  await screen.findByRole("heading", { name: "Source.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  const source =
    "# Heading\n\nSee [[Target]] and **bold** with <script>alert(1)</script>.";
  fireEvent.change(editor, { target: { value: source } });
  expect((editor as HTMLTextAreaElement).value).toBe(source);
  await waitFor(() =>
    expect(screen.getByText("● Unsaved changes")).toBeTruthy(),
  );
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Save note" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Save note" }));
  await screen.findByText("Saved to disk");
  expect((editor as HTMLTextAreaElement).value).toContain("# Heading");

  await user.click(screen.getByRole("button", { name: "Preview" }));
  const preview = screen.getByTestId("note-preview");
  expect(
    within(preview).getByRole("heading", { level: 1, name: "Heading" }),
  ).toBeTruthy();
  expect(within(preview).getByText("bold").tagName).toBe("STRONG");
  expect(preview.textContent).toContain("<script>");
  expect(document.querySelector("script")).toBeNull();

  const wikiLink = within(preview).getByRole("link", { name: "Target" });
  expect(wikiLink.getAttribute("data-wikilink-path")).toBe("Target.md");
  await user.click(wikiLink);
  expect(
    await screen.findByRole("heading", { name: "Target.md" }),
  ).toBeTruthy();
  expect(new URLSearchParams(window.location.search).get("path")).toBe(
    "Target.md",
  );
});
test("a confirmed surface switch keeps the unsaved draft when Notes returns", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Draft.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "half-written thought");

  await user.click(screen.getByRole("button", { name: "Today" }));
  const leaveDialog = await screen.findByRole("alertdialog");
  expect(leaveDialog.textContent).toContain("Leave Notes");
  await user.click(
    within(leaveDialog).getByRole("button", { name: "Leave Notes" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  const returned = await screen.findByLabelText("Markdown editor");
  expect((returned as HTMLTextAreaElement).value).toBe(
    "half-written thought",
  );
  expect(screen.getByText("● Unsaved changes")).toBeTruthy();
});
test("the folder tree collapses distinct folders and filters cleanly by path", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));

  await user.click(screen.getByRole("button", { name: "New folder" }));
  await user.type(screen.getByLabelText("Folder path"), "Projects");
  await user.click(screen.getByRole("button", { name: "Create folder" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "New note" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "Projects/Inside.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  await screen.findByRole("heading", { name: "Projects/Inside.md" });

  await user.click(
    await screen.findByRole("button", { name: "Collapse folder Projects" }),
  );
  expect(
    screen.getByRole("button", { name: "Expand folder Projects" }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Projects/Inside.md" }),
  ).toBeNull();

  await user.click(
    screen.getByRole("button", { name: "Expand folder Projects" }),
  );
  expect(
    await screen.findByRole("button", { name: "Projects/Inside.md" }),
  ).toBeTruthy();

  const pathFilter = screen.getByLabelText("Filter paths");
  await user.type(pathFilter, "zzz");
  expect(screen.getByText(/No note paths match/)).toBeTruthy();
  await user.clear(pathFilter);
  expect(
    await screen.findByRole("button", { name: "Projects/Inside.md" }),
  ).toBeTruthy();
});
test("content search failures are visible and separate from the path filter", async () => {
  const user = userEvent.setup();
  const search = vi
    .spyOn(api, "searchNotes")
    .mockRejectedValue(new Error("Search index unavailable"));
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  expect(screen.getByLabelText("Filter paths")).toBeTruthy();
  await user.type(screen.getByLabelText("Search note contents"), "missing");
  const alert = await screen.findByRole("alert", {}, { timeout: 2500 });
  expect(alert.textContent).toContain(
    "Content search failed: Search index unavailable",
  );
  expect(screen.getByText("Content matches", { exact: false })).toBeTruthy();
  search.mockRestore();
});

test("leaving Work while a brief save is pending does not replay its navigation", async () => {
  const user = userEvent.setup();
  const first = await createTaskFixture("Late task A", "Committed A", "ready");
  const second = await createTaskFixture("Work task B", "Brief B", "ready");
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(first.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Late task A" });
  const brief = screen.getByLabelText("Work brief") as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Late A brief");
  const delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${first.id}`) && init?.method === "PATCH",
  );
  await user.click(screen.getByRole("button", { name: "Save brief" }));
  await delayed.seen;

  await user.click(screen.getByRole("button", { name: "Kanban" }));
  const card = (
    await screen.findByRole("button", { name: "Work task B" })
  ).closest("article") as HTMLElement;
  await user.click(within(card).getByRole("button", { name: "Open Work ↗" }));
  await screen.findByRole("heading", { name: "Work task B" });

  await act(async () => {
    delayed.release();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  delayed.restore();
  expect(new URLSearchParams(window.location.search).get("surface")).toBe(
    "Work",
  );
  expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
    second.id,
  );
  expect(screen.getByRole("heading", { name: "Work task B" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Late task A" })).toBeNull();
});

test("New task opens the create form when a task is already selected", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Selected task", "Selected brief", "ready");
  window.history.replaceState(
    {},
    "",
    "/?surface=Kanban&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  await user.click(screen.getByRole("button", { name: "New task" }));
  await screen.findByRole("heading", { name: "New task" });
  expect(
    new URLSearchParams(window.location.search).get("entityId"),
  ).toBeNull();
  expect((screen.getByLabelText("Task title") as HTMLInputElement).value).toBe(
    "",
  );
  await user.type(screen.getByLabelText("Task title"), "Created from selection");
  expect(
    (screen.getByLabelText("Task title") as HTMLInputElement).value,
  ).toBe("Created from selection");
});

test("filtering out the selected project republishes the visible identity and Work origin", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Filter task", "Filter brief", "ready");
  const alpha = await createProjectFixture("Alpha visible", [], "Alpha outcome");
  const beta = await createProjectFixture(
    "Beta visible",
    [task.id],
    "Beta outcome",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Alpha visible/ }),
  );
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
      alpha.id,
    ),
  );

  await user.type(screen.getByLabelText("Filter projects"), "Beta visible");
  await screen.findByRole("heading", { name: "Beta visible" });
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
      beta.id,
    ),
  );

  await user.click(screen.getAllByRole("button", { name: "Open Work ↗" })[0]);
  const work = new URLSearchParams(window.location.search);
  expect(work.get("surface")).toBe("Work");
  expect(work.get("origin")).toBe("Projects");
  expect(work.get("originId")).toBe(beta.id);
  await user.click(screen.getByRole("button", { name: /Back to Projects/ }));
  await screen.findByRole("heading", { name: "Beta visible" });
  await user.clear(screen.getByLabelText("Filter projects"));
  await screen.findByRole("heading", { name: "Beta visible" });
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
      beta.id,
    ),
  );
});

test("opening Projects publishes the fallback visible project identity", async () => {
  const user = userEvent.setup();
  const project = await createProjectFixture("Fallback project", [], "Shown");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Fallback project" });
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
      project.id,
    ),
  );
});

test("an edit form stays bound to its project when filters change the fallback", async () => {
  const user = userEvent.setup();
  const alpha = await createProjectFixture("Alpha editable", [], "Alpha");
  const beta = await createProjectFixture("Beta planned", [], "Beta");
  await fetch(`/api/projects/${beta.id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      revision: beta.revision,
      title: "Beta planned",
      outcome: "Beta",
      status: "planned",
    }),
  });
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Alpha editable/ }),
  );
  await user.click(screen.getByRole("button", { name: "Edit details" }));
  const title = screen.getByLabelText("Project title") as HTMLInputElement;
  await user.clear(title);
  await user.type(title, "Alpha edited");

  await user.click(screen.getByRole("button", { name: "Filter: Planned" }));
  await screen.findByRole("heading", { name: "Beta planned" });
  expect(
    (screen.getByLabelText("Project title") as HTMLInputElement).value,
  ).toBe("Alpha edited");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(async () => {
    const projects = (await (await fetch("/api/projects")).json()) as Array<{
      id: string;
      title: string;
    }>;
    expect(projects.find((item) => item.id === alpha.id)?.title).toBe(
      "Alpha edited",
    );
    expect(projects.find((item) => item.id === beta.id)?.title).toBe(
      "Beta planned",
    );
  });
});

test("a reverted project title during save keeps the retained draft dirty", async () => {
  const user = userEvent.setup();
  const project = await createProjectFixture(
    "Revert project",
    [],
    "Revert outcome",
  );
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(
    await screen.findByRole("button", { name: /Revert project/ }),
  );
  await user.click(screen.getByRole("button", { name: "Edit details" }));
  const title = screen.getByLabelText("Project title") as HTMLInputElement;
  await user.clear(title);
  await user.type(title, "Submitted project title");
  const delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/projects/${project.id}`) && init?.method === "PUT",
  );
  const saving = user.click(screen.getByRole("button", { name: "Save project" }));
  await delayed.seen;
  await user.clear(title);
  await user.type(title, "Revert project");
  delayed.release();
  await saving;
  delayed.restore();
  await screen.findByText(/newer edits are kept unsaved/i);
  expect(
    (screen.getByLabelText("Project title") as HTMLInputElement).value,
  ).toBe("Revert project");
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("a reverted Kanban brief during save keeps the retained draft dirty", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Revert task", "Committed brief", "ready");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Kanban" }));
  await user.click(await screen.findByRole("button", { name: "Edit / move" }));
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Submitted kanban brief");
  const delayed = deferNextFetch(
    (input, init) =>
      input.includes(`/api/tasks/${task.id}`) && init?.method === "PATCH",
  );
  const saving = user.click(screen.getByRole("button", { name: "Save task" }));
  await delayed.seen;
  await user.clear(brief);
  await user.type(brief, "Committed brief");
  delayed.release();
  await saving;
  delayed.restore();
  await screen.findByText(/newer edits are kept unsaved/i);
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Committed brief",
  );
  expect(DraftStore.hasUnsaved()).toBe(true);
});

test("project query keeps a trailing word separator through the URL and browser back", async () => {
  const user = userEvent.setup();
  await createProjectFixture("Alpha spaced", [], "Alpha");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Alpha spaced" });
  const filter = screen.getByLabelText("Filter projects") as HTMLInputElement;
  await user.type(filter, "Alpha ");
  expect(filter.value).toBe("Alpha ");
  await waitFor(() =>
    expect(new URLSearchParams(window.location.search).get("query")).toBe(
      "Alpha ",
    ),
  );

  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await act(async () => {
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 40));
  });
  await screen.findByLabelText("Filter projects");
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Alpha ");
});

test("sidebar return to Projects restores its last filters without browser history", async () => {
  const user = userEvent.setup();
  await createProjectFixture("Sidebar Alpha", [], "Alpha");
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Sidebar Alpha" });
  await user.click(screen.getByRole("button", { name: "Filter: Active" }));
  await user.type(screen.getByLabelText("Filter projects"), "Sidebar");
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(screen.getByRole("button", { name: "Projects" }));
  await screen.findByLabelText("Filter projects");
  expect(
    screen
      .getByRole("button", { name: "Filter: Active" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Sidebar");
});

test("clearing project filters through history restores explicit defaults", async () => {
  const user = userEvent.setup();
  await createProjectFixture("History project", [], "History");
  window.history.replaceState(
    {},
    "",
    "/?surface=Projects&filter=active&query=History&archived=1",
  );
  render(<App />);
  await screen.findByRole("heading", { name: "History project" });
  const archived = screen.getByRole("checkbox", { name: /Show archived/ });
  expect(archived.getAttribute("aria-checked")).toBe("true");

  await act(async () => {
    window.history.pushState({}, "", "/?surface=Projects");
    window.dispatchEvent(new Event("popstate"));
  });
  await waitFor(() =>
    expect(
      screen
        .getByRole("button", { name: "Filter: All" })
        .getAttribute("aria-pressed"),
    ).toBe("true"),
  );
  expect(
    (screen.getByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("");
  await waitFor(() =>
    expect(
      screen
        .getByRole("checkbox", { name: /Show archived/ })
        .getAttribute("aria-checked"),
    ).toBe("false"),
  );
});

test("cancelling a dirty project form asks before discarding", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Projects" }));
  await user.click(screen.getByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Unsaved project");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Discard unsaved project changes");
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(
    (screen.getByLabelText("Project title") as HTMLInputElement).value,
  ).toBe("Unsaved project");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const again = await screen.findByRole("alertdialog");
  await user.click(
    within(again).getByRole("button", { name: "Discard changes" }),
  );
  await waitFor(() =>
    expect(screen.queryByLabelText("Project title")).toBeNull(),
  );
});

test("cancelling a dirty task form warns, including a brief drafted in Work", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Shared draft task", "Committed", "ready");
  window.history.replaceState(
    {},
    "",
    "/?surface=Work&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Shared draft task" });
  const workBrief = screen.getByLabelText("Work brief");
  await user.clear(workBrief);
  await user.type(workBrief, "Draft from Work");
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(await screen.findByRole("button", { name: "Edit / move" }));
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Draft from Work",
  );

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Discard unsaved task changes");
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Draft from Work",
  );

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const again = await screen.findByRole("alertdialog");
  await user.click(
    within(again).getByRole("button", { name: "Discard changes" }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Prepare & move" })).toBeNull(),
  );
  expect(DraftStore.get(`task-workflows:task:${task.id}:brief`)).toBeUndefined();
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

  await user.click(screen.getByRole("button", { name: "New task" }));
  await user.type(screen.getByLabelText("Task title"), "Unsaved new task");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const createDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(createDialog).getByRole("button", { name: "Discard changes" }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "New task" })).toBeNull(),
  );
});
