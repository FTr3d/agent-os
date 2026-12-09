// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { SessionSummary } from "../shared/types";

const apiMock = vi.hoisted(() => ({
  sessions: vi.fn(),
}));

vi.mock("../src/api", () => ({
  api: apiMock,
  isDemo: false,
  ApiError: class ApiError extends Error {},
}));

import { ShellPanel } from "../src/components/ShellPanel";

function session(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "hermes-local:abc123",
    source: "hermes-local",
    externalId: "abc123",
    title: "Refactor the ingest pipeline",
    model: null,
    cwd: null,
    gitBranch: null,
    startedAt: "2026-12-09T09:00:00Z",
    endedAt: null,
    archived: false,
    tokens: null,
    messageCount: 4,
    turnCount: 2,
    userTurns: 1,
    assistantTurns: 1,
    toolCalls: 0,
    lastActivityAt: "2026-12-09T09:30:00Z",
    proposalId: null,
    ...overrides,
  };
}

function openSessionsPanel() {
  return userEvent.click(screen.getByRole("button", { name: "Sessions panel" }));
}

function openFilesPanel() {
  return userEvent.click(screen.getByRole("button", { name: "Files panel" }));
}

// Derive the expected date from the same Intl options production uses, so the
// assertion is locale-independent (production formats with the runtime
// locale; the test mirrors exactly that, whatever it is).
function expectedDateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function rowText(source: string, rest: string) {
  return screen.getByText((_, element) => {
    if (!element || element.tagName !== "DIV") return false;
    return element.textContent === `${source} · ${rest}`;
  });
}

beforeEach(() => {
  apiMock.sessions.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("ShellPanel sessions view", () => {
  test("renders one row per session with title, source, time and message count", async () => {
    apiMock.sessions.mockResolvedValue([
      session(),
      session({
        id: "codex:xyz789",
        source: "codex",
        externalId: "xyz789",
        title: "",
        messageCount: 1,
      }),
    ]);

    render(<ShellPanel />);

    // Lazy: nothing is fetched while the Files view is showing.
    expect(apiMock.sessions).not.toHaveBeenCalled();

    await openSessionsPanel();

    await waitFor(() => {
      expect(screen.getByText("Refactor the ingest pipeline")).toBeTruthy();
    });
    // Untitled session falls back to its external id.
    expect(screen.getByText("xyz789")).toBeTruthy();
    const dateLabel = expectedDateLabel("2026-12-09T09:30:00Z");
    expect(rowText("hermes-local", `${dateLabel} · 4 messages`)).toBeTruthy();
    expect(rowText("codex", `${dateLabel} · 1 message`)).toBeTruthy();

    // Fetched exactly once on the first switch to Sessions.
    expect(apiMock.sessions).toHaveBeenCalledTimes(1);
  });

  test("shows the empty state when there are no sessions", async () => {
    apiMock.sessions.mockResolvedValue([]);

    render(<ShellPanel />);
    await openSessionsPanel();

    await waitFor(() => {
      expect(
        screen.getByText("No agent sessions yet — connect an agent."),
      ).toBeTruthy();
    });
    expect(apiMock.sessions).toHaveBeenCalledTimes(1);
  });

  test("shows the error state and Retry re-runs the fetch", async () => {
    apiMock.sessions.mockRejectedValueOnce(new Error("offline"));
    apiMock.sessions.mockResolvedValueOnce([session()]);

    render(<ShellPanel />);
    await openSessionsPanel();

    await waitFor(() => {
      expect(screen.getByText("Could not read sessions.")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(apiMock.sessions).toHaveBeenCalledTimes(1);

    // A failure must NOT trigger a fresh automatic fetch: switching away to
    // Files and back to Sessions keeps the request count at one. Only the
    // explicit Retry button refetches.
    await openFilesPanel();
    await openSessionsPanel();
    await waitFor(() => {
      expect(screen.getByText("Could not read sessions.")).toBeTruthy();
    });
    expect(apiMock.sessions).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByText("Refactor the ingest pipeline")).toBeTruthy();
    });
    expect(apiMock.sessions).toHaveBeenCalledTimes(2);
  });
});
