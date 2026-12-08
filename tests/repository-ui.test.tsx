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
import type { CloneJob, Repository, Workspace } from "../shared/types";

const apiMock = vi.hoisted(() => ({
  workspaces: vi.fn(),
  repositories: vi.fn(),
  registerWorkspace: vi.fn(),
  registerRepository: vi.fn(),
  startClone: vi.fn(),
  cloneJob: vi.fn(),
  cancelClone: vi.fn(),
  retryClone: vi.fn(),
}));

vi.mock("../src/api", () => {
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

import { ApiError } from "../src/api";
import {
  RepositoryDialog,
  registerRepositoryUtility,
  type RepositoryDialogProps,
} from "../src/components/RepositoryDialog";
import { resetShellUtilities, useShellUtilities } from "../src/navigation";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "x-canonical",
    name: "Sample X",
    root: "/host/sample",
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
    ...overrides,
  };
}

function repository(overrides: Partial<Repository> = {}): Repository {
  return {
    id: "repo-1",
    workspaceId: "x-canonical",
    path: "app",
    protected: true,
    kind: "git-directory",
    ...overrides,
  };
}

function cloneJob(overrides: Partial<CloneJob> = {}): CloneJob {
  return {
    id: "job-1",
    workspaceId: "x-canonical",
    path: "clones/repo",
    state: "queued",
    detail: "Clone queued.",
    repositoryId: null,
    protection: "none",
    retryable: false,
    destination: "absent",
    url: "https://example.com/org/repo.git",
    progress: { phase: "connecting", percent: 0 },
    createdAt: "2026-12-07T12:00:00.000Z",
    updatedAt: "2026-12-07T12:00:00.000Z",
    ...overrides,
  };
}

function renderDialog(overrides: Partial<RepositoryDialogProps> = {}) {
  const onClose = vi.fn();
  const onBrowseDestination = vi.fn();
  const view = render(
    <RepositoryDialog
      onClose={onClose}
      onBrowseDestination={onBrowseDestination}
      pollIntervalMs={5}
      demo={false}
      {...overrides}
    />,
  );
  return { onClose, onBrowseDestination, view };
}

async function waitForWorkspace() {
  await screen.findByRole("radio", { name: /Sample X/ });
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.workspaces.mockResolvedValue([workspace()]);
  apiMock.repositories.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetShellUtilities();
});

test("registers an existing host workspace and selects its repositories", async () => {
  const user = userEvent.setup();
  const created = workspace({
    id: "new-id",
    name: "New Workspace",
    root: "/host/new",
  });
  apiMock.registerWorkspace.mockResolvedValue(created);
  apiMock.repositories.mockImplementation(async (id: string) =>
    id === "new-id"
      ? [
          repository({
            id: "new-repo",
            workspaceId: "new-id",
            path: "new-repo",
          }),
        ]
      : [],
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Host folder path"),
    " /host/new ",
  );
  await user.type(
    screen.getByLabelText("Workspace name (optional)"),
    "New Workspace",
  );
  await user.type(screen.getByLabelText("Workspace id (optional)"), "new-id");
  await user.click(screen.getByRole("button", { name: "Register workspace" }));

  await waitFor(() =>
    expect(apiMock.registerWorkspace).toHaveBeenCalledWith({
      path: "/host/new",
      name: "New Workspace",
      id: "new-id",
    }),
  );
  expect(
    await screen.findByText(/Registered "New Workspace" at \/host\/new/),
  ).toBeTruthy();
  const selected = await screen.findByRole("radio", {
    name: /New Workspace/,
  });
  expect(selected.getAttribute("aria-checked")).toBe("true");
  await waitFor(() =>
    expect(apiMock.repositories).toHaveBeenCalledWith("new-id"),
  );
  expect(await screen.findByText("new-repo")).toBeTruthy();
});

