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

async function beginClone(
  user: ReturnType<typeof userEvent.setup>,
  path = "clones/repo",
  url = "https://example.com/org/repo.git",
) {
  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    path,
  );
  await user.type(screen.getByLabelText("Clone URL"), url);
  await user.click(screen.getByRole("button", { name: "Start clone" }));
}

async function confirmCloneCancel(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(screen.getByRole("button", { name: "Cancel clone" }));
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    within(dialog).getByRole("button", { name: "Cancel clone job" }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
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

test("keeps one observable job and blocks a second start until it settles", async () => {
  const user = userEvent.setup();
  let releasePoll: (job: CloneJob) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockImplementationOnce(
    () =>
      new Promise<CloneJob>((resolve) => {
        releasePoll = resolve;
      }),
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/a",
  );
  await user.type(
    screen.getByLabelText("Clone URL"),
    "https://example.com/org/a.git",
  );
  await user.click(screen.getByRole("button", { name: "Start clone" }));
  await waitFor(() => expect(apiMock.cloneJob).toHaveBeenCalledTimes(1));

  const start = screen.getByRole("button", {
    name: "Start clone",
  }) as HTMLButtonElement;
  expect(start.disabled).toBe(true);
  expect(
    screen.getByText(/One clone job is observed at a time/),
  ).toBeTruthy();

  await user.clear(screen.getByLabelText("Destination folder in workspace"));
  await user.type(
    screen.getByLabelText("Destination folder in workspace"),
    "clones/b",
  );
  start.click();
  expect(apiMock.startClone).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("button", { name: "Cancel clone" }),
  ).toBeTruthy();

  await act(async () => {
    releasePoll(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        destination: "visible",
        protection: "protected",
        progress: null,
      }),
    );
    await Promise.resolve();
  });
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Start clone",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
});

