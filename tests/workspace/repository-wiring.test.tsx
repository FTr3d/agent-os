// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CloneJob, Workspace, WorkspaceFile } from "../../shared/types";

const apiMock = vi.hoisted(() => ({
  authStatus: vi.fn(),
  workspace: vi.fn(),
  workspaces: vi.fn(),
  entries: vi.fn(),
  trashList: vi.fn(),
  tasks: vi.fn(),
  proposals: vi.fn(),
  sources: vi.fn(),
  repositories: vi.fn(),
  registerWorkspace: vi.fn(),
  registerRepository: vi.fn(),
  startClone: vi.fn(),
  cloneJob: vi.fn(),
  cancelClone: vi.fn(),
  retryClone: vi.fn(),
  filesPage: vi.fn(),
  files: vi.fn(),
  file: vi.fn(),
  note: vi.fn(),
  search: vi.fn(),
  daily: vi.fn(),
}));

vi.mock("../../src/client/api", () => {
  class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
      this.name = "ApiError";
    }
  }
  return { api: apiMock, ApiError, isDemo: false };
});

import { RepositoryDialog } from "../../src/components/settings/RepositoryDialog";
import App from "../../src/App";
import {
  resetShellUtilities,
  useShellUtilities,
} from "../../src/app/navigation";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const canonical: Workspace = {
  id: "x-canonical",
  name: "X",
  root: "/host/x",
  excludes: [],
  dailyPattern: "Daily/YYYY-MM-DD.md",
};

const beta: Workspace = {
  id: "ws-beta",
  name: "Beta checkout",
  root: "/host/beta",
  excludes: [],
  dailyPattern: "Daily/YYYY-MM-DD.md",
};

function cloneJob(overrides: Partial<CloneJob> = {}): CloneJob {
  return {
    id: "job-1",
    workspaceId: "ws-beta",
    path: "repos/clone",
    state: "ready",
    detail: "Clone ready.",
    repositoryId: "repo-1",
    protection: "protected",
    retryable: false,
    destination: "visible",
    url: "https://example.com/org/repo.git",
    progress: null,
    createdAt: "2026-12-08T00:00:00.000Z",
    updatedAt: "2026-12-08T00:00:01.000Z",
    ...overrides,
  };
}

function file(path: string): WorkspaceFile {
  return {
    path,
    kind: "text",
    revision: "rev-1",
    size: 24,
    mediaType: "text/markdown",
  };
}