test("registers a repository through the selected workspace API", async () => {
  const user = userEvent.setup();
  apiMock.registerRepository.mockResolvedValue(repository());
  apiMock.repositories
    .mockReset()
    .mockResolvedValueOnce([])
    .mockResolvedValue([repository()]);
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Repository path in workspace"),
    "app{Enter}",
  );

  await waitFor(() =>
    expect(apiMock.registerRepository).toHaveBeenCalledWith(
      "x-canonical",
      "app",
    ),
  );
  expect(await screen.findByText("app")).toBeTruthy();
  expect(await screen.findByText("Protected")).toBeTruthy();
  expect(screen.queryByText("Unprotected")).toBeNull();
});

test("keeps an unprotected registered repository truthful", async () => {
  const user = userEvent.setup();
  const unprotected = repository({
    protected: false,
    kind: "git-file",
    path: ".",
  });
  apiMock.registerRepository.mockResolvedValue(unprotected);
  apiMock.repositories
    .mockReset()
    .mockResolvedValueOnce([])
    .mockResolvedValue([unprotected]);
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Repository path in workspace"),
    ".",
  );
  await user.click(screen.getByRole("button", { name: "Register repository" }));

  expect(await screen.findByText("Unprotected")).toBeTruthy();
  expect(screen.getByText(/this is not a protected success/)).toBeTruthy();
  expect(await screen.findByText("Git pointer file")).toBeTruthy();
  expect(screen.queryByText("Protected")).toBeNull();
});

test("polls a real clone job through running, checkpointing and ready states", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob
    .mockResolvedValueOnce(
      cloneJob({
        state: "running",
        detail: "Receiving repository.",
        progress: { phase: "receiving", percent: 42 },
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "checkpointing",
        detail: "Checkpointing.",
        destination: "visible",
        progress: { phase: "checkpointing", percent: 90 },
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        repositoryId: "repo-1",
        protection: "protected",
        destination: "visible",
        progress: null,
      }),
    );
  const { onBrowseDestination, onClose } = renderDialog({
    pollIntervalMs: 80,
  });
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));

  await waitFor(() =>
    expect(apiMock.startClone).toHaveBeenCalledWith(
      "x-canonical",
      "clones/repo",
      "https://example.com/org/repo.git",
    ),
  );
  expect(await screen.findByText("Cloning on host")).toBeTruthy();
  expect(
    await screen.findByText("Creating initial recovery checkpoint"),
  ).toBeTruthy();
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  await waitFor(() =>
    expect(apiMock.repositories.mock.calls.length).toBeGreaterThanOrEqual(2),
  );

  await user.click(
    screen.getByRole("button", { name: "Open cloned folder" }),
  );
  expect(onBrowseDestination).toHaveBeenCalledWith({
    workspaceId: "x-canonical",
    path: "clones/repo",
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("shows a failed checkpoint as visible but unprotected and retries it", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob
    .mockResolvedValueOnce(
      cloneJob({
        state: "failed",
        detail: "Initial checkpoint failed.",
        destination: "visible",
        protection: "none",
        retryable: true,
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "checkpointing",
        detail: "Retrying checkpoint.",
        destination: "visible",
        retryable: false,
        progress: { phase: "checkpointing", percent: 50 },
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        destination: "visible",
        protection: "protected",
        retryable: false,
        progress: null,
      }),
    );
  apiMock.retryClone.mockResolvedValue(
    cloneJob({
      state: "checkpointing",
      detail: "Retrying checkpoint.",
      destination: "visible",
      retryable: false,
      progress: { phase: "checkpointing", percent: 50 },
    }),
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "git@example.com:org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));

  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  expect(screen.queryByText(/Ready and protected/)).toBeNull();
  expect(screen.getByText(/files are visible/)).toBeTruthy();

  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );
  await waitFor(() =>
    expect(apiMock.retryClone).toHaveBeenCalledWith("job-1"),
  );
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
});

test("reports a failed clone with no published destination without a browse action", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "failed",
      detail: "Clone failed.",
      destination: "absent",
      protection: "none",
      retryable: false,
      progress: null,
    }),
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));

  expect(await screen.findByText("Failed")).toBeTruthy();
  expect(
    await screen.findByText(/No destination was published/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Open cloned folder" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry protection" })).toBeNull();
});

