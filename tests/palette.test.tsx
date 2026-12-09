// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  Entry,
  SourceId,
  SourceStatus,
  Task,
  Workspace,
} from "../shared/types";

const apiMock = vi.hoisted(() => ({
  authStatus: vi.fn(),
  entries: vi.fn(),
  workspace: vi.fn(),
  tasks: vi.fn(),
  proposals: vi.fn(),
  sources: vi.fn(),
  sessions: vi.fn(),
  daily: vi.fn(),
  create: vi.fn(),
  folder: vi.fn(),
  createTask: vi.fn(),
  sync: vi.fn(),
  note: vi.fn(),
  trash: vi.fn(),
  trashList: vi.fn(),
  linkSettings: vi.fn(),
  save: vi.fn(),
  searchNotes: vi.fn(),
}));

vi.mock("../src/api", () => ({
  api: apiMock,
  isDemo: false,
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

import App from "../src/App";
import {
  registerShellUtility,
  resetShellCommands,
  resetShellUtilities,
} from "../src/navigation";

const DAILY_PATH = "Daily/2026-12-07.md";

function entry(path: string, kind: Entry["kind"] = "file"): Entry {
  return { path, kind };
}

function workspace(): Workspace & { dailyPath: string } {
  return {
    id: "workspace-1",
    name: "Workspace",
    root: "/workspace",
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
    dailyPath: DAILY_PATH,
  };
}

function task(id: string): Task {
  return {
    id,
    title: `Task ${id}`,
    brief: "A prepared brief.",
    status: "inbox",
    outcome: "",
    revision: 1,
  };
}

function source(id: SourceId): SourceStatus {
  return {
    id,
    label: id,
    state: "ok",
    detail: "",
    lastSyncAt: null,
    sessionCount: 0,
    pendingProposals: 0,
  };
}

function stubShell() {
  apiMock.authStatus.mockResolvedValue({
    required: false,
    authenticated: true,
    user: null,
  });
  apiMock.entries.mockResolvedValue([
    entry(DAILY_PATH),
    entry("Projects/agent-os.md"),
    entry("Archive", "folder"),
  ]);
  apiMock.workspace.mockResolvedValue(workspace());
  apiMock.tasks.mockResolvedValue([task("t-1")]);
  apiMock.proposals.mockResolvedValue([]);
  apiMock.sources.mockResolvedValue([source("hermes-local")]);
  apiMock.sessions.mockResolvedValue([]);
  apiMock.daily.mockResolvedValue({
    path: DAILY_PATH,
    content: "# Today\n",
    revision: "rev-1",
  });
  apiMock.trashList.mockResolvedValue([]);
  apiMock.linkSettings.mockResolvedValue({
    workspaceId: "workspace-1",
    useMarkdownLinks: true,
    newLinkFormat: "shortest",
    source: "default",
    detail: "",
  });
  apiMock.note.mockImplementation((path: string) =>
    Promise.resolve({ path, content: "# Note\n", revision: "rev-1" }),
  );
  apiMock.searchNotes.mockResolvedValue({ results: [] });
}

const pressChord = (key: string) =>
  fireEvent.keyDown(window, { key, metaKey: true, ctrlKey: false });

async function openPalette(user: ReturnType<typeof userEvent.setup>) {
  pressChord("k");
  const input = await screen.findByLabelText("Palette search");
  // The palette input owns focus while open.
  expect(document.activeElement).toBe(input);
  return input;
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
  resetShellCommands();
  stubShell();
});

afterEach(() => {
  cleanup();
  resetShellCommands();
  resetShellUtilities();
  vi.clearAllMocks();
});

describe("command palette", () => {
  test("⌘K opens, Escape closes and focus returns to the trigger", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    const trigger = screen.getByRole("button", { name: "Today" });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const input = await openPalette(userEvent.setup());
    expect(screen.getByRole("region", { name: "Navigate" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Actions" })).toBeTruthy();
    // Empty query: no Notes group yet.
    expect(screen.queryByRole("region", { name: "Notes" })).toBeNull();

    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );
    expect(document.activeElement).toBe(trigger);
  });

  test("typing fuzzy-filters note paths from api.entries", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    const input = await openPalette(user);

    await user.type(input, "daly");
    expect(
      await screen.findByRole("option", { name: DAILY_PATH }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("option", { name: "Projects/agent-os.md" }),
    ).toBeNull();
    // Folders are not notes.
    expect(screen.queryByRole("option", { name: "Archive" })).toBeNull();
    expect(screen.getByRole("region", { name: "Notes" })).toBeTruthy();
  });

  test("a navigation command changes the surface", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    const input = await openPalette(user);

    await user.clear(input);
    await user.type(input, "review");
    await screen.findByRole("option", { name: "Review" });
    fireEvent.keyDown(input, { key: "Enter" });

    // The location publishes the new surface and the Review workspace mounts
    // (the heading itself cross-fades, so it is not a stable assertion).
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Review",
    );
    expect(
      await screen.findByRole("region", { name: "Review workspace" }),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );
  });

  test("⌘K does not open above a utility dialog and opens after it closes", async () => {
    const user = userEvent.setup();
    let unregister: (() => void) | undefined;
    function Blocker() {
      React.useEffect(() => {
        unregister = registerShellUtility({
          id: "palette-blocker",
          label: "Blocking utility",
          description: "Owns interaction",
          render: (close) => (
            <div>
              <p>Blocking panel</p>
              <button onClick={close}>Close utility</button>
            </div>
          ),
        });
        return () => unregister?.();
      }, []);
      return null;
    }
    render(
      <>
        <Blocker />
        <App />
      </>,
    );
    await screen.findByRole("heading", { name: "Today" });

    await user.click(screen.getByRole("button", { name: "Utilities" }));
    const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
    await user.click(
      within(menu).getByRole("button", { name: "Blocking utility" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Blocking utility",
    });
    expect(dialog).toBeTruthy();

    // The utility owns interaction: ⌘K must not stack the palette.
    pressChord("k");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByLabelText("Palette search")).toBeNull();

    await user.click(
      await screen.findByRole("button", { name: "Close utility" }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Blocking utility" }),
      ).toBeNull(),
    );
    // Handoff back: with the utility gone the palette opens again.
    const input = await openPalette(user);
    expect(input).toBeTruthy();
  });

  test("non-destructive actions run without a confirmation", async () => {
    const user = userEvent.setup();
    apiMock.create.mockResolvedValue({
      path: "Untitled.md",
      content: "",
      revision: "rev-1",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Today" });

    const input = await openPalette(user);
    await user.type(input, "new note");
    await screen.findByRole("option", { name: "New note" });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() =>
      expect(apiMock.create).toHaveBeenCalledWith("Untitled.md"),
    );
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Notes",
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );
    // No confirmation was involved.
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // A second action, same promise: sync sources, also confirm-free.
    const reopen = await openPalette(user);
    await user.type(reopen, "sync");
    await screen.findByRole("option", { name: "Sync sources" });
    fireEvent.keyDown(reopen, { key: "Enter" });
    await waitFor(() => expect(apiMock.sync).toHaveBeenCalledWith("all"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  test("a surface confirmation blocks the palette, and the palette can still close itself", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    // Stand in for a surface-owned confirmation (Review reject, Notes trash):
    // the gate reads the DOM, so a modal it did not create must suppress ⌘K.
    const surfaceDialog = document.createElement("div");
    surfaceDialog.setAttribute("role", "alertdialog");
    surfaceDialog.setAttribute("aria-label", "Reject this proposal?");
    document.body.append(surfaceDialog);

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );

    surfaceDialog.remove();
    // With no modal up the palette opens, and ⌘K closes it again.
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByLabelText("Palette search");
    expect(input).toBeTruthy();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );
  });
});
