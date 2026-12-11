// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import { api, type GrantInput } from "../src/api";
import { PermissionsPanel } from "../src/components/Permissions";

let root: string;
let baseUrl = "";
let server: Server;
const nativeFetch = globalThis.fetch;

// Animate UI's SelectValue crossfades with the Web Animations API; jsdom has
// no Element.animate. Keep the shim local to this suite.
beforeAll(() => {
  if (!Element.prototype.animate)
    Object.defineProperty(Element.prototype, "animate", {
      configurable: true,
      value: () => ({
        cancel() {},
        finished: Promise.resolve(),
        play() {},
        pause() {},
        reverse() {},
      }),
    });
});

const DEFAULT_SCOPE: GrantInput["scope"] = {
  workspaceId: "x-canonical",
  globs: [],
  notePaths: [],
  sessionId: null,
  taskId: null,
};

const NOTE_PATH = "Daily/2026-12-07.md";

function inspectForm() {
  return within(
    screen.getByRole("form", { name: "Check effective permission" }),
  );
}

async function waitForLoaded() {
  await waitFor(() =>
    expect(screen.queryByText(/Loading grants and audit/)).toBeNull(),
  );
}

async function fillBinding(
  user: ReturnType<typeof userEvent.setup>,
  fields: { session?: string; task?: string },
) {
  const form = inspectForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Exact note path"), NOTE_PATH);
  if (fields.session !== undefined)
    await user.type(
      form.getByLabelText("Session binding (optional)"),
      fields.session,
    );
  if (fields.task !== undefined)
    await user.type(
      form.getByLabelText("Task binding (optional)"),
      fields.task,
    );
  return form;
}

async function check(
  user: ReturnType<typeof userEvent.setup>,
  form: ReturnType<typeof inspectForm>,
) {
  await user.click(
    form.getByRole("button", { name: "Check effective permission" }),
  );
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-taskbinding-ui-"));
  const vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  seedReviewedPolicySync(join(root, "data"));
  const app = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: {},
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  // createApp finishes stores and clone-registry persistence after the socket
  // opens; settle it before a test can tear the data root down underneath.
  await app.locals.ready;
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(baseUrl + input, init),
  );
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

test("inspects a task-bound grant only with the matching task binding", async () => {
  await api.createGrant({
    principal: "agent:codex:default",
    scope: { ...DEFAULT_SCOPE, notePaths: [NOTE_PATH], taskId: "task-1" },
    verbs: ["read"],
    note: "Task-scoped fixture grant",
  });
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  // A session value that happens to equal the task id never authorizes a
  // task-bound grant: only the inspected task binding does.
  let form = await fillBinding(user, { session: "task-1" });
  await check(user, form);
  expect(await screen.findByText("Denied")).toBeTruthy();
  expect(screen.getByText("Session task-1 · task none")).toBeTruthy();
  expect(screen.getByText("Inspected workspace x-canonical")).toBeTruthy();

  await user.clear(form.getByLabelText("Session binding (optional)"));
  await user.type(form.getByLabelText("Task binding (optional)"), "task-1");
  await check(user, form);
  expect(await screen.findByText("Allowed")).toBeTruthy();
  expect(screen.getByText(/Allowed by grant/)).toBeTruthy();
  expect(screen.getByText("Session none · task task-1")).toBeTruthy();

  await user.clear(form.getByLabelText("Task binding (optional)"));
  await user.type(form.getByLabelText("Task binding (optional)"), "task-2");
  await check(user, form);
  expect(await screen.findByText("Denied")).toBeTruthy();
  expect(screen.getByText("Session none · task task-2")).toBeTruthy();
});

test("rejects an unsafe task binding before issuing any request", async () => {
  const user = userEvent.setup();
  let permissionCalls = 0;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (String(input).startsWith("/api/permissions?")) permissionCalls += 1;
    return nativeFetch(baseUrl + input, init);
  });

  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = await fillBinding(user, { task: "task 1" });
  await check(user, form);

  expect(
    await screen.findByText(/Task binding cannot contain spaces/),
  ).toBeTruthy();
  expect(permissionCalls).toBe(0);
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.queryByText("Denied")).toBeNull();
});

test("ignores a late task-bound result after the inspected task changes", async () => {
  await api.createGrant({
    principal: "agent:codex:default",
    scope: { ...DEFAULT_SCOPE, notePaths: [NOTE_PATH], taskId: "task-1" },
    verbs: ["read"],
    note: "Task-scoped fixture grant",
  });
  const user = userEvent.setup();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let permissionCalls = 0;
  // Hold the first check open so it can resolve after the task binding moves.
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (
      String(input).startsWith("/api/permissions?") &&
      permissionCalls++ === 0
    ) {
      await gate;
    }
    return nativeFetch(baseUrl + input, init);
  });

  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = await fillBinding(user, { task: "task-1" });
  await check(user, form);
  await waitFor(() => expect(permissionCalls).toBe(1));

  await user.clear(form.getByLabelText("Task binding (optional)"));
  await user.type(form.getByLabelText("Task binding (optional)"), "task-2");
  await check(user, form);

  expect(await screen.findByText("Denied")).toBeTruthy();
  await waitFor(() => expect(permissionCalls).toBe(2));

  release();
  await new Promise((resolve) => window.setTimeout(resolve, 50));
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.getByText("Denied")).toBeTruthy();
  expect(screen.getByText("Session none · task task-2")).toBeTruthy();
});

test("fails closed when the server echoes a different workspace or binding", async () => {
  const user = userEvent.setup();
  let calls = 0;
  const echo = (overrides: Record<string, unknown>) =>
    new Response(
      JSON.stringify({
        workspaceId: "x-canonical",
        principal: "agent:codex:default",
        path: NOTE_PATH,
        verb: "read",
        sessionId: null,
        taskId: "task-1",
        allowed: true,
        reason: "Synthesized allow",
        grantId: null,
        ...overrides,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (String(input).startsWith("/api/permissions?")) {
      calls += 1;
      if (calls === 1) return echo({ workspaceId: "other-workspace" });
      if (calls === 2) return echo({ taskId: null });
    }
    return nativeFetch(baseUrl + input, init);
  });

  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = await fillBinding(user, { task: "task-1" });
  await check(user, form);

  expect(
    await screen.findByText(/a different workspace than requested/),
  ).toBeTruthy();
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.queryByText("Denied")).toBeNull();

  await check(user, form);
  expect(
    await screen.findByText(/different session or task binding/),
  ).toBeTruthy();
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.queryByText("Denied")).toBeNull();
});