test("recovers observation after one transient poll error", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob
    .mockRejectedValueOnce(new Error("temporary offline"))
    .mockResolvedValueOnce(
      cloneJob({
        state: "running",
        detail: "Still cloning.",
        progress: { phase: "receiving", percent: 40 },
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        destination: "visible",
        protection: "protected",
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

  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  expect(apiMock.cloneJob.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(screen.queryByText(/temporary offline/)).toBeNull();
  expect(screen.queryByText(/Status checks paused/)).toBeNull();
});

test("pauses after bounded poll failures and resumes the same live job", async () => {
  const user = userEvent.setup();
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockRejectedValue(new Error("host status offline"));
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
    await screen.findByText(/Status checks stopped after 4 failed attempts/),
  ).toBeTruthy();
  expect(
    screen.getAllByText(/Status checks paused —/).length,
  ).toBeGreaterThan(0);
  expect(screen.getByText("Queued on host")).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Cancel clone",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  expect(
    (
      screen.getByRole("button", {
        name: "Start clone",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  const callsAtPause = apiMock.cloneJob.mock.calls.length;

  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "ready",
      detail: "Clone ready.",
      destination: "visible",
      protection: "protected",
      progress: null,
    }),
  );
  await user.click(
    screen.getByRole("button", { name: "Resume status checks" }),
  );
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  expect(apiMock.cloneJob.mock.calls.length).toBeGreaterThan(callsAtPause);
});

test("a failed cancellation keeps observing the live job", async () => {
  const user = userEvent.setup();
  let releaseFirstPoll: (job: CloneJob) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob
    .mockImplementationOnce(
      () =>
        new Promise<CloneJob>((resolve) => {
          releaseFirstPoll = resolve;
        }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        destination: "visible",
        protection: "protected",
        progress: null,
      }),
    );
  apiMock.cancelClone.mockRejectedValue(new Error("network down"));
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

  expect(
    await screen.findByText(/Cancellation failed: network down/),
  ).toBeTruthy();
  expect(screen.queryByText("Cancelled")).toBeNull();
  expect(
    await screen.findByText(/Ready and protected/),
  ).toBeTruthy();
  await waitFor(() =>
    expect(apiMock.cloneJob.mock.calls.length).toBeGreaterThanOrEqual(2),
  );

  await act(async () => {
    releaseFirstPoll(
      cloneJob({ state: "running", detail: "Stale response." }),
    );
    await Promise.resolve();
  });
  expect(screen.queryByText("Stale response.")).toBeNull();
});

test("late repository registration for A never appears under selected B", async () => {
  const user = userEvent.setup();
  const other = workspace({
    id: "workspace-b",
    name: "Second Workspace",
    root: "/host/second",
  });
  apiMock.workspaces.mockResolvedValue([workspace(), other]);
  let releaseRegistration: (repository: Repository) => void = () => {};
  apiMock.registerRepository.mockImplementation(
    () =>
      new Promise<Repository>((resolve) => {
        releaseRegistration = resolve;
      }),
  );
  apiMock.repositories.mockImplementation(async (id: string) =>
    id === "workspace-b"
      ? [
          repository({
            id: "repo-b",
            workspaceId: "workspace-b",
            path: "other",
            protected: false,
          }),
        ]
      : [],
  );
  renderDialog();
  await waitForWorkspace();

  await user.type(
    screen.getByLabelText("Repository path in workspace"),
    "app",
  );
  await user.click(
    screen.getByRole("button", { name: "Register repository" }),
  );
  await waitFor(() =>
    expect(apiMock.registerRepository).toHaveBeenCalledWith(
      "x-canonical",
      "app",
    ),
  );

  await user.click(
    screen.getByRole("radio", { name: /Second Workspace/ }),
  );
  await waitFor(() =>
    expect(
      screen
        .getByRole("radio", { name: /Second Workspace/ })
        .getAttribute("aria-checked"),
    ).toBe("true"),
  );
  expect(await screen.findByText("other")).toBeTruthy();

  await act(async () => {
    releaseRegistration(
      repository({ path: "app", workspaceId: "x-canonical", protected: true }),
    );
    await Promise.resolve();
  });

  expect(
    await screen.findByText(
      /Registered app in workspace "Sample X". Switch back/,
    ),
  ).toBeTruthy();
  const list = screen.getByRole("list", {
    name: "Repositories in selected workspace",
  });
  expect(within(list).queryByText("app")).toBeNull();
  expect(within(list).getByText("other")).toBeTruthy();
  expect(screen.queryByText("Protected")).toBeNull();

  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Refresh repositories",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  apiMock.repositories.mockRejectedValueOnce(new Error("list offline"));
  await user.click(
    screen.getByRole("button", { name: "Refresh repositories" }),
  );
  expect(await screen.findByText(/list offline/)).toBeTruthy();
  expect(within(list).queryByText("app")).toBeNull();
  expect(within(list).getByText("other")).toBeTruthy();
});

test("workspace radios support roving arrow-key selection", async () => {
  const user = userEvent.setup();
  const other = workspace({
    id: "workspace-b",
    name: "Second Workspace",
    root: "/host/second",
  });
  apiMock.workspaces.mockResolvedValue([workspace(), other]);
  apiMock.repositories.mockImplementation(async (id: string) =>
    id === "workspace-b"
      ? [
          repository({
            id: "repo-b",
            workspaceId: "workspace-b",
            path: "other",
          }),
        ]
      : [],
  );
  renderDialog();
  await waitForWorkspace();

  const first = screen.getByRole("radio", { name: /Sample X/ });
  const second = screen.getByRole("radio", { name: /Second Workspace/ });
  expect(first.tabIndex).toBe(0);
  expect(second.tabIndex).toBe(-1);

  first.focus();
  await user.keyboard("{ArrowDown}");
  await waitFor(() =>
    expect(second.getAttribute("aria-checked")).toBe("true"),
  );
  expect(document.activeElement).toBe(second);
  await waitFor(() =>
    expect(apiMock.repositories).toHaveBeenCalledWith("workspace-b"),
  );

  await user.keyboard("{ArrowUp}");
  await waitFor(() =>
    expect(first.getAttribute("aria-checked")).toBe("true"),
  );
  expect(document.activeElement).toBe(first);
});

test("a terminal retry response refreshes the selected repository list", async () => {
  const user = userEvent.setup();
  let listed = [
    repository({ protected: false, path: "app", kind: "git-directory" }),
  ];
  apiMock.repositories.mockImplementation(async () => listed);
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "failed",
      detail: "Initial checkpoint failed.",
      destination: "visible",
      protection: "none",
      retryable: true,
      progress: null,
    }),
  );
  apiMock.retryClone.mockResolvedValue(
    cloneJob({
      state: "ready",
      detail: "Retry complete.",
      destination: "visible",
      protection: "protected",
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
  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  expect(screen.getByText("Unprotected")).toBeTruthy();

  listed = [repository({ protected: true, path: "app" })];
  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  expect(
    await screen.findByText("Protected"),
  ).toBeTruthy();
  expect(screen.queryByText("Unprotected")).toBeNull();
  await waitFor(() =>
    expect(apiMock.repositories.mock.calls.length).toBeGreaterThanOrEqual(2),
  );
});

test("a lost retry response keeps the same job observed through checkpointing to ready", async () => {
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
        progress: null,
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "checkpointing",
        detail: "Retrying checkpoint.",
        destination: "visible",
        protection: "none",
        retryable: false,
        progress: { phase: "checkpointing", percent: 50 },
      }),
    )
    .mockResolvedValueOnce(
      cloneJob({
        state: "ready",
        detail: "Retry complete.",
        destination: "visible",
        protection: "protected",
        retryable: false,
        progress: null,
      }),
    );
  apiMock.retryClone.mockRejectedValue(new Error("connection lost"));
  renderDialog({ pollIntervalMs: 200 });
  await waitForWorkspace();
  await beginClone(user);

  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );

  expect(await screen.findByText(/Retry request failed/)).toBeTruthy();
  expect(screen.getByText(/Outcome not confirmed/)).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Start clone",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);

  expect(
    await screen.findByText("Creating initial recovery checkpoint"),
  ).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Start clone",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);

  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Start clone",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(screen.queryByText(/Outcome not confirmed/)).toBeNull();
  expect(apiMock.startClone).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/x-canonical · clones\/repo/)).toBeTruthy();
});

