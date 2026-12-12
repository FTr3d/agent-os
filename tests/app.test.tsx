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

/**
 * Since the Notes tab row moved into the panel header, a plain "Notes"
 * button name matches both the strip destination and the tab. Surface
 * switches scope to the strip; tab clicks scope to the panel; Projects'
 * own Archive button scopes to its workspace region.
 */
function findStripButton(name: string) {
  // The strip mounts only after auth resolves, so wait for it here — a sync
  // document.querySelector returns null during the "Checking session…" boot.
  return waitFor(() => {
    const strip = document.querySelector(".shell-strip");
    if (!strip) throw new Error("shell strip not mounted yet");
    return within(strip as HTMLElement).getByRole("button", { name });
  });
}

function panel() {
  return document.getElementById("shell-panel") as HTMLElement;
}

/**
 * The editor toolbar is one ⋯ menu now: named tools are menuitems inside it,
 * so tests open the menu first — exactly like the user.
 */
async function openNoteActions(
  user: ReturnType<typeof userEvent.setup>,
): Promise<void> {
  await user.click(screen.getByRole("button", { name: "Note actions" }));
}

function projectsPane() {
  return screen.getByRole("region", { name: "Projects workspace" });
}

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  // The tab set persists across boots now; each test boots from a clean store.
  localStorage.clear();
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
test("shell exposes honest state and X create edit preview rename trash restore lifecycle", async () => {
  const user = userEvent.setup();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  // Create is immediate now: the list-footer "New note" row makes an
  // auto-named Untitled.md and opens it — no path form appears.
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  // The shell ships without a save affordance: seed the bytes through the
  // file API, then reopen the note so the editor shows the committed text.
  const seeded = await (await fetch("/api/file?path=Untitled.md")).json();
  await fetch("/api/file", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...seeded,
      content: "# My note <script>alert(1)</script>",
    }),
  });
  await user.click(
    await screen.findByRole("button", { name: "Untitled.md" }),
  );
  const editor = await screen.findByLabelText("Markdown editor");
  await waitFor(() =>
    expect((editor as HTMLTextAreaElement).value).toContain("My note"),
  );
  await openNoteActions(user);
  await user.click(screen.getByRole("menuitem", { name: "Preview" }));
  expect(screen.getByTestId("note-preview").textContent).toContain("<script>");
  expect(document.querySelector("script")).toBeNull();
  await openNoteActions(user);
  await user.click(screen.getByRole("menuitem", { name: "Rename / move" }));
  await user.clear(screen.getByLabelText("New path"));
  await user.type(screen.getByLabelText("New path"), "Notes/renamed.md");
  await user.click(screen.getByRole("button", { name: "Apply rename" }));
  await screen.findByText("Renamed on disk");
  await openNoteActions(user);
  await waitFor(() =>
    expect(
      (
        screen.getByRole("menuitem", {
          name: "Move to trash",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("menuitem", { name: "Move to trash" }));
  const cancelTrash = await screen.findByRole("alertdialog");
  expect(cancelTrash.textContent).toContain("Move note to trash?");
  await user.click(
    within(cancelTrash).getByRole("button", { name: "Keep note" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(
    screen.getByRole("heading", { name: "Notes/renamed.md" }),
  ).toBeTruthy();
  await openNoteActions(user);
  await user.click(screen.getByRole("menuitem", { name: "Move to trash" }));
  const trashDialog = await screen.findByRole("alertdialog");
  await user.click(
    within(trashDialog).getByRole("button", { name: "Move to trash" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await screen.findByText("Moved to trash");
  await user.click(screen.getByRole("button", { name: /^Archive/ }));
  await user.click(
    await screen.findByRole("button", { name: "Restore Notes/renamed.md" }),
  );
  await screen.findByText("Restored to disk");
  await user.click(within(panel()).getByRole("button", { name: "Notes" }));
  await user.click(
    await screen.findByRole("button", { name: "Notes/renamed.md" }),
  );
  await waitFor(() =>
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toContain("My note"),
  );
});
test("a note with no frontmatter has no properties block until the ⋯ menu's Add property creates one", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  // Create is immediate: an auto-named, empty Untitled.md opens — no
  // frontmatter, therefore no properties.
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  // Properties belong on the page only when the note actually has one: the
  // fresh note renders neither a Properties block nor an empty state.
  expect(screen.queryByRole("button", { name: "Properties" })).toBeNull();
  expect(screen.queryByRole("button", { name: "+ Add property" })).toBeNull();

  // The ⋯ menu is the add-property entry point for such a note, slotted
  // between Rename / move and Move to trash.
  await openNoteActions(user);
  const menu = screen.getByRole("menu", { name: "Note actions" });
  const items = within(menu).getAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual([
    "Edit",
    "Preview",
    "History",
    "Rename / move",
    "Add property",
    "Move to trash",
  ]);
  await user.click(
    within(menu).getByRole("menuitem", { name: "Add property" }),
  );

  // The inspector's add form opens directly (the same form its own button
  // drives once properties exist); adding the first property writes the
  // frontmatter through the draft.
  await user.type(await screen.findByLabelText("Property key"), "status");
  await user.type(screen.getByLabelText("Property value"), "open");
  await user.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByRole("button", { name: "Properties" });
  expect(screen.getByLabelText("status")).toBeTruthy();
  // From here on the block owns adding, exactly like on any other note.
  expect(screen.getByRole("button", { name: "+ Add property" })).toBeTruthy();
});
test("projects workspace adds and advances tasks, links notes, gates completion and archives reversibly", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await findStripButton("Notes"));
  // The brief is seeded through the files API: rail creation is immediate
  // and auto-named now, so a specific path comes straight from the API.
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Notes/brief.md", content: "" }),
  });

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
      (
        screen.getByRole("button", {
          name: /Change project status/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  await user.click(statusTrigger());
  await user.click(
    await screen.findByRole("menuitemradio", { name: "Completed" }),
  );
  await waitFor(() => expect(statusTrigger().textContent).toBe("Completed"));

  const archiveButton = await within(projectsPane()).findByRole(
    "button",
    { name: "Archive" },
  );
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
    expect((statusTrigger() as HTMLButtonElement).disabled).toBe(false),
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

  await user.click(
    within(projectsPane()).getByRole("button", { name: "Archive" }),
  );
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
  await user.click(
    within(projectsPane()).getByRole("button", { name: "Archive" }),
  );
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
  await user.click(await screen.findByRole("button", { name: /Beta project/ }));
  expect(
    (screen.getByLabelText("New task title") as HTMLInputElement).value,
  ).toBe("");
  expect(
    (screen.getByRole("button", { name: "Add task" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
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

test("projectsSelectionAndFiltersRoundTripThroughTheUrl", async () => {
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
  expect(new URLSearchParams(window.location.search).get("entityId")).toBe(
    project.id,
  );
  expect(new URLSearchParams(window.location.search).get("workspaceId")).toBe(
    "ws_origin",
  );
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
  // The strip icon's tab owns the visible section now: Back relands through
  // the Projects tab's projection, so the remounted page is awaited like any
  // async surface.
  expect(
    (await screen.findByLabelText("Filter projects") as HTMLInputElement).value,
  ).toBe("Beta");
  expect(
    (
      await screen.findByRole("button", { name: "Filter: Planned" })
    ).getAttribute("aria-pressed"),
  ).toBe("true");
});
test("markdown preview renders rich notes and resolved wikilinks open the note path", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  // Target exists first so [[Target]] resolves; seeded through the files API
  // because rail creation is immediate and auto-named now.
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Target.md", content: "" }),
  });
  await user.click(await findStripButton("Notes"));

  await user.click(
    await screen.findByRole("button", { name: "Target.md" }),
  );
  await screen.findByRole("heading", { name: "Target.md" });
  // The second note (carrying the wikilink) comes from the header "+" menu:
  // one click creates an auto-named Untitled.md and opens the editor. Wait
  // for the create action to come back from busy before opening it.
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Create" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  await user.click(screen.getByRole("button", { name: "Create" }));
  await user.click(await screen.findByRole("menuitem", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  const source =
    "# Heading\n\nSee [[Target]] and **bold** with <script>alert(1)</script>.";
  fireEvent.change(editor, { target: { value: source } });
  expect((editor as HTMLTextAreaElement).value).toBe(source);

  await openNoteActions(user);
  await user.click(screen.getByRole("menuitem", { name: "Preview" }));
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
test("the folder tree collapses distinct folders and filters cleanly by path", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await findStripButton("Notes"));

  await user.click(screen.getByRole("button", { name: "Create" }));
  await user.click(screen.getByRole("menuitem", { name: "New folder" }));
  await user.type(screen.getByLabelText("Folder path"), "Projects");
  await user.click(screen.getByRole("button", { name: "Create folder" }));
  // The folder row's hover "+" opens the in-folder create menu; New note
  // creates directly inside Projects — no path form.
  const addInside = await screen.findByRole("button", {
    name: "Add inside Projects",
  });
  await waitFor(() =>
    expect((addInside as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(addInside);
  await user.click(await screen.findByRole("menuitem", { name: "New note" }));
  await screen.findByRole("heading", { name: "Projects/Untitled.md" });

  await user.click(
    await screen.findByRole("button", { name: "Collapse folder Projects" }),
  );
  expect(
    screen.getByRole("button", { name: "Expand folder Projects" }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Projects/Untitled.md" }),
  ).toBeNull();

  await user.click(
    screen.getByRole("button", { name: "Expand folder Projects" }),
  );
  expect(
    await screen.findByRole("button", { name: "Projects/Untitled.md" }),
  ).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Search notes" }));
  const pathFilter = screen.getByLabelText("Search");
  await user.type(pathFilter, "zzz");
  expect(screen.getByText(/No note paths match/)).toBeTruthy();
  await user.clear(pathFilter);
  expect(
    await screen.findByRole("button", { name: "Projects/Untitled.md" }),
  ).toBeTruthy();
});

test("header New note creates the note immediately without a path form", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await findStripButton("Notes"));
  await user.click(within(panel()).getByRole("button", { name: "Create" }));
  await user.click(await screen.findByRole("menuitem", { name: "New note" }));
  // One click: the auto-named note is open in the editor at the workspace
  // root, and the "Note path" form never appeared.
  const heading = await screen.findByRole("heading", { name: "Untitled.md" });
  expect(heading.textContent).toBe("Untitled");
  expect(screen.queryByLabelText("Note path")).toBeNull();
  expect(screen.getByLabelText("Markdown editor")).toBeTruthy();
  // It landed at the top level, inside the loaded tree.
  await screen.findByRole("button", { name: "Untitled.md" });
});

test("a folder's + menu creates Untitled.md directly inside the folder", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await findStripButton("Notes"));
  // Only Projects/ exists.
  await user.click(within(panel()).getByRole("button", { name: "Create" }));
  await user.click(
    await screen.findByRole("menuitem", { name: "New folder" }),
  );
  await user.type(screen.getByLabelText("Folder path"), "Projects");
  await user.click(screen.getByRole("button", { name: "Create folder" }));
  const addInside = await screen.findByRole("button", {
    name: "Add inside Projects",
  });
  await waitFor(() =>
    expect((addInside as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(addInside);
  await user.click(await screen.findByRole("menuitem", { name: "New note" }));
  await screen.findByRole("heading", { name: "Projects/Untitled.md" });
  expect(screen.queryByLabelText("Note path")).toBeNull();
  // The note exists inside Projects, not at the root.
  await screen.findByRole("button", { name: "Projects/Untitled.md" });
});

test("the rail footer create row always reads exactly New note", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Opened.md", content: "" }),
  });
  await user.click(await findStripButton("Notes"));
  // Nothing open: the row's label is exactly "New note".
  expect(
    (await screen.findByRole("button", { name: "New note" })).textContent,
  ).toBe("New note");
  await user.click(await screen.findByRole("button", { name: "Opened.md" }));
  await screen.findByRole("heading", { name: "Opened.md" });
  // With a note open the label is STILL exactly "New note" — and the old
  // open-this-note row variant is gone.
  expect(screen.getByRole("button", { name: "New note" }).textContent).toBe(
    "New note",
  );
  expect(
    screen.queryByRole("button", { name: "Open Opened.md" }),
  ).toBeNull();
});
test("content search failures are visible and separate from the path filter", async () => {
  const user = userEvent.setup();
  const search = vi
    .spyOn(api, "searchNotes")
    .mockRejectedValue(new Error("Search index unavailable"));
  render(<App />);
  await user.click(await findStripButton("Notes"));
  await user.click(screen.getByRole("button", { name: "Search notes" }));
  await user.type(screen.getByLabelText("Search"), "missing");
  const alert = await screen.findByRole("alert", {}, { timeout: 2500 });
  expect(alert.textContent).toContain(
    "Content search failed: Search index unavailable",
  );
  expect(screen.getByText("Content matches", { exact: false })).toBeTruthy();
  search.mockRestore();
});

test("New task opens the create form when a task is already selected", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Selected task",
    "Selected brief",
    "ready",
  );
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
  await user.type(
    screen.getByLabelText("Task title"),
    "Created from selection",
  );
  expect((screen.getByLabelText("Task title") as HTMLInputElement).value).toBe(
    "Created from selection",
  );
});

test("filtering out the selected project republishes the visible identity", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture("Filter task", "Filter brief", "ready");
  const alpha = await createProjectFixture(
    "Alpha visible",
    [],
    "Alpha outcome",
  );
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
  const saving = user.click(
    screen.getByRole("button", { name: "Save project" }),
  );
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
  const task = await createTaskFixture(
    "Revert task",
    "Committed brief",
    "ready",
  );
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

test("cancelling a dirty task form asks before discarding", async () => {
  const user = userEvent.setup();
  const task = await createTaskFixture(
    "Shared draft task",
    "Committed",
    "ready",
  );
  window.history.replaceState(
    {},
    "",
    "/?surface=Kanban&entityId=" + encodeURIComponent(task.id),
  );
  render(<App />);
  await screen.findByRole("heading", { name: "Prepare & move" });
  const brief = screen.getByLabelText(/^Brief/) as HTMLTextAreaElement;
  await user.clear(brief);
  await user.type(brief, "Drafted in the panel");

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.textContent).toContain("Discard unsaved task changes");
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect((screen.getByLabelText(/^Brief/) as HTMLTextAreaElement).value).toBe(
    "Drafted in the panel",
  );

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  const again = await screen.findByRole("alertdialog");
  await user.click(
    within(again).getByRole("button", { name: "Discard changes" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Prepare & move" }),
    ).toBeNull(),
  );
  expect(
    DraftStore.get(`task-workflows:task:${task.id}:brief`),
  ).toBeUndefined();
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

/** Every open page, whatever opened it — the strip is the model's face. */
function openTabs(): string[] {
  return screen
    .getAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "");
}

function activeOpenTab(): string | null {
  const tab = screen
    .getAllByRole("tab")
    .find((tab) => tab.getAttribute("aria-selected") === "true");
  return tab?.getAttribute("aria-label") ?? null;
}

test("two clicks on the Chat icon yield one Chat tab and launch its page", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  // The Notes icon launches the notes list's own page — the strip's default
  // page for that surface — as the workspace's first tab.
  await user.click(await findStripButton("Notes"));
  await waitFor(() => expect(openTabs()).toEqual(["Notes"]));

  await user.click(screen.getByRole("button", { name: "Chat" }));
  await screen.findByRole("region", { name: "Chat workspace" });
  await user.click(await findStripButton("Chat"));

  // Same page twice: focused, never appended — and the Chat page is what the
  // content area renders. There is no hidden "current surface" left that
  // could switch behind the strip.
  expect(openTabs()).toEqual(["Notes", "Chat"]);
  expect(activeOpenTab()).toBe("Chat");
});

test("opening a note from the rail twice focuses one tab", async () => {
  const user = userEvent.setup();
  render(<App />);
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Twice.md", content: "seen twice" }),
  });
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "Twice.md" }));
  await screen.findByRole("heading", { name: "Twice.md" });
  await user.click(screen.getByRole("button", { name: "Twice.md" }));

  // One tab, still open, whatever the click count.
  expect(screen.getAllByRole("tab", { name: "Twice.md" })).toHaveLength(1);
  expect(openTabs()).toEqual(["Notes", "Twice.md"]);
  expect(activeOpenTab()).toBe("Twice.md");
});

test("switching the rail list leaves the active tab and the open note alone", async () => {
  const user = userEvent.setup();
  render(<App />);
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Kept.md", content: "# Kept\n\nBody text" }),
  });
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "Kept.md" }));
  await screen.findByRole("heading", { name: "Kept.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  await waitFor(() =>
    expect((editor as HTMLTextAreaElement).value).toContain("Body text"),
  );

  const tabsBefore = openTabs();
  const rail = within(panel());
  await user.click(rail.getByRole("button", { name: "Sessions" }));
  await user.click(rail.getByRole("button", { name: "Archive" }));
  await user.click(rail.getByRole("button", { name: "Notes" }));

  // The list changed under the same open page: same tabs, same active tab,
  // same document — rail lists are lists, not navigation.
  expect(openTabs()).toEqual(tabsBefore);
  expect(activeOpenTab()).toBe("Kept.md");
  await screen.findByRole("heading", { name: "Kept.md" });
  expect(
    (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
  ).toContain("Body text");
});

test("a deep link into an open page focuses its tab instead of opening a second", async () => {
  const user = userEvent.setup();
  render(<App />);
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: "Linked.md", content: "deep target" }),
  });
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "Linked.md" }));
  await screen.findByRole("heading", { name: "Linked.md" });
  expect(openTabs()).toEqual(["Notes", "Linked.md"]);

  await act(async () => {
    window.history.pushState(
      {},
      "",
      "/?surface=Notes&path=" + encodeURIComponent("Linked.md"),
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

  expect(screen.getAllByRole("tab", { name: "Linked.md" })).toHaveLength(1);
  expect(activeOpenTab()).toBe("Linked.md");
  await screen.findByRole("heading", { name: "Linked.md" });
});
