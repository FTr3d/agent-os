// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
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
import { createApp } from "../server/app.js";
import { api, type GrantInput } from "../src/api";
import {
  PermissionsPanel,
  registerPermissionsUtility,
} from "../src/components/Permissions";
import { resetShellUtilities, useShellUtilities } from "../src/navigation";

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

async function seedGrant(overrides: Partial<GrantInput> = {}) {
  return api.createGrant({
    principal: "agent:codex:default",
    scope: { ...DEFAULT_SCOPE, notePaths: ["Daily/2026-12-07.md"] },
    verbs: ["read", "append"],
    note: "Fixture grant",
    ...overrides,
  });
}

function createForm() {
  return within(
    screen.getByRole("form", { name: "Create persistent grant" }),
  );
}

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

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-permissions-ui-"));
  const vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  server = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: {},
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(baseUrl + input, init),
  );
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetShellUtilities();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await rm(root, { recursive: true, force: true });
});

test("lists persistent grants with exact scope, workspace identity and audit", async () => {
  await seedGrant({
    scope: {
      ...DEFAULT_SCOPE,
      notePaths: ["Daily/2026-12-07.md"],
      taskId: "task-42",
    },
  });
  render(<PermissionsPanel />);

  expect(
    await screen.findByRole("heading", { name: "Persistent grants" }),
  ).toBeTruthy();
  await waitForLoaded();
  expect(screen.getByText("X (x-canonical)")).toBeTruthy();
  expect(await screen.findAllByText("agent:codex:default")).not.toHaveLength(0);
  expect(screen.getAllByText(/Daily\/2026-12-07\.md/).length).toBeGreaterThan(
    0,
  );
  expect(screen.getAllByText(/task-42/).length).toBeGreaterThan(0);
  expect(screen.getAllByText("x-canonical").length).toBeGreaterThan(0);
  expect(screen.getByText("Read, Append")).toBeTruthy();
  expect(await screen.findByText("grant.create")).toBeTruthy();
  expect(screen.getByText(/Approving a proposal is separate/)).toBeTruthy();
  expect(screen.queryByLabelText(/password|secret|token/i)).toBeNull();
});

