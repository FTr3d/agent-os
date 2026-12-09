// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import type {
  Entry,
  Note,
  Proposal,
  ProposalStatus,
  SourceId,
  SourceStatus,
  Task,
  Workspace,
} from "../shared/types";

const apiMock = vi.hoisted(() => ({
  workspace: vi.fn(),
  entries: vi.fn(),
  tasks: vi.fn(),
  proposals: vi.fn(),
  sources: vi.fn(),
  daily: vi.fn(),
}));

vi.mock("../src/api", () => ({
  api: apiMock,
  isDemo: false,
  ApiError: class ApiError extends Error {},
}));

import { Today } from "../src/components/Today";

const DAILY_PATH = "Daily/2026-12-07.md";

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

function task(
  id: string,
  title: string,
  status: Task["status"],
  brief = "A prepared brief.",
): Task {
  return { id, title, brief, status, outcome: "", revision: 1 };
}

function proposal(
  id: string,
  title: string,
  status: ProposalStatus,
  source: SourceId = "hermes-local",
): Proposal {
  return {
    id,
    key: `key-${id}`,
    source,
    sessionId: `${source}:session-${id}`,
    externalSessionId: `session-${id}`,
    principal: source,
    title,
    targetPath: DAILY_PATH,
    baseRevision: "rev-1",
    content: "",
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
    status,
    decidedAt: null,
    appliedRevision: null,
    denial: null,
  };
}

function source(
  id: SourceId,
  label: string,
  state: SourceStatus["state"],
  sessionCount: number,
): SourceStatus {
  return {
    id,
    label,
    state,
    detail: "",
    lastSyncAt: null,
    sessionCount,
    pendingProposals: 0,
  };
}

function note(path = DAILY_PATH): Note {
  return { path, content: "# Today\n", revision: "rev-1" };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  window.history.replaceState({}, "", "/?surface=Today");
  vi.resetAllMocks();
  apiMock.workspace.mockResolvedValue(workspace());
  apiMock.entries.mockResolvedValue([
    { path: DAILY_PATH, kind: "file" } satisfies Entry,
  ]);
  apiMock.tasks.mockResolvedValue([]);
  apiMock.proposals.mockResolvedValue([]);
  apiMock.sources.mockResolvedValue([]);
  apiMock.daily.mockResolvedValue(note());
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("shows today's existing note without creating it and opens Notes only on click", async () => {
  const user = userEvent.setup();
  const navigate = vi.fn();
  const openWork = vi.fn();
  const openNote = vi.fn();
  render(
    <Today navigate={navigate} openWork={openWork} openNote={openNote} />,
  );

  expect(await screen.findByText(DAILY_PATH)).toBeTruthy();
  expect(apiMock.daily).not.toHaveBeenCalled();
  expect(openNote).not.toHaveBeenCalled();

  await user.click(
    screen.getByRole("button", { name: "Open today's note" }),
  );

  expect(apiMock.daily).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(openNote).toHaveBeenCalledWith(DAILY_PATH),
  );
  expect(navigate).not.toHaveBeenCalled();
  expect(openWork).not.toHaveBeenCalled();
});

test("a missing daily note is created only by the explicit click and opens via writeLocation", async () => {
  const user = userEvent.setup();
  apiMock.entries.mockResolvedValue([]);
  render(<Today navigate={vi.fn()} openWork={vi.fn()} />);

  const create = await screen.findByRole("button", {
    name: "Create today's note",
  });
  expect(apiMock.daily).not.toHaveBeenCalled();

  await user.click(create);

  expect(apiMock.daily).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    const url = new URL(window.location.href);
    expect(url.searchParams.get("surface")).toBe("Notes");
    expect(url.searchParams.get("path")).toBe(DAILY_PATH);
  });
});

test("counts pending reviews including conflicts and links into Review", async () => {
  const user = userEvent.setup();
  const navigate = vi.fn();
  apiMock.proposals.mockResolvedValue([
    proposal("pending-1", "Pending daily summary", "pending"),
    proposal("conflict-1", "Conflicting daily summary", "conflict", "codex"),
    proposal("applied-1", "Already applied", "applied"),
    proposal("rejected-1", "Already rejected", "rejected"),
  ]);
  render(<Today navigate={navigate} openWork={vi.fn()} />);

  expect(
    await screen.findByRole("heading", { name: "Waiting for review" }),
  ).toBeTruthy();
  expect(screen.getByText(/2 proposals waiting/)).toBeTruthy();
  expect(screen.getByText(/needs a rebase/)).toBeTruthy();
  expect(screen.queryByText("Already applied")).toBeNull();
  expect(screen.queryByText("Already rejected")).toBeNull();

  await user.click(screen.getByRole("button", { name: "Review" }));
  expect(navigate).toHaveBeenCalledWith("Review");
});

