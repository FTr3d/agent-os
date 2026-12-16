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
import { createApp } from "../../domain/app.js";
import { api } from "../../src/client/api";
import App from "../../src/App";
import {
  resetShellUtilities,
  useShellUtilities,
} from "../../src/app/navigation";

const PASSWORD = "permissions wiring password";
let root: string;
let vault: string;
let baseUrl: string;
let server: Server;
let app: ReturnType<typeof createApp>;
let cookie = "";
let expireCookie = false;
let requestPaths: string[] = [];
const nativeFetch = globalThis.fetch;

/** Remove the fixture root with retries: teardown can race in-flight IO. */
async function rmRetry(path: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(path, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      });
      return;
    } catch (error) {
      if (attempt >= 4) throw error;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

beforeEach(async () => {
  resetShellUtilities();
  window.history.replaceState({}, "", "/");
  cookie = "";
  expireCookie = false;
  requestPaths = [];
  // The tab set persists across boots now; each test boots from a clean store.
  localStorage.clear();
  root = await mkdtemp(join(tmpdir(), "agent-os-permissions-wiring-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Daily"), { recursive: true });
  await writeFile(join(vault, "Daily", "2026-12-07.md"), "# Today\n");
  app = createApp(join(root, "data"), {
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
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetShellUtilities();
  // The app's initialization must settle before teardown: an app still
  // booting races the fixture directory removal (ENOTEMPTY).
  await app.locals.ready.catch(() => {});
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await rmRetry(root);
});

async function signIn(user: ReturnType<typeof userEvent.setup>) {
  const dialog = await screen.findByRole("dialog", { name: "Sign in" });
  await user.type(within(dialog).getByLabelText("Password"), PASSWORD);
  await user.click(within(dialog).getByRole("button", { name: "Sign in" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Sign in" })).toBeNull(),
  );
}

async function openPermissions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Utilities" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Permissions" }));
  const panel = await screen.findByRole("region", { name: "Permissions" });
  await waitFor(() =>
    expect(within(panel).queryByText(/Loading grants and audit/)).toBeNull(),
  );
  return panel;
}

async function openCreateConfirmation(
  user: ReturnType<typeof userEvent.setup>,
  panel: HTMLElement,
) {
  const form = within(panel).getByRole("form", {
    name: "Create persistent grant",
  });
  await user.click(within(form).getByRole("button", { name: "Clear" }));
  await user.type(
    within(form).getByLabelText("Principal"),
    "agent:codex:default",
  );
  await user.type(within(form).getByLabelText("Path patterns"), "Daily/**");
  await user.click(within(form).getByRole("checkbox", { name: "Read" }));
  const review = within(form).getByRole("button", { name: "Review grant" });
  review.focus();
  await user.click(review);
  const dialog = await screen.findByRole("alertdialog", {
    name: "Create this persistent grant?",
  });
  await waitFor(() =>
    expect(dialog.contains(document.activeElement)).toBe(true),
  );
  return { dialog, form, review };
}

test("real App opens Permissions only through the workspace menu and keeps nested confirmations keyboard-contained", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);

  const nav = screen.getByRole("navigation", { name: "Main navigation" });
  expect(within(nav).queryByRole("button", { name: "Permissions" })).toBeNull();

  const panel = await openPermissions(user);
  expect(panel).toBeTruthy();
  expect(
    within(panel).getByRole("heading", { name: "Persistent grants" }),
  ).toBeTruthy();

  const { dialog, review } = await openCreateConfirmation(user, panel);

  await user.tab();
  expect(dialog.contains(document.activeElement)).toBe(true);
  await user.tab({ shift: true });
  expect(dialog.contains(document.activeElement)).toBe(true);

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(review));
  expect(screen.getByRole("region", { name: "Permissions" })).toBeTruthy();

  const reopened = await openCreateConfirmation(user, panel);
  expect(reopened.dialog.textContent).toContain(
    "Create this persistent grant?",
  );
  expect(reopened.dialog.contains(document.activeElement)).toBe(true);

  await user.click(
    within(reopened.dialog).getByRole("button", { name: "Cancel" }),
  );
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("auth loss during a nested confirmation closes every dialog, leaves no focus trap or further requests, and the panel reopens after sign-in", async () => {
  const user = userEvent.setup();
  render(<App />);
  await signIn(user);

  const panel = await openPermissions(user);
  const { dialog } = await openCreateConfirmation(user, panel);

  expireCookie = true;
  requestPaths = [];
  await act(async () => {
    await api.audit(50).catch(() => {});
  });

  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Permissions" })).toBeNull(),
  );
  expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
  expect(dialog.isConnected).toBe(false);
  const login = await screen.findByRole("dialog", { name: "Sign in" });
  const password = within(login).getByLabelText("Password");
  await waitFor(() => expect(document.activeElement).toBe(password));
  expect(document.querySelector(".app-shell")?.hasAttribute("inert")).toBe(
    true,
  );

  const requestsAfterLoss = requestPaths.length;
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
  });
  expect(requestPaths).toHaveLength(requestsAfterLoss);

  expireCookie = false;
  await signIn(user);
  const reopened = await openPermissions(user);
  expect(
    within(reopened).getByRole("heading", { name: "Persistent grants" }),
  ).toBeTruthy();
  await openCreateConfirmation(user, reopened);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

test("App owns the Permissions utility registration for its whole mount and removes it on unmount", async () => {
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
  expect(probe.result.current[0].label).toBe("Permissions");

  app.unmount();
  await waitFor(() => expect(probe.result.current).toHaveLength(0));
  probe.unmount();
});
