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
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type {
  HistoryPurgePreview,
  HistoryPurgeResult,
  RecoveryPolicy,
  RecoveryStatus,
  Workspace,
} from "../../shared/types";
import { createApp } from "../../domain/app.js";
import { api } from "../../src/client/api";
import App from "../../src/App";
import { createDemoApi } from "../../src/client/demo";
import {
  RecoverySettingsPanel,
  type RecoveryClient,
} from "../../src/components/settings/RecoverySettings";
import {
  resetShellUtilities,
  useShellUtilities,
} from "../../src/app/navigation";

const PASSWORD = "recovery settings password";
const WORKSPACE_ID = "x-canonical";
let root: string;
let vault: string;
let baseUrl: string;
let server: Server;
let cookie = "";
let expireCookie = false;
let requestPaths: string[] = [];
const nativeFetch = globalThis.fetch;

async function startServer() {
  resetShellUtilities();
  window.history.replaceState({}, "", "/");
  cookie = "";
  expireCookie = false;
  requestPaths = [];
  root = await mkdtemp(join(tmpdir(), "agent-os-recovery-settings-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  const app = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: { AGENT_OS_PASSWORD: PASSWORD },
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await app.locals.ready;
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    requestPaths.push(input);
    const headers = new Headers(init?.headers);
    if (cookie && !expireCookie) headers.set("Cookie", cookie);
    const response = await nativeFetch(baseUrl + input, { ...init, headers });
    const issued = response.headers.get("set-cookie");
    if (issued) {
      const pair = issued.split(";")[0];
      cookie = pair.endsWith("=") ? "" : pair;
    }
    return response;
  });
}

beforeEach(async () => {
  localStorage.clear();
  await startServer();
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetShellUtilities();
  if (server) {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
  if (root) {
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 20,
    });
  }
});

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole("dialog", { name: "Sign in" });
  await user.type(within(dialog).getByLabelText("Password"), PASSWORD);
  await user.click(within(dialog).getByRole("button", { name: "Sign in" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Sign in" })).toBeNull(),
  );
}

async function openRecovery(user: ReturnType<typeof userEvent.setup>) {
  const trigger = screen.getByRole("button", { name: "Utilities" });
  await user.click(trigger);
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Recovery" }));
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(within(panel).queryByText(/Loading recovery state/)).toBeNull(),
  );
  return { panel, trigger };
}

function textIncludes(container: HTMLElement, pattern: RegExp): boolean {
  return pattern.test(container.textContent ?? "");
}

function reviewedPolicy(
  overrides: Partial<RecoveryPolicy> = {},
): RecoveryPolicy {
  return {
    workspaceId: WORKSPACE_ID,
    includes: [],
    updatedAt: "2026-12-07T09:00:00.000Z",
    reviewed: true,
    reviewedAt: "2026-12-07T09:00:00.000Z",
    signature: "a".repeat(64),
    reviewRequired: false,
    defaultExclusions: ["Dependency and build caches at any depth"],
    immutableExclusions: [
      "Git metadata (`.git` directories and pointer files)",
    ],
    limitations: ["A checkpoint covers stable bytes, not one atomic instant."],
    ...overrides,
  };
}

function statusFixture(
  overrides: Partial<RecoveryStatus> = {},
): RecoveryStatus {
  return {
    workspaceId: WORKSPACE_ID,
    ok: true,
    recoveryRequired: false,
    pending: 0,
    detail: "History store is healthy.",
    usage: {
      workspaceId: WORKSPACE_ID,
      bytes: 2048,
      snapshots: 3,
      measured: "reachable-history",
      detail: "Reachable history objects and manifests only.",
    },
    policy: reviewedPolicy(),
    history: {
      ok: true,
      detail: "History store is healthy.",
      version: 1,
      lastScanAt: "2026-12-07T10:00:00.000Z",
      lastError: null,
      limitations: [],
    },
    reviewRequired: false,
    capture: { state: "ready", detail: "The reviewed policy admits capture." },
    ...overrides,
  };
}