test("an unconfirmed terminal job can pause and resume status checks", async () => {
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
        progress: null,
      }),
    )
    .mockRejectedValue(new Error("status offline"));
  apiMock.retryClone.mockRejectedValue(new Error("connection lost"));
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);

  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );

  expect(
    await screen.findByText(/Status checks stopped after 4 failed attempts/),
  ).toBeTruthy();
  expect(screen.getByText(/Outcome not confirmed/)).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Start clone",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: "Retry protection",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);

  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "ready",
      detail: "Retry complete.",
      destination: "visible",
      protection: "protected",
      retryable: false,
      progress: null,
    }),
  );
  await user.click(
    screen.getByRole("button", { name: "Resume status checks" }),
  );
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();
  await waitFor(() =>
    expect(
      (
        screen.getByRole("button", {
          name: "Start clone",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(apiMock.startClone).toHaveBeenCalledTimes(1);
});

test("a successful cancellation after auth loss is dropped", async () => {
  const user = userEvent.setup();
  let resolveCancel: (job: CloneJob) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({ state: "running", detail: "Still cloning." }),
  );
  apiMock.cancelClone.mockImplementation(
    () =>
      new Promise<CloneJob>((resolve) => {
        resolveCancel = resolve;
      }),
  );
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);
  await waitFor(() => expect(apiMock.cloneJob).toHaveBeenCalled());

  await confirmCloneCancel(user);
  await waitFor(() => expect(apiMock.cancelClone).toHaveBeenCalledTimes(1));

  const repositoryCalls = apiMock.repositories.mock.calls.length;
  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  expect(await screen.findByText(/Session expired/)).toBeTruthy();

  await act(async () => {
    resolveCancel(
      cloneJob({
        state: "cancelled",
        detail: "Clone cancelled.",
        progress: null,
      }),
    );
    await Promise.resolve();
  });

  expect(screen.queryByText("Cancelled")).toBeNull();
  expect(screen.queryByText(/Cancellation requested on the host/)).toBeNull();
  expect(apiMock.repositories.mock.calls.length).toBe(repositoryCalls);
});

test("a successful protection retry after auth loss is dropped", async () => {
  const user = userEvent.setup();
  let resolveRetry: (job: CloneJob) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "failed",
      detail: "Initial checkpoint failed.",
      destination: "visible",
      protection: "none",
      retryable: true,
      progress: null,
    }),
  );
  apiMock.retryClone.mockImplementation(
    () =>
      new Promise<CloneJob>((resolve) => {
        resolveRetry = resolve;
      }),
  );
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);

  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );
  await waitFor(() => expect(apiMock.retryClone).toHaveBeenCalledTimes(1));

  const repositoryCalls = apiMock.repositories.mock.calls.length;
  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  expect(await screen.findByText(/Session expired/)).toBeTruthy();

  await act(async () => {
    resolveRetry(
      cloneJob({
        state: "ready",
        detail: "Retry complete.",
        destination: "visible",
        protection: "protected",
        retryable: false,
        progress: null,
      }),
    );
    await Promise.resolve();
  });

  expect(screen.queryByText(/Ready and protected/)).toBeNull();
  expect(screen.queryByText(/Recovery checkpoint confirmed/)).toBeNull();
  expect(apiMock.repositories.mock.calls.length).toBe(repositoryCalls);
});

