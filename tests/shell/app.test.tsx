// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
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
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { api } from "../../src/client/api";
import App from "../../src/App";
import { DraftStore } from "../../src/app/drafts";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: string, server: Server;
const nativeFetch = globalThis.fetch;

/**
 * Since the Notes tab row moved into the panel header, a plain "Notes"
 * button name matches both the strip destination and the tab. Surface
 * switches scope to the strip; tab clicks scope to the panel.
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
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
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
  // The shell HAS a save affordance again: typing is the write path. The
  // editor debounces and writes through PUT /api/file carrying the revision
  // its read returned — the raw seeding commit edcae6b left behind is gone.
  const seeded = (await (await fetch("/api/file?path=Untitled.md")).json()) as {
    revision: string;
  };
  const writes: { path: string; revision: string; content: string }[] = [];
  const underlying = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    if (input === "/api/file" && init?.method === "PUT")
      writes.push(JSON.parse(String(init.body)));
    return underlying(input, init);
  });
  const editor = await screen.findByLabelText("Markdown editor");
  fireEvent.change(editor, {
    target: { value: "# My note <script>alert(1)</script>" },
  });
  await waitFor(() => expect(writes).toHaveLength(1));
  expect(writes[0].path).toBe("Untitled.md");
  expect(writes[0].revision).toBe(seeded.revision);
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
test("typing survives a reload of the whole app", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  fireEvent.change(editor, { target: { value: "written before the reload" } });
  // The autosave writes it; the footer's saved clock is the visible proof.
  expect(await screen.findByText(/^saved · \d\d:\d\d$/)).toBeTruthy();

  // Reload: tear the tree down and boot the app again on the note's URL.
  cleanup();
  window.history.replaceState({}, "", "/?surface=Notes&path=Untitled.md");
  render(<App />);
  const reloaded = (await screen.findByLabelText(
    "Markdown editor",
  )) as HTMLTextAreaElement;
  expect(reloaded.value).toBe("written before the reload");
});
test("⌘S saves the open note at once and never opens the browser's save dialog", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");

  const writes: string[] = [];
  const underlying = globalThis.fetch;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
    if (input === "/api/file" && init?.method === "PUT")
      writes.push(String(init.body));
    return underlying(input, init);
  });

  fireEvent.change(editor, { target: { value: "# Saved by the shortcut\n" } });
  expect(await screen.findByText("● Unsaved changes")).toBeTruthy();

  // Ctrl-s (Mod on this platform) flushes the pending draft through the same
  // revision-checked save, and the browser's Save Page As is suppressed.
  const shortcut = new KeyboardEvent("keydown", {
    key: "s",
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    window.dispatchEvent(shortcut);
  });
  expect(shortcut.defaultPrevented).toBe(true);
  await waitFor(() => expect(writes.length).toBeGreaterThan(0));
  const submitted = JSON.parse(writes[0]) as { path: string; content: string };
  expect(submitted.path).toBe("Untitled.md");
  expect(submitted.content).toBe("# Saved by the shortcut\n");

  const onDisk = (await (await fetch("/api/file?path=Untitled.md")).json()) as {
    content: string;
  };
  expect(onDisk.content).toBe("# Saved by the shortcut\n");

  // The same control on the Meta chord, which is where macOS puts it.
  const meta = new KeyboardEvent("keydown", {
    key: "s",
    metaKey: true,
    bubbles: true,
    cancelable: true,
  });
  await act(async () => {
    window.dispatchEvent(meta);
  });
  expect(meta.defaultPrevented).toBe(true);
});

test("a save into a note that vanished from disk shows the conflict banner and can be written back", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  const file = join(root, "workspace", "Untitled.md");

  // The note disappears behind the editor's back (a deleted file, not a move).
  await rm(file);
  fireEvent.change(editor, { target: { value: "the draft survives\n" } });

  // Same banner as a 409: the draft is kept, Reload and Overwrite are offered.
  const banner = await screen.findByRole("alert", { name: "Save conflict" });
  expect((editor as HTMLTextAreaElement).value).toBe("the draft survives\n");
  await user.click(within(banner).getByRole("button", { name: "Overwrite" }));
  await waitFor(async () =>
    expect(await readFile(file, "utf8")).toBe("the draft survives\n"),
  );
  await waitFor(() =>
    expect(screen.queryByRole("alert", { name: "Save conflict" })).toBeNull(),
  );
});

test("navigating away with a pending save prompts once and writes before leaving", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  fireEvent.change(editor, { target: { value: "half-written thought" } });

  // The guard fires once — one dialog for one departure, never two.
  await user.click(await findStripButton("Kanban"));
  const first = await screen.findAllByRole("alertdialog");
  expect(first).toHaveLength(1);
  expect(first[0].textContent).toContain("Leave Notes with unsaved changes?");
  await user.click(within(first[0]).getByRole("button", { name: "Stay" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(
    (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
  ).toBe("half-written thought");

  // Leave for real. Confirming navigates and the pending draft still lands on
  // disk, because the debounce survives the surface switch.
  fireEvent.change(editor, {
    target: { value: "half-written thought, again" },
  });
  await user.click(await findStripButton("Kanban"));
  const leaving = await screen.findByRole("alertdialog");
  await user.click(
    within(leaving).getByRole("button", { name: "Leave Notes" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(async () => {
    const saved = (await (
      await fetch("/api/file?path=Untitled.md")
    ).json()) as { content: string };
    expect(saved.content).toBe("half-written thought, again");
  });
});
test("closing the last note tab with a pending save prompts once and writes before closing", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  fireEvent.change(editor, { target: { value: "closed with a thought" } });

  // Closing the last note tab stays on Notes but detaches the page: the
  // guard must compare the page, not the surface. The per-tab × is revealed
  // for a focused tab, like the keyboard flow in the strip.
  fireEvent.focus(screen.getByRole("tab", { name: "Untitled.md" }));
  await user.click(screen.getByRole("button", { name: "Close Untitled.md" }));
  const dialogs = await screen.findAllByRole("alertdialog");
  expect(dialogs).toHaveLength(1);
  expect(dialogs[0].textContent).toContain("Leave Notes with unsaved changes?");
  await user.click(
    within(dialogs[0]).getByRole("button", { name: "Leave Notes" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(async () => {
    const saved = (await (
      await fetch("/api/file?path=Untitled.md")
    ).json()) as { content: string };
    expect(saved.content).toBe("closed with a thought");
  });
});
test("a pending save blocks a window unload, and stops blocking once it lands", async () => {
  const user = userEvent.setup();
  render(<App />);
  expect(await screen.findByTitle(/no agent connection/)).toBeTruthy();
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await screen.findByRole("heading", { name: "Untitled.md" });
  const editor = await screen.findByLabelText("Markdown editor");
  fireEvent.change(editor, { target: { value: "unload guard thought" } });

  await waitFor(() => {
    const dirtyUnload = new Event("beforeunload", { cancelable: true });
    act(() => {
      window.dispatchEvent(dirtyUnload);
    });
    expect(dirtyUnload.defaultPrevented).toBe(true);
  });
  expect(await screen.findByText(/^saved · \d\d:\d\d$/)).toBeTruthy();

  await waitFor(() => {
    const cleanUnload = new Event("beforeunload", { cancelable: true });
    act(() => {
      window.dispatchEvent(cleanUnload);
    });
    expect(cleanUnload.defaultPrevented).toBe(false);
  });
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

  await user.click(await screen.findByRole("button", { name: "Target.md" }));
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
  await user.click(await screen.findByRole("menuitem", { name: "New folder" }));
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
  expect(screen.queryByRole("button", { name: "Open Opened.md" })).toBeNull();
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
