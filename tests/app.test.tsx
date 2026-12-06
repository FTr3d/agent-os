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
let root: string, server: Server;
const nativeFetch = globalThis.fetch;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-ui-"));
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(base + input, init),
  );
  vi.spyOn(window, "confirm").mockReturnValue(true);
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
  render(<App />);
  expect(screen.getByText("Hermes disconnected")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "X Workspace" }));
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
  await user.click(screen.getByRole("button", { name: "X Workspace" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "conflict.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "my draft");
  await user.click(screen.getByRole("button", { name: /appearance/ }));
  await user.type(screen.getByLabelText("Filter paths"), "other");
  expect((editor as HTMLTextAreaElement).value).toBe("my draft");
  vi.mocked(window.confirm).mockReturnValue(false);
  await user.click(screen.getByRole("button", { name: "Today" }));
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
  vi.mocked(window.confirm).mockReturnValue(true);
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
  render(<App />);
  await user.click(screen.getByRole("button", { name: "X Workspace" }));
  await user.click(screen.getByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "draft.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "Keep this unsaved draft");
  vi.mocked(window.confirm).mockReturnValue(false);
  await user.click(screen.getByRole("button", { name: "X Workspace" }));
  expect(window.confirm).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Today" }));
  expect(window.confirm).toHaveBeenCalledWith("Discard unsaved note changes?");
  expect(screen.getByLabelText("Markdown editor")).toBe(editor);
  expect((editor as HTMLTextAreaElement).value).toBe("Keep this unsaved draft");
});
test("rename submission refuses edits made after opening the rename form", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "X Workspace" }));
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
test("projects tab links existing tasks and notes, enforces a completed outcome and deletes only metadata", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await user.click(screen.getByRole("button", { name: "New task" }));
  await user.type(screen.getByLabelText("Task title"), "Linked task");
  await user.type(screen.getByLabelText(/Brief/), "A bounded brief");
  await user.click(screen.getByRole("button", { name: "Create task" }));
  await screen.findByText("Linked task");
  await user.click(screen.getByRole("button", { name: "Projects" }));
  await user.click(await screen.findByRole("button", { name: "New project" }));
  await user.type(screen.getByLabelText("Project title"), "Ship projects");
  await user.selectOptions(screen.getByLabelText("Status"), "active");
  await user.click(screen.getByRole("checkbox", { name: /Linked task/ }));
  await user.click(screen.getByRole("button", { name: "Create project" }));
  const heading = await screen.findByRole("heading", {
    name: "Ship projects",
  });
  expect(heading).toBeTruthy();
  expect(screen.getByText("Linked task").textContent).toContain("inbox");

  await user.click(screen.getByRole("button", { name: "Edit project" }));
  await user.selectOptions(screen.getByLabelText("Status"), "completed");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  expect((await screen.findByRole("alert")).textContent).toContain("outcome");
  await user.type(screen.getByLabelText(/Outcome/), "Verified by hand");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await screen.findByText("Completed");

  const remove = screen.getByRole("button", { name: "Delete" });
  await waitFor(() =>
    expect((remove as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(remove);
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: "Ship projects" })).toBeNull(),
  );
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  expect(await screen.findByText("Linked task")).toBeTruthy();
});
test("task UI carries prepared brief into explicitly simulated Work and records a verified outcome", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(screen.getByRole("button", { name: "Kanban" }));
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