beforeEach(() => {
  resetShellUtilities();
  window.history.replaceState({}, "", "/");
  // The tab set persists across boots now; each test boots from a clean store.
  localStorage.clear();
  vi.resetAllMocks();
  apiMock.authStatus.mockResolvedValue({
    required: false,
    authenticated: false,
    user: null,
  });
  apiMock.workspace.mockResolvedValue({
    ...canonical,
    dailyPath: "Daily/2026-12-08.md",
  });
  apiMock.workspaces.mockResolvedValue([canonical, beta]);
  apiMock.entries.mockResolvedValue([
    { path: "Secret.md", kind: "file" },
    { path: "Daily", kind: "folder" },
  ]);
  apiMock.trashList.mockResolvedValue([]);
  apiMock.tasks.mockResolvedValue([]);
  apiMock.proposals.mockResolvedValue([]);
  apiMock.sources.mockResolvedValue([]);
  apiMock.repositories.mockResolvedValue([]);
  apiMock.filesPage.mockResolvedValue({
    files: [],
    nextCursor: null,
    warnings: [],
  });
  apiMock.files.mockResolvedValue([]);
  apiMock.file.mockRejectedValue(
    new Error("A folder must never be requested as file bytes."),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetShellUtilities();
});

async function openRepositories(user: ReturnType<typeof userEvent.setup>) {
  // Utilities moved into the strip's menu; Repositories is reached from there.
  await user.click(await screen.findByRole("button", { name: "Utilities" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Repositories" }));
  return screen.findByRole("dialog", { name: "Repositories" });
}

async function startReadyClone(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  workspaceName: RegExp,
) {
  await waitFor(() =>
    expect(within(dialog).queryByText(/Loading host workspaces/)).toBeNull(),
  );
  await user.click(within(dialog).getByRole("radio", { name: workspaceName }));
  await user.type(
    within(dialog).getByLabelText("Destination folder in workspace"),
    "repos/clone",
  );
  await user.type(
    within(dialog).getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(within(dialog).getByRole("button", { name: "Start clone" }));
}

test("App registers Repositories for its whole mount and removes it on unmount", async () => {
  const app = render(<App />);
  const probe = renderHook(() => useShellUtilities());
  await waitFor(() =>
    expect(probe.result.current.map((utility) => utility.id)).toEqual([
      "permissions",
      "recovery",
      "approvals",
      "providers",
      "routes",
      "import",
      "repositories",
    ]),
  );
  expect(
    probe.result.current.find((utility) => utility.id === "repositories")
      ?.label,
  ).toBe("Repositories");

  app.unmount();
  await waitFor(() => expect(probe.result.current).toHaveLength(0));
  probe.unmount();
});

test("a ready clone opens the destination's actual workspace, never the default workspace", async () => {
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.file.mockResolvedValue({
    file: file("repos/clone/README.md"),
    bytes: new TextEncoder().encode("hello README"),
  });
  apiMock.filesPage.mockImplementation(async (workspaceId: string) => ({
    files: workspaceId === "ws-beta" ? [file("repos/clone/README.md")] : [],
    nextCursor: null,
    warnings: [],
  }));

  const user = userEvent.setup();
  render(<App />);

  const dialog = await openRepositories(user);
  await startReadyClone(user, dialog, /Beta checkout/);

  await waitFor(() =>
    expect(apiMock.startClone).toHaveBeenCalledWith(
      "ws-beta",
      "repos/clone",
      "https://example.com/org/repo.git",
    ),
  );
  const browse = await within(dialog).findByRole("button", {
    name: "Open cloned folder",
  });
  await user.click(browse);

  await waitFor(() =>
    // The Notes tree loads one bounded page and paginates on request, so the
    // destination workspace is read with the adopted page size, not a
    // 500-entry walk repeated up to ten times.
    expect(apiMock.filesPage).toHaveBeenCalledWith("ws-beta", { limit: 200 }),
  );
  await waitFor(() => expect(screen.queryByText("README.md")).toBeTruthy());

  const url = new URL(window.location.href);
  expect(url.searchParams.get("surface")).toBe("Notes");
  expect(url.searchParams.get("workspaceId")).toBe("ws-beta");
  expect(url.searchParams.get("path")).toBe("repos/clone");

  // The explorer is shell furniture, so it lists the surface's default
  // workspace at boot; what must hold is that the destination is read from
  // its own workspace and its bytes never come from the canonical one.
  expect(
    apiMock.filesPage.mock.calls.some(([workspaceId]: unknown[]) =>
      String(workspaceId).includes("ws-beta"),
    ),
  ).toBe(true);
  expect(apiMock.file).not.toHaveBeenCalled();
  expect(screen.queryByText("Secret.md")).toBeNull();

  // Opening a file inside the cloned folder requests those bytes from the same
  // workspace; the canonical workspace id is never used for this path.
  // The utility dialog animates out; the tree becomes visible after it.
  const readme = await screen.findByRole("button", {
    name: "repos/clone/README.md",
  });
  await user.click(readme);
  await waitFor(() =>
    expect(apiMock.file).toHaveBeenCalledWith(
      "ws-beta",
      "repos/clone/README.md",
    ),
  );
  expect(
    apiMock.file.mock.calls.every(
      ([workspaceId]: unknown[]) => workspaceId === "ws-beta",
    ),
  ).toBe(true);
  expect(screen.getByText(/Selected workspace/i)).toBeTruthy();
});

test("auth loss closes the repository utility and returns focus to sign-in", async () => {
  const user = userEvent.setup();
  render(<App />);

  await openRepositories(user);

  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });

  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Repositories" })).toBeNull(),
  );
  const login = await screen.findByRole("dialog", { name: "Sign in" });
  const password = within(login).getByLabelText("Password");
  await waitFor(() => expect(document.activeElement).toBe(password));
  expect(document.querySelector(".app-shell")?.hasAttribute("inert")).toBe(
    true,
  );
});

test("an authoritative status read clears the obsolete unconfirmed-retry error", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(
    cloneJob({
      state: "failed",
      detail: "The initial recovery checkpoint failed.",
      repositoryId: null,
      protection: "none",
      retryable: true,
      destination: "visible",
      progress: null,
    }),
  );
  apiMock.retryClone.mockRejectedValue(new Error("lost response"));

  let resolveStatus: (job: CloneJob) => void = () => {};
  apiMock.cloneJob.mockReturnValue(
    new Promise<CloneJob>((resolve) => {
      resolveStatus = resolve;
    }),
  );

  render(
    <RepositoryDialog
      onClose={vi.fn()}
      onBrowseDestination={vi.fn()}
      pollIntervalMs={5}
    />,
  );

  const destination = screen.getByLabelText("Destination folder in workspace");
  // Wait for the dialog's workspace list to auto-select a destination before
  // starting a clone; the input itself is enabled immediately.
  await screen.findByText("/host/x");
  await user.type(destination, "repos/clone");
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));

  const retry = await screen.findByRole("button", {
    name: "Retry protection",
  });
  await user.click(retry);

  // The lost retry response is reported and uncertainty is visible.
  await screen.findByText(/Retry request failed: lost response/);
  expect(screen.getByText(/Outcome not confirmed/)).toBeTruthy();

  resolveStatus(
    cloneJob({
      id: "job-1",
      detail: "Clone ready.",
      protection: "protected",
      destination: "visible",
      retryable: false,
    }),
  );

  await screen.findByText(/Ready and protected/);
  // The M2 regression: once the same job's authoritative status reconciles,
  // the obsolete "outcome is unconfirmed" error is gone too — not only the
  // dedicated warning that shared its source branch.
  await waitFor(() =>
    expect(screen.queryByText(/Retry request failed/)).toBeNull(),
  );
  expect(screen.queryByText(/Outcome not confirmed/)).toBeNull();
});
