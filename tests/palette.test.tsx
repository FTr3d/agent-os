// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  Entry,
  Proposal,
  ProposalReview,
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
  reviewProposal: vi.fn(),
  approveProposal: vi.fn(),
  rejectProposal: vi.fn(),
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
import { resetShellCommands } from "../src/navigation";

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

function proposal(id: string): Proposal {
  return {
    id,
    key: `key-${id}`,
    source: "hermes-local",
    sessionId: `hermes-local:session-${id}`,
    externalSessionId: `session-${id}`,
    principal: "hermes-local",
    title: `Proposal ${id}`,
    targetPath: DAILY_PATH,
    baseRevision: "rev-1",
    content: "# Today\nOne written line\n",
    digest: {
      summary: "",
      decisions: [],
      actions: [],
      toolCalls: 0,
      tools: [],
      files: [],
      noteRefs: [],
      outcome: "completed",
    },
    createdAt: "2026-12-07T10:00:00.000Z",
    status: "pending",
    decidedAt: null,
    appliedRevision: null,
    denial: null,
  };
}

function review(id: string): ProposalReview {
  return {
    proposal: proposal(id),
    current: null,
    reviewToken: `token-${id}`,
    expiresAt: "2026-12-07T10:05:00.000Z",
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
    expect(await screen.findByRole("option", { name: DAILY_PATH })).toBeTruthy();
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

  test("a destructive command opens the confirm dialog and writes only on confirm", async () => {
    const user = userEvent.setup();
    apiMock.proposals.mockImplementation((status?: string) =>
      Promise.resolve(status === "pending" ? [proposal("p-1")] : []),
    );
    apiMock.reviewProposal.mockResolvedValue(review("p-1"));
    apiMock.approveProposal.mockResolvedValue({
      proposal: { ...proposal("p-1"), status: "applied" },
      outcome: "applied",
      detail: "Applied 2026-12-07.md.",
    });

    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    const input = await openPalette(user);

    await user.type(input, "approve");
    await screen.findByRole("option", { name: "Approve pending proposal" });
    fireEvent.keyDown(input, { key: "Enter" });

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Approve this proposal?");
    // Nothing is written while the dialog is open.
    expect(apiMock.approveProposal).not.toHaveBeenCalled();
    expect(apiMock.reviewProposal).toHaveBeenCalledWith("p-1");

    await user.click(
      await screen.findByRole("button", { name: "Approve and write" }),
    );
    await waitFor(() =>
      expect(apiMock.approveProposal).toHaveBeenCalledWith(
        "p-1",
        "token-p-1",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
  });

  test("the destructive write is still gated when the dialog is cancelled", async () => {
    const user = userEvent.setup();
    apiMock.proposals.mockImplementation((status?: string) =>
      Promise.resolve(status === "pending" ? [proposal("p-1")] : []),
    );
    apiMock.reviewProposal.mockResolvedValue(review("p-1"));

    render(<App />);
    await screen.findByRole("heading", { name: "Today" });
    const input = await openPalette(user);

    await user.type(input, "approve");
    fireEvent.keyDown(input, { key: "Enter" });
    await screen.findByRole("alertdialog");
    await user.click(
      await screen.findByRole("button", { name: "Keep reviewing" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).toBeNull(),
    );
    expect(apiMock.approveProposal).not.toHaveBeenCalled();
  });
});
