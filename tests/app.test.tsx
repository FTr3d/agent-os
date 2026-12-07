// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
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
let root: string, server: Server;
const nativeFetch = globalThis.fetch;
beforeEach(async () => {
  window.history.replaceState({}, "", "/");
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
    .spyOn(api, "search")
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