test("cancels a job and ignores a stale in-flight poll response", async () => {
  const user = userEvent.setup();
  let releasePoll: (job: CloneJob) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockImplementationOnce(
    () =>
      new Promise<CloneJob>((resolve) => {
        releasePoll = resolve;
      }),
  );
  apiMock.cancelClone.mockResolvedValue(
    cloneJob({
      state: "cancelled",
      detail: "Clone cancelled; no destination was published.",
      destination: "absent",
      progress: null,
    }),
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));
  await waitFor(() => expect(apiMock.cloneJob).toHaveBeenCalledTimes(1));

  await user.click(screen.getByRole("button", { name: "Cancel clone" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Cancel clone job" }),
  );

  await waitFor(() => expect(apiMock.cancelClone).toHaveBeenCalledWith("job-1"));
  expect(await screen.findByText("Cancelled")).toBeTruthy();

  await act(async () => {
    releasePoll(cloneJob({ state: "running", detail: "Stale response." }));
    await Promise.resolve();
  });

  expect(screen.getByText("Cancelled")).toBeTruthy();
  expect(screen.queryByText("Cloning on host")).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(apiMock.cloneJob).toHaveBeenCalledTimes(1);
});

test("stops polling and explains auth loss without claiming progress", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockRejectedValue(
    new ApiError(401, "Authentication required"),
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));

  expect(
    await screen.findByText(/Session expired\. Sign in again/),
  ).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Start clone" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    (screen.getByRole("button", { name: "Cancel clone" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(apiMock.cloneJob).toHaveBeenCalledTimes(1);
});

test("clears the poll timer when the dialog unmounts", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({ state: "running", detail: "Still cloning." }),
  );
  const { view } = renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/repo",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/repo.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));
  await waitFor(() =>
    expect(apiMock.cloneJob.mock.calls.length).toBeGreaterThanOrEqual(2),
  );

  view.unmount();
  const callsAtUnmount = apiMock.cloneJob.mock.calls.length;
  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(apiMock.cloneJob).toHaveBeenCalledTimes(callsAtUnmount);
});

test("disables host-only actions in the demo with an explanation and no fake job", async () => {
  render(
    <RepositoryDialog
      onClose={vi.fn()}
      onBrowseDestination={vi.fn()}
      pollIntervalMs={5}
      demo
    />,
  );

  expect(
    screen.getByText(/Host actions are unavailable in the browser demo/),
  ).toBeTruthy();
  expect(screen.getByText(/No job is queued, polled or fabricated/)).toBeTruthy();
  expect(
    (screen.getByLabelText("Host folder path") as HTMLInputElement).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: "Register workspace",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: "Register repository",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (screen.getByRole("button", { name: "Start clone" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(screen.queryByText("Clone job")).toBeNull();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(apiMock.workspaces).not.toHaveBeenCalled();
  expect(apiMock.startClone).not.toHaveBeenCalled();
  expect(apiMock.registerWorkspace).not.toHaveBeenCalled();
  expect(apiMock.registerRepository).not.toHaveBeenCalled();
});

test("registers a reachable-ready shell utility and cleans it up", () => {
  const { result } = renderHook(() => useShellUtilities());
  let unregister: (() => void) | undefined;

  act(() => {
    unregister = registerRepositoryUtility({
      onBrowseDestination: vi.fn(),
    });
  });

  expect(result.current.map((utility) => utility.id)).toEqual([
    "repositories",
  ]);
  expect(result.current[0].label).toBe("Repositories");
  expect(result.current[0].status).toBe("available");
  expect(typeof result.current[0].render).toBe("function");

  act(() => unregister?.());
  expect(result.current).toHaveLength(0);
});