test("renders actionable ready and doing tasks with Open Work, not inbox or done", async () => {
  const user = userEvent.setup();
  const openWork = vi.fn();
  const ready = task("ready-1", "Ship the slice", "ready");
  const doing = task("doing-1", "Check the shell", "doing");
  apiMock.tasks.mockResolvedValue([
    task("inbox-1", "Someday idea", "inbox"),
    ready,
    doing,
    task("done-1", "Finished thing", "done"),
  ]);
  render(<Today navigate={vi.fn()} openWork={openWork} />);

  expect(await screen.findByText("Ship the slice")).toBeTruthy();
  expect(screen.getByText("Check the shell")).toBeTruthy();
  expect(screen.getByText("In progress")).toBeTruthy();
  expect(screen.queryByText("Someday idea")).toBeNull();
  expect(screen.queryByText("Finished thing")).toBeNull();

  // Status is a 6px dot paired with the word, not a filled pill.
  expect(document.querySelector(".today-pill")).toBeNull();
  expect(document.querySelectorAll(".today-status-dot")).toHaveLength(2);

  // Row names come from the visible content; brief and status are described.
  const row = screen.getByRole("button", { name: /Ship the slice/ });
  expect(row.getAttribute("aria-labelledby")).toContain(
    "today-task-title-ready-1",
  );
  expect(row.getAttribute("aria-describedby")).toContain(
    "today-task-brief-ready-1",
  );
  expect(row.getAttribute("aria-describedby")).toContain(
    "today-task-status-ready-1",
  );

  const workButtons = screen.getAllByRole("button", {
    name: /Open Work ↗/,
  });
  expect(workButtons).toHaveLength(2);
  await user.click(workButtons[0]);
  expect(openWork).toHaveBeenCalledWith(ready);
});

test("empty states are one sentence plus one action", async () => {
  const user = userEvent.setup();
  const navigate = vi.fn();
  apiMock.tasks.mockResolvedValue([]);
  render(<Today navigate={navigate} openWork={vi.fn()} />);

  expect(await screen.findByText("No task is ready.")).toBeTruthy();
  expect(screen.queryByText(/Move an intention/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Open Kanban" }));
  expect(navigate).toHaveBeenCalledWith("Kanban");

  expect(
    screen.getByText("No proposals are waiting for review."),
  ).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Review" }));
  expect(navigate).toHaveBeenCalledWith("Review");

  expect(
    screen.getByText("No session source is configured yet."),
  ).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Open recorded sessions" }),
  );
  expect(navigate).toHaveBeenCalledWith("Review");
});

test("shows recorded session sources read-only without claiming agent execution", async () => {
  apiMock.sources.mockResolvedValue([
    source("hermes-local", "Hermes local", "ok", 4),
    source("codex", "Codex", "error", 0),
  ]);
  render(<Today navigate={vi.fn()} openWork={vi.fn()} />);

  expect(
    await screen.findByRole("heading", { name: "Recorded sessions" }),
  ).toBeTruthy();
  expect(
    document.querySelector(".today-session-total")?.textContent,
  ).toContain("4 recorded sessions available");
  expect(screen.getByText(/Read error/)).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: "Agent execution" }),
  ).toBeNull();
  expect(
    screen.queryByText(/no runs, tokens, or success rates are reported/i),
  ).toBeNull();
  expect(screen.queryByText(/\b\d+\s+(runs|tokens)\b/i)).toBeNull();
});

test("a failed section names the problem and retries without inventing data", async () => {
  const user = userEvent.setup();
  const recovered = task("recovered-1", "Recovered task", "ready");
  apiMock.tasks
    .mockRejectedValueOnce(new Error("Task store unavailable"))
    .mockResolvedValue([recovered]);
  render(<Today navigate={vi.fn()} openWork={vi.fn()} />);

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Task store unavailable");
  expect(screen.queryByText("Recovered task")).toBeNull();

  await user.click(
    screen.getByRole("button", { name: "Retry loading tasks" }),
  );

  expect(await screen.findByText("Recovered task")).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});

test("a slower earlier response cannot overwrite a newer overview", async () => {
  const user = userEvent.setup();
  const first = deferred<Task[]>();
  const second = deferred<Task[]>();
  apiMock.tasks
    .mockImplementationOnce(() => first.promise)
    .mockImplementationOnce(() => second.promise);
  render(<Today navigate={vi.fn()} openWork={vi.fn()} />);

  const refresh = screen.getByRole("button", {
    name: "Refresh daily overview",
  });
  await user.click(refresh);

  await act(async () => {
    second.resolve([task("newest-1", "Newest task", "ready")]);
    await second.promise;
  });
  expect(await screen.findByText("Newest task")).toBeTruthy();

  await act(async () => {
    first.resolve([task("stale-1", "Stale task", "ready")]);
    await first.promise;
  });
  await waitFor(() => expect(screen.queryByText("Stale task")).toBeNull());
  expect(screen.getByText("Newest task")).toBeTruthy();
});

test("mobile and reduced-motion styles stay token-based and single-column", () => {
  const css = readFileSync(
    resolvePath(process.cwd(), "src/components/today-overview.css"),
    "utf8",
  );
  expect(css).toMatch(/@media\s*\(max-width:\s*820px\)/);
  expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
});