test("a failed cancellation after auth loss does not restart observation", async () => {
  const user = userEvent.setup();
  let rejectCancel: (cause: Error) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({ state: "running", detail: "Still cloning." }),
  );
  apiMock.cancelClone.mockImplementation(
    () =>
      new Promise<CloneJob>((_resolve, reject) => {
        rejectCancel = reject;
      }),
  );
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);
  await waitFor(() => expect(apiMock.cloneJob).toHaveBeenCalled());

  await confirmCloneCancel(user);
  await waitFor(() => expect(apiMock.cancelClone).toHaveBeenCalledTimes(1));
  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  expect(await screen.findByText(/Session expired/)).toBeTruthy();
  const pollsAfterAuth = apiMock.cloneJob.mock.calls.length;

  await act(async () => {
    rejectCancel(new Error("network down"));
    await Promise.resolve();
  });

  expect(screen.queryByText(/Cancellation failed/)).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(apiMock.cloneJob.mock.calls.length).toBe(pollsAfterAuth);
});

test("a failed protection retry after auth loss is dropped", async () => {
  const user = userEvent.setup();
  let rejectRetry: (cause: Error) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockResolvedValue(
    cloneJob({
      state: "failed",
      detail: "Initial checkpoint failed.",
      destination: "visible",
      protection: "none",
      retryable: true,
      progress: null,
    }),
  );
  apiMock.retryClone.mockImplementation(
    () =>
      new Promise<CloneJob>((_resolve, reject) => {
        rejectRetry = reject;
      }),
  );
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);

  expect(
    await screen.findByText(/Recovery required — unprotected/),
  ).toBeTruthy();
  await user.click(
    screen.getByRole("button", { name: "Retry protection" }),
  );
  await waitFor(() => expect(apiMock.retryClone).toHaveBeenCalledTimes(1));
  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  expect(await screen.findByText(/Session expired/)).toBeTruthy();
  const pollsAfterAuth = apiMock.cloneJob.mock.calls.length;

  await act(async () => {
    rejectRetry(new Error("connection lost"));
    await Promise.resolve();
  });

  expect(screen.queryByText(/Retry request failed/)).toBeNull();
  expect(screen.queryByText(/Retry failed/)).toBeNull();
  expect(screen.queryByText(/connection lost/)).toBeNull();
  expect(screen.queryByText(/Outcome not confirmed/)).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(apiMock.cloneJob.mock.calls.length).toBe(pollsAfterAuth);
});

test("a late cancellation failure after ready does not claim observation", async () => {
  const user = userEvent.setup();
  let releasePoll: (job: CloneJob) => void = () => {};
  let rejectCancel: (cause: Error) => void = () => {};
  apiMock.startClone.mockResolvedValue(cloneJob());
  apiMock.cloneJob.mockImplementationOnce(
    () =>
      new Promise<CloneJob>((resolve) => {
        releasePoll = resolve;
      }),
  );
  apiMock.cancelClone.mockImplementation(
    () =>
      new Promise<CloneJob>((_resolve, reject) => {
        rejectCancel = reject;
      }),
  );
  renderDialog();
  await waitForWorkspace();
  await beginClone(user);
  await waitFor(() => expect(apiMock.cloneJob).toHaveBeenCalledTimes(1));

  await confirmCloneCancel(user);
  await waitFor(() => expect(apiMock.cancelClone).toHaveBeenCalledTimes(1));

  await act(async () => {
    releasePoll(
      cloneJob({
        state: "ready",
        detail: "Clone ready.",
        destination: "visible",
        protection: "protected",
        progress: null,
      }),
    );
    await Promise.resolve();
  });
  expect(await screen.findByText(/Ready and protected/)).toBeTruthy();

  await act(async () => {
    rejectCancel(new Error("Clone job already completed"));
    await Promise.resolve();
  });

  expect(
    await screen.findByText(/already reported Ready/),
  ).toBeTruthy();
  expect(screen.queryByText(/still being observed/)).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(apiMock.cloneJob).toHaveBeenCalledTimes(1);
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