test("creates a scoped grant only after an explicit confirmation", async () => {
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = createForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Path patterns"), "Daily/**");
  await user.click(form.getByRole("checkbox", { name: "Read" }));
  await user.click(form.getByRole("checkbox", { name: "Append" }));

  expect(await api.grants()).toHaveLength(0);
  await user.click(form.getByRole("button", { name: "Review grant" }));

  expect(await api.grants()).toHaveLength(0);
  const dialog = await screen.findByRole("alertdialog", {
    name: "Create this persistent grant?",
  });
  expect(dialog.textContent).toContain("agent:codex:default");
  expect(dialog.textContent).toContain("Daily/**");
  expect(dialog.textContent).toContain("Read");
  expect(dialog.textContent).toContain("Append");
  expect(dialog.textContent).toContain("X (x-canonical)");
  expect(dialog.textContent).toContain("session: any");
  expect(dialog.textContent).toContain("task: any");

  await user.click(within(dialog).getByRole("button", { name: "Create grant" }));
  expect(await screen.findByText(/Granted/)).toBeTruthy();

  const grants = await api.grants();
  expect(grants).toHaveLength(1);
  expect(grants[0]).toMatchObject({
    principal: "agent:codex:default",
    verbs: ["read", "append"],
    scope: {
      workspaceId: "x-canonical",
      globs: ["Daily/**"],
      notePaths: [],
      sessionId: null,
      taskId: null,
    },
  });
  expect(await screen.findByText("grant.create")).toBeTruthy();
});

test("empty scope never becomes a whole-workspace grant without acknowledgement", async () => {
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = createForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.click(form.getByRole("checkbox", { name: "Read" }));
  await user.click(form.getByRole("button", { name: "Review grant" }));

  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(
    await screen.findByText(/Enter at least one path pattern/),
  ).toBeTruthy();
  expect(await api.grants()).toHaveLength(0);

  await user.click(form.getByRole("radio", { name: /Whole workspace/ }));
  const review = form.getByRole("button", { name: "Review grant" });
  expect((review as HTMLButtonElement).disabled).toBe(true);
  expect(
    screen.getByText(/never granted by leaving fields empty/),
  ).toBeTruthy();

  await user.click(
    form.getByRole("checkbox", {
      name: /I understand this grant covers every note/,
    }),
  );
  expect((review as HTMLButtonElement).disabled).toBe(false);
  await user.click(review);

  const dialog = await screen.findByRole("alertdialog", {
    name: "Create a whole-workspace grant?",
  });
  expect(dialog.textContent).toContain("every note");
  await user.click(within(dialog).getByRole("button", { name: "Create grant" }));

  await waitFor(async () => expect(await api.grants()).toHaveLength(1));
  const [grant] = await api.grants();
  expect(grant.scope.globs).toEqual(["**"]);
  expect(grant.scope.notePaths).toEqual([]);
});

test("rejects path traversal with a visible error and no request mutation", async () => {
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = createForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Path patterns"), "../secrets/**");
  await user.click(form.getByRole("checkbox", { name: "Read" }));
  await user.click(form.getByRole("button", { name: "Review grant" }));

  expect(
    await screen.findByText(/must stay inside the workspace/),
  ).toBeTruthy();
  expect(await api.grants()).toHaveLength(0);
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

test("checks effective permission for an exact path and shows a denial", async () => {
  await seedGrant();
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = inspectForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Exact note path"), "Daily/2026-12-07.md");
  await user.click(
    form.getByRole("button", { name: "Check effective permission" }),
  );

  expect(await screen.findByText("Allowed")).toBeTruthy();
  expect(screen.getByText(/Allowed by grant/)).toBeTruthy();
  expect(screen.getByText("Workspace X (x-canonical)")).toBeTruthy();

  await user.clear(form.getByLabelText("Exact note path"));
  await user.type(form.getByLabelText("Exact note path"), "Daily/other.md");
  await user.click(
    form.getByRole("button", { name: "Check effective permission" }),
  );

  expect(await screen.findByText("Denied")).toBeTruthy();
  expect(screen.getByText(/No grant covers Daily\/other\.md/)).toBeTruthy();
});

test("ignores a late permission result after the inspected fields change", async () => {
  await seedGrant();
  const user = userEvent.setup();
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let permissionCalls = 0;
  // Hold the first check open so it can resolve after the form moves on.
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

  const form = inspectForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Exact note path"), "Daily/2026-12-07.md");
  const check = form.getByRole("button", {
    name: "Check effective permission",
  });
  await user.click(check);
  await waitFor(() => expect(permissionCalls).toBe(1));

  await user.clear(form.getByLabelText("Exact note path"));
  await user.type(form.getByLabelText("Exact note path"), "Daily/other.md");
  await user.click(check);

  expect(await screen.findByText("Denied")).toBeTruthy();
  await waitFor(() => expect(permissionCalls).toBe(2));

  release();
  await new Promise((resolve) => window.setTimeout(resolve, 50));
  expect(screen.getByText("Denied")).toBeTruthy();
  expect(screen.queryByText("Allowed")).toBeNull();
  expect(screen.getByText(/No grant covers Daily\/other\.md/)).toBeTruthy();
});

test("shows a load failure, then retries the same workspace", async () => {
  const user = userEvent.setup();
  let failGrants = true;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (String(input) === "/api/grants" && failGrants) {
      failGrants = false;
      return new Response(JSON.stringify({ error: "Temporary failure" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    return nativeFetch(baseUrl + input, init);
  });

  render(<PermissionsPanel />);
  expect(
    await screen.findByText(/Could not load permissions/),
  ).toBeTruthy();
  expect(screen.getByText(/Temporary failure/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Retry" }));
  await waitForLoaded();
  expect(screen.getByText(/No persistent grants yet/)).toBeTruthy();
  expect(screen.queryByText(/Could not load permissions/)).toBeNull();
});

test("keeps a failed create inside the confirmation with no grant written", async () => {
  const user = userEvent.setup();
  let failCreate = true;
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    if (
      String(input) === "/api/grants" &&
      init?.method === "POST" &&
      failCreate
    ) {
      failCreate = false;
      return new Response(JSON.stringify({ error: "Grant rejected by policy" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    return nativeFetch(baseUrl + input, init);
  });

  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = createForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Path patterns"), "Daily/**");
  await user.click(form.getByRole("checkbox", { name: "Read" }));
  await user.click(form.getByRole("button", { name: "Review grant" }));

  const dialog = await screen.findByRole("alertdialog", {
    name: "Create this persistent grant?",
  });
  await user.click(within(dialog).getByRole("button", { name: "Create grant" }));

  await waitFor(() =>
    expect(dialog.textContent).toContain("Could not create the grant"),
  );
  expect(dialog.textContent).toContain("Grant rejected by policy");
  expect(await api.grants()).toHaveLength(0);

  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.queryByText(/Could not create the grant/)).toBeNull();
});

test("revokes a grant only after confirmation and keeps the audit record", async () => {
  await seedGrant();
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const article = await screen.findByRole("article", {
    name: /agent:codex:default/,
  });
  await user.click(within(article).getByRole("button", { name: "Revoke" }));

  let dialog = await screen.findByRole("alertdialog", {
    name: "Revoke this grant?",
  });
  expect(dialog.textContent).toContain("Daily/2026-12-07.md");
  expect(dialog.textContent).toContain("X (x-canonical)");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect((await api.grants())[0].revokedAt).toBeNull();

  await user.click(within(article).getByRole("button", { name: "Revoke" }));
  dialog = await screen.findByRole("alertdialog", {
    name: "Revoke this grant?",
  });
  await user.click(within(dialog).getByRole("button", { name: "Revoke grant" }));

  expect(await screen.findAllByText("Revoked")).not.toHaveLength(0);
  await waitFor(async () => expect((await api.grants())[0].revokedAt).toBeTruthy());
  expect(await screen.findByText("grant.revoke")).toBeTruthy();
});

test("keyboard focus stays in the confirmation and returns to the opener", async () => {
  const user = userEvent.setup();
  render(<PermissionsPanel />);
  await waitForLoaded();

  const form = createForm();
  await user.type(form.getByLabelText("Principal"), "agent:codex:default");
  await user.type(form.getByLabelText("Path patterns"), "Daily/**");
  await user.click(form.getByRole("checkbox", { name: "Read" }));
  const review = form.getByRole("button", { name: "Review grant" });
  review.focus();
  await user.click(review);

  const dialog = await screen.findByRole("alertdialog", {
    name: "Create this persistent grant?",
  });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(review));
  expect(await api.grants()).toHaveLength(0);
});

test("registration helper is explicit, idempotent by id and removable", () => {
  resetShellUtilities();
  const { result } = renderHook(() => useShellUtilities());
  expect(result.current).toHaveLength(0);

  let unregister = () => {};
  act(() => {
    unregister = registerPermissionsUtility();
  });
  expect(result.current.map((utility) => utility.id)).toEqual(["permissions"]);
  expect(result.current[0].label).toBe("Permissions");
  expect(result.current[0].status).toBe("available");
  expect(typeof result.current[0].render).toBe("function");

  act(() => unregister());
  expect(result.current).toHaveLength(0);
});