function fakeClient(status: RecoveryStatus): RecoveryClient {
  const workspace: Workspace = {
    id: WORKSPACE_ID,
    name: "Sample X",
    root: "/workspace",
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
  };
  const preview: HistoryPurgePreview = {
    token: "token",
    workspaceId: WORKSPACE_ID,
    snapshots: [],
    headId: null,
    bytes: 0,
    warnings: [],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    secureErase: false,
  };
  const result: HistoryPurgeResult = {
    workspaceId: WORKSPACE_ID,
    removedSnapshots: 0,
    bytes: 0,
    secureErase: false,
    unreachableObjects: true,
    detail: "Nothing to remove.",
  };
  return {
    workspace: async () => workspace,
    recoveryStatus: async () => status,
    updateRecoveryPolicy: async () => status.policy,
    purgePreview: async () => preview,
    purgeHistory: async () => result,
  };
}

test("first-run review flow blocks capture until the effective policy is acknowledged", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);

  const { panel } = await openRecovery(user);
  expect(textIncludes(panel, /Capture blocked: policy review required/)).toBe(
    true,
  );
  expect(textIncludes(panel, /Blocked — policy review required/)).toBe(true);
  expect(textIncludes(panel, /Never captured \(cannot be overridden\)/)).toBe(
    true,
  );
  expect(textIncludes(panel, /Git metadata/)).toBe(true);
  expect(textIncludes(panel, /Dependency and build caches/)).toBe(true);

  const review = within(panel).getByRole("button", {
    name: "Review and save policy",
  });
  expect((review as HTMLButtonElement).disabled).toBe(true);

  const includes = within(panel).getByLabelText(
    "Additional includes (workspace-relative globs)",
  );
  await user.type(includes, "Build/**");
  expect((review as HTMLButtonElement).disabled).toBe(true);

  await user.click(
    within(panel).getByRole("checkbox", {
      name: /I reviewed the effective policy above/,
    }),
  );
  await waitFor(() =>
    expect((review as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(review);

  await waitFor(
    () => expect(textIncludes(panel, /Policy saved and reviewed/)).toBe(true),
    { timeout: 5000 },
  );
  expect(textIncludes(panel, /Admitted by the reviewed policy/)).toBe(true);
  expect(textIncludes(panel, /Policy reviewed\./)).toBe(true);
  expect(textIncludes(panel, /Build\/\*\*/)).toBe(true);
  expect(requestPaths.some((path) => path.includes(`/recovery/policy`))).toBe(
    true,
  );
  // The acknowledgement is never left checked after saving.
  expect(
    (
      within(panel).getByRole("checkbox", {
        name: /I reviewed the effective policy above/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(false);
});

test("purge shows a preview, refuses a weak confirmation, and reports the real result", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);
  // Acknowledge through the real endpoint, then create a real checkpoint so
  // the purge preview has something to remove. This is the same ordering the
  // first-run test proves the UI enforces.
  await act(async () => {
    await api.updateRecoveryPolicy(WORKSPACE_ID, [], true);
    await api.createSnapshot(WORKSPACE_ID, {
      cause: "manual",
      label: "before purge",
    });
  });

  const { panel } = await openRecovery(user);
  await user.click(
    within(panel).getByRole("button", { name: "Preview purge" }),
  );
  const preview = await within(panel).findByRole("region", {
    name: "Purge preview",
  });
  expect(textIncludes(preview, /Snapshot records\s*1/)).toBe(true);
  expect(textIncludes(preview, /Secure erase\s*No/)).toBe(true);
  expect(textIncludes(preview, /No secure-erasure guarantee/)).toBe(true);

  await user.click(
    within(preview).getByRole("button", { name: "Purge this history…" }),
  );
  const dialog = await screen.findByRole("alertdialog", {
    name: /Purge all history/,
  });
  await waitFor(() =>
    expect(dialog.contains(document.activeElement)).toBe(true),
  );
  await user.tab();
  expect(dialog.contains(document.activeElement)).toBe(true);
  await user.tab({ shift: true });
  expect(dialog.contains(document.activeElement)).toBe(true);
  const confirm = within(dialog).getByRole("button", { name: "Purge history" });
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  await user.type(
    within(dialog).getByLabelText("Type purge to confirm"),
    "purge",
  );
  await waitFor(() =>
    expect((confirm as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(confirm);

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull(), {
    timeout: 5000,
  });
  await waitFor(
    () =>
      expect(textIncludes(panel, /Removed 1 snapshot record\(s\)/)).toBe(true),
    { timeout: 5000 },
  );
  expect(textIncludes(panel, /Secure erase: no/)).toBe(true);
  await waitFor(() => expect(textIncludes(panel, /Snapshots\s*0/)).toBe(true));
});

test("auth loss during the panel closes it and focuses the sign-in field", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);
  const { panel } = await openRecovery(user);
  expect(panel.isConnected).toBe(true);

  expireCookie = true;
  await act(async () => {
    await api.recoveryStatus(WORKSPACE_ID).catch(() => {});
  });

  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Recovery settings" }),
    ).toBeNull(),
  );
  const login = await screen.findByRole("dialog", { name: "Sign in" });
  const password = within(login).getByLabelText("Password");
  await waitFor(() => expect(document.activeElement).toBe(password));
  expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
});

test("closing the panel returns focus to the workspace-menu trigger", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);
  const { panel, trigger } = await openRecovery(user);

  await user.click(within(panel).getByRole("button", { name: "Close" }));
  await waitFor(() =>
    expect(
      screen.queryByRole("region", { name: "Recovery settings" }),
    ).toBeNull(),
  );
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

test("App owns the Recovery utility registration for its whole mount", async () => {
  const app = render(<App />);
  const probe = renderHook(() => useShellUtilities());
  await waitFor(() =>
    expect(probe.result.current.map((utility) => utility.id)).toContain(
      "recovery",
    ),
  );
  const recovery = probe.result.current.find(
    (utility) => utility.id === "recovery",
  );
  expect(recovery?.label).toBe("Recovery");
  expect(recovery?.description).toContain("capture policy");

  app.unmount();
  await waitFor(() =>
    expect(
      probe.result.current.some((utility) => utility.id === "recovery"),
    ).toBe(false),
  );
  probe.unmount();
});

test("renders the unhealthy history store from the health DTO", async () => {
  const status = statusFixture({
    ok: false,
    reviewRequired: false,
    history: {
      ok: false,
      detail: "The history repository could not be opened.",
      version: 1,
      lastScanAt: null,
      lastError: "fatal: not a git repository",
      limitations: [],
    },
  });
  render(<RecoverySettingsPanel client={fakeClient(status)} />);
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(textIncludes(panel, /History store unavailable/i)).toBe(true),
  );
  expect(textIncludes(panel, /fatal: not a git repository/)).toBe(true);
  expect(textIncludes(panel, /Capture and purge are refused/)).toBe(true);
});

test("renders recovery-required and pending changes as a degraded state", async () => {
  const status = statusFixture({
    ok: false,
    recoveryRequired: true,
    pending: 2,
    detail: "A restore journal is incomplete.",
    capture: { state: "ready", detail: "The reviewed policy admits capture." },
  });
  render(<RecoverySettingsPanel client={fakeClient(status)} />);
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(textIncludes(panel, /Recovery required\./)).toBe(true),
  );
  expect(textIncludes(panel, /2 pending change\(s\)/)).toBe(true);
  expect(textIncludes(panel, /Degraded/)).toBe(true);
  expect(textIncludes(panel, /Recovery required\s*Yes/)).toBe(true);
});

test("renders an honest unavailable usage state instead of a fabricated zero", async () => {
  // The status endpoint derives `ok:false` from an unmeasurable usage read, so
  // this DTO is also the real degraded-without-a-review-gate shape.
  const status = statusFixture({
    ok: false,
    detail: "History usage could not be measured.",
    usage: {
      workspaceId: WORKSPACE_ID,
      bytes: null,
      snapshots: null,
      measured: "unavailable",
      detail: "History usage could not be measured.",
    },
  });
  render(<RecoverySettingsPanel client={fakeClient(status)} />);
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(textIncludes(panel, /Usage unavailable/)).toBe(true),
  );
  expect(textIncludes(panel, /No count is shown/)).toBe(true);
  expect(textIncludes(panel, /Recovery degraded\./)).toBe(true);
});

test("renders real reachable-history usage when the measurement succeeded", async () => {
  render(<RecoverySettingsPanel client={fakeClient(statusFixture())} />);
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(textIncludes(panel, /Reachable history bytes\s*2\.0 KB/)).toBe(true),
  );
  expect(textIncludes(panel, /Snapshots\s*3/)).toBe(true);
  expect(textIncludes(panel, /not an off-device backup/)).toBe(true);
  expect(textIncludes(panel, /no automatic\s+pruning/)).toBe(true);
});

test("demo parity: the browser adapter drives the same review and purge states", async () => {
  const map = new Map<string, string>();
  const demo = createDemoApi({
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  });
  const user = userEvent.setup();
  render(<RecoverySettingsPanel client={demo} />);
  const panel = await screen.findByRole("region", {
    name: "Recovery settings",
  });
  await waitFor(() =>
    expect(textIncludes(panel, /Capture blocked: policy review required/)).toBe(
      true,
    ),
  );

  const review = within(panel).getByRole("button", {
    name: "Review and save policy",
  });
  expect((review as HTMLButtonElement).disabled).toBe(true);
  await user.click(
    within(panel).getByRole("checkbox", {
      name: /I reviewed the effective policy above/,
    }),
  );
  await waitFor(() =>
    expect((review as HTMLButtonElement).disabled).toBe(false),
  );
  await user.click(review);
  await waitFor(
    () => expect(textIncludes(panel, /Policy saved and reviewed/)).toBe(true),
    { timeout: 5000 },
  );
  expect(textIncludes(panel, /Admitted by the reviewed policy/)).toBe(true);

  await act(async () => {
    await demo.createSnapshot(WORKSPACE_ID, {
      cause: "manual",
      label: "demo checkpoint",
    });
  });
  await user.click(
    within(panel).getByRole("button", { name: "Preview purge" }),
  );
  const preview = await within(panel).findByRole("region", {
    name: "Purge preview",
  });
  // The demo fixture already seeds sample snapshots, so bind the assertion to
  // the count the adapter actually returned instead of a fixed number.
  const match = /Snapshot records\s*(\d+)/.exec(preview.textContent ?? "");
  expect(match).not.toBeNull();
  const snapshotCount = Number(match?.[1]);
  expect(snapshotCount).toBeGreaterThanOrEqual(1);
  await user.click(
    within(preview).getByRole("button", { name: "Purge this history…" }),
  );
  const dialog = await screen.findByRole("alertdialog", {
    name: /Purge all history/,
  });
  await user.type(
    within(dialog).getByLabelText("Type purge to confirm"),
    "purge",
  );
  await user.click(
    within(dialog).getByRole("button", { name: "Purge history" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull(), {
    timeout: 5000,
  });
  await waitFor(
    () =>
      expect(
        textIncludes(
          panel,
          new RegExp(`Removed ${snapshotCount} snapshot record\\(s\\)`),
        ),
      ).toBe(true),
    { timeout: 5000 },
  );
  expect(textIncludes(panel, /no host filesystem/i)).toBe(true);
});
