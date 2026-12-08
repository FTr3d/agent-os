// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "./policy-fixture";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import App from "../src/App";
import { DraftStore, useDraft } from "../src/drafts";
import {
  normalizeLocation,
  readLocation,
  registerShellUtility,
  resetShellUtilities,
  writeLocation,
  SURFACES,
} from "../src/navigation";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: string, server: Server;
const nativeFetch = globalThis.fetch;
let cookie = "";
let requests: string[] = [];

async function startServer(password?: string) {
  root = await mkdtemp(join(tmpdir(), "agent-os-nav-"));
  seedReviewedPolicySync(root);
  const app = createApp(
    root,
    password
      ? { env: { AGENT_OS_PASSWORD: password } as NodeJS.ProcessEnv }
      : {},
  );
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  // Init (clone registry persist, store init) finishes after listen; awaiting
  // keeps afterEach's rm from racing it into an unhandled ENOENT rejection.
  await (app.locals as { ready: Promise<unknown> }).ready;
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await nativeFetch(base + "/health");
  cookie = "";
  requests = [];
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    requests.push(input);
    const headers = new Headers(init?.headers);
    if (cookie) headers.set("Cookie", cookie);
    const response = await nativeFetch(base + input, { ...init, headers });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) {
      cookie = /max-age=0/i.test(setCookie) ? "" : setCookie.split(";")[0];
    }
    return response;
  });
}

async function apiLogin(password: string) {
  const response = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  expect(response.status).toBe(200);
}

async function apiLogout() {
  await fetch("/api/logout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
}

async function restartWithPassword(password: string) {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
  await startServer(password);
}

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  await startServer();
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  DraftStore.clearAll?.();
  resetShellUtilities();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

function active(surface: string) {
  return screen
    .getByRole("button", { name: surface })
    .getAttribute("aria-current");
}

async function makeDirtyDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(await screen.findByRole("button", { name: "New note" }));
  await user.type(screen.getByLabelText("Note path"), "draft.md");
  await user.click(screen.getByRole("button", { name: "Create note" }));
  const editor = await screen.findByLabelText("Markdown editor");
  await user.type(editor, "unsaved text");
  return editor as HTMLTextAreaElement;
}

describe("workspace location", () => {
  test("rejectsUnknownSurfaceAndUnsafePath", () => {
    expect(
      readLocation(
        new URL("https://example.test/?surface=Notes&path=Notes/brief.md"),
      ),
    ).toEqual({ surface: "Notes", path: "Notes/brief.md" });
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Notes&workspaceId=ws_1&path=Notes/a.md",
        ),
      ),
    ).toEqual({
      surface: "Notes",
      workspaceId: "ws_1",
      path: "Notes/a.md",
    });

    for (const raw of [
      "?surface=Hacker&path=Notes/brief.md",
      "?surface=Notes&path=..%2Fsecret.md",
      "?surface=Notes&path=%2Fetc%2Fpasswd",
      "?surface=Notes&path=C%3A%5Csecret",
      "?surface=Notes&path=Notes%00/x.md",
      "?surface=Notes&workspaceId=..%2F..",
    ]) {
      const location = readLocation(new URL("https://example.test/" + raw));
      expect(location.path).toBeUndefined();
    }
    expect(
      readLocation(new URL("https://example.test/?surface=Hacker")),
    ).toEqual({ surface: "Today" });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Review&path=Notes/a.md"),
      ),
    ).toEqual({ surface: "Review" });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Work&entityId=..%2Fx"),
      ),
    ).toEqual({ surface: "Work" });
  });

  test("writeLocation keeps unrelated query state and never writes unsafe selection", () => {
    window.history.replaceState({}, "", "/start?keep=1");
    writeLocation({ surface: "Projects" });
    expect(window.location.pathname).toBe("/start");
    expect(new URLSearchParams(window.location.search).get("keep")).toBe("1");
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Projects",
    );

    writeLocation({ surface: "Notes", path: "../escape.md" }, true);
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Notes",
    );
    expect(new URLSearchParams(window.location.search).get("path")).toBeNull();
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Notes",
    });
  });

  test("writes a selected Notes workspace and destination path together", () => {
    window.history.replaceState({}, "", "/start");
    writeLocation(
      {
        surface: "Notes",
        workspaceId: "ws-beta",
        path: "repos/clone",
      },
      true,
    );
    const params = new URLSearchParams(window.location.search);
    expect(params.get("workspaceId")).toBe("ws-beta");
    expect(params.get("path")).toBe("repos/clone");
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Notes",
      workspaceId: "ws-beta",
      path: "repos/clone",
    });
  });

  test("round-trips additive Projects and Work context without unrelated keys", () => {
    const params = new URLSearchParams({
      surface: "Work",
      entityId: "task_1",
      origin: "Projects",
      originId: "project_1",
      originFilter: "active",
      originQuery: "origin",
      originArchived: "1",
      keep: "1",
    });
    window.history.replaceState({}, "", "/start?" + params.toString());
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Work",
      entityId: "task_1",
      origin: "Projects",
      originId: "project_1",
      originFilter: "active",
      originQuery: "origin",
      originArchived: true,
    });

    writeLocation({
      surface: "Projects",
      entityId: "project_1",
      filter: "active",
      query: "alpha beta",
      archived: true,
    });
    const written = new URLSearchParams(window.location.search);
    expect(written.get("entityId")).toBe("project_1");
    expect(written.get("filter")).toBe("active");
    expect(written.get("query")).toBe("alpha beta");
    expect(written.get("archived")).toBe("1");
    expect(written.get("keep")).toBe("1");
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Projects",
      entityId: "project_1",
      filter: "active",
      query: "alpha beta",
      archived: true,
    });
  });

  test("round-trips Review selection, status and source filters through the shared contract", () => {
    const params = new URLSearchParams({
      surface: "Review",
      entityId: "proposal_1",
      filter: "conflict",
      source: "codex",
      query: "not-a-review-key",
      path: "Notes/ignored.md",
      archived: "1",
    });
    window.history.replaceState({}, "", "/start?" + params.toString());
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Review",
      entityId: "proposal_1",
      filter: "conflict",
      source: "codex",
    });

    writeLocation({
      surface: "Review",
      entityId: "proposal-2",
      filter: "all",
      source: "hermes-local",
    });
    const written = new URLSearchParams(window.location.search);
    expect(written.get("entityId")).toBe("proposal-2");
    expect(written.get("filter")).toBe("all");
    expect(written.get("source")).toBe("hermes-local");
    expect(written.get("query")).toBeNull();
    expect(written.get("path")).toBeNull();
    expect(written.get("archived")).toBeNull();
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Review",
      entityId: "proposal-2",
      filter: "all",
      source: "hermes-local",
    });

    writeLocation(
      {
        surface: "Review",
        entityId: "../escape",
        filter: "Bad Filter",
        source: "not a source",
      },
      true,
    );
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Review",
    });
  });

  test("rejects unsafe additive context values", () => {
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Projects&entityId=..%2Fx&filter=Bad%20Filter&query=%00&archived=yes",
        ),
      ),
    ).toEqual({ surface: "Projects" });
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Work&origin=Work&originId=..%2Fx&originFilter=Bad&originQuery=%00",
        ),
      ),
    ).toEqual({ surface: "Work" });
  });

  test("round-trips Chat sessionId and Agents agentId through per-surface whitelists", () => {
    expect([...SURFACES]).toEqual([
      "Today",
      "Notes",
      "Review",
      "Projects",
      "Kanban",
      "Work",
      "Chat",
      "Agents",
    ]);

    window.history.replaceState(
      {},
      "",
      "/start?" +
        new URLSearchParams({
          surface: "Chat",
          sessionId: "session-1",
          agentId: "agent-ignored",
          entityId: "task-ignored",
          keep: "1",
        }).toString(),
    );
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Chat",
      sessionId: "session-1",
    });

    writeLocation({ surface: "Chat", sessionId: "session-2" });
    const chatWritten = new URLSearchParams(window.location.search);
    expect(chatWritten.get("sessionId")).toBe("session-2");
    expect(chatWritten.get("agentId")).toBeNull();
    expect(chatWritten.get("entityId")).toBeNull();
    expect(chatWritten.get("keep")).toBe("1");
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Chat",
      sessionId: "session-2",
    });

    window.history.replaceState(
      {},
      "",
      "/start?" +
        new URLSearchParams({
          surface: "Agents",
          agentId: "agent-1",
          sessionId: "session-ignored",
          filter: "active",
        }).toString(),
    );
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Agents",
      agentId: "agent-1",
    });

    writeLocation({ surface: "Agents", agentId: "agent-2" });
    const agentWritten = new URLSearchParams(window.location.search);
    expect(agentWritten.get("agentId")).toBe("agent-2");
    expect(agentWritten.get("sessionId")).toBeNull();
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Agents",
      agentId: "agent-2",
    });

    expect(
      normalizeLocation({
        surface: "Chat",
        sessionId: "session-9",
        agentId: "agent-9",
      }),
    ).toEqual({ surface: "Chat", sessionId: "session-9" });
    expect(
      normalizeLocation({ surface: "Agents", agentId: "agent-9" }),
    ).toEqual({ surface: "Agents", agentId: "agent-9" });

    for (const raw of [
      "?surface=Chat&sessionId=..%2Fx",
      "?surface=Chat&sessionId=%00bad",
      "?surface=Agents&agentId=..%2Fx",
      "?surface=Agents&agentId=Bad%20Id",
    ]) {
      const location = readLocation(new URL("https://example.test/" + raw));
      expect(location.sessionId).toBeUndefined();
      expect(location.agentId).toBeUndefined();
    }

    writeLocation({ surface: "Chat", sessionId: "../escape" }, true);
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Chat",
    });
  });
});

describe("in-session drafts", () => {
  test("stores, notifies and clears without browser storage", () => {
    const seen: Array<string | undefined> = [];
    const unsubscribe = DraftStore.subscribe(() =>
      seen.push(DraftStore.get("note")),
    );
    DraftStore.set("note", "kept in memory");
    expect(DraftStore.get("note")).toBe("kept in memory");
    DraftStore.clear("note");
    expect(DraftStore.get("note")).toBeUndefined();
    unsubscribe();
    DraftStore.set("note", "after unsubscribe");
    expect(seen).toEqual(["kept in memory", undefined]);
    expect(localStorage.getItem("agent-os-drafts")).toBeNull();
  });

  test("the draft hook exposes set and clear for later surface wiring", async () => {
    function Probe() {
      const [value, setValue, clear] = useDraft("probe", "start");
      return (
        <div>
          <output>{value}</output>
          <button onClick={() => setValue("changed")}>change</button>
          <button onClick={clear}>clear</button>
        </div>
      );
    }
    const user = userEvent.setup();
    render(<Probe />);
    await user.click(screen.getByRole("button", { name: "change" }));
    expect(screen.getByRole("status").textContent).toBe("changed");
    expect(DraftStore.get("probe")).toBe("changed");
    await user.click(screen.getByRole("button", { name: "clear" }));
    expect(screen.getByRole("status").textContent).toBe("start");
    expect(DraftStore.get("probe")).toBeUndefined();
  });

  test("global dirty registry compares text with its committed baseline and ignores metadata", () => {
    DraftStore.set("text", "committed", "committed");
    expect(DraftStore.hasUnsaved()).toBe(false);
    DraftStore.set("text", "edited", "committed");
    expect(DraftStore.hasUnsaved()).toBe(true);
    DraftStore.set("text", "committed", "committed");
    expect(DraftStore.hasUnsaved()).toBe(false);
    DraftStore.setMeta("resume:selected", "task_1");
    DraftStore.setMeta("resume:form", "edit");
    expect(DraftStore.hasUnsaved()).toBe(false);
    DraftStore.clearAll();
  });

  test("accept advances a retained draft's baseline to the committed value", () => {
    DraftStore.set("brief", "Committed A", "Committed A");
    const submittedVersion = DraftStore.getVersion("brief");
    DraftStore.set("brief", "Submitted B", "Committed A");
    // Revert to the old committed text before the server answers.
    DraftStore.set("brief", "Committed A", "Committed A");

    expect(
      DraftStore.accept(
        "brief",
        "Submitted B",
        "Submitted B",
        submittedVersion,
      ),
    ).toBe(false);
    expect(DraftStore.get("brief")).toBe("Committed A");
    expect(DraftStore.hasUnsaved()).toBe(true);
    DraftStore.clearAll();
  });

  test("registers typed shell utilities without an App edit", () => {
    const remove = registerShellUtility({
      id: "permissions",
      label: "Permissions",
      description: "Inspect grants",
      status: "planned",
    });
    expect(remove).toBeTypeOf("function");
    remove();
  });
});

describe("shell navigation", () => {
  test("restoresLocationOnBackForward", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Notes" }));
    await waitFor(() => expect(active("Notes")).toBe("page"));
    await user.click(screen.getByRole("button", { name: "Projects" }));
    await waitFor(() => expect(active("Projects")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Projects",
    );

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Notes")).toBe("page"));

    await act(async () => {
      window.history.forward();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Projects")).toBe("page"));
  });

  test("preservesDraftAcrossSurfaces", async () => {
    const user = userEvent.setup();
    render(<App />);
    const editor = await makeDirtyDraft(user);
    await user.click(screen.getByRole("button", { name: "Today" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Leave Notes");
    await user.click(screen.getByRole("button", { name: "Leave Notes" }));
    await waitFor(() => expect(active("Today")).toBe("page"));
    await user.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByLabelText("Markdown editor")).toBe(editor);
    expect(editor.value).toBe("unsaved text");
  });

  test("warnsBeforeDiscardAndReload", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<App />);
    const editor = await makeDirtyDraft(user);

    const beforeUnload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    await user.click(screen.getByRole("button", { name: "Today" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("unsaved");
    await user.click(screen.getByRole("button", { name: "Stay" }));
    await waitFor(() => expect(active("Notes")).toBe("page"));
    expect(editor.value).toBe("unsaved text");
    expect(confirm).not.toHaveBeenCalled();
  });

  test("keyboardFocusReturnsAfterDialog", async () => {
    const user = userEvent.setup();
    render(<App />);
    await makeDirtyDraft(user);
    const today = screen.getByRole("button", { name: "Today" });
    today.focus();
    await user.click(today);
    await screen.findByRole("alertdialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(today));
  });

  test("deep links open the requested note and task, not only a selected nav item", async () => {
    await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "Notes/deep.md",
        content: "from deep link",
      }),
    });
    window.history.replaceState({}, "", "/?surface=Notes&path=Notes%2Fdeep.md");
    const first = render(<App />);
    expect(
      await screen.findByRole("heading", { name: "Notes/deep.md" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toBe("from deep link");
    first.unmount();

    const task = await (
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Deep work", brief: "Open me" }),
      })
    ).json();
    await fetch("/api/tasks/" + task.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: task.revision, status: "ready" }),
    });
    window.history.replaceState(
      {},
      "",
      "/?surface=Work&entityId=" + encodeURIComponent(task.id),
    );
    render(<App />);
    expect(
      await screen.findByRole("heading", { name: "Deep work" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("combobox", { name: "Prepared task" }).textContent,
    ).toContain("Deep work");
  });

  test("Chat and Agents are enabled sidebar surfaces wired to the shell", async () => {
    const user = userEvent.setup();
    render(<App />);
    const chat = await screen.findByRole("button", { name: "Chat" });
    expect(chat.getAttribute("disabled")).toBeNull();
    const agents = screen.getByRole("button", { name: "Agents" });
    expect(agents.getAttribute("disabled")).toBeNull();

    await user.click(chat);
    await waitFor(() => expect(active("Chat")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Chat",
    );
    expect(
      await screen.findByRole("region", { name: "Chat workspace" }),
    ).toBeTruthy();

    await user.click(agents);
    await waitFor(() => expect(active("Agents")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Agents",
    );
    expect(
      await screen.findByRole("region", { name: "Agents workspace" }),
    ).toBeTruthy();

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Chat")).toBe("page"));
    await act(async () => {
      window.history.forward();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Agents")).toBe("page"));
  });

  test("deep links open Chat with a session and Agents with an agent id", async () => {
    window.history.replaceState({}, "", "/?surface=Chat&sessionId=session-1");
    const chatView = render(<App />);
    await screen.findByRole("button", { name: "Chat" });
    await waitFor(() => expect(active("Chat")).toBe("page"));
    expect(
      await screen.findByRole("region", { name: "Chat workspace" }),
    ).toBeTruthy();
    chatView.unmount();

    window.history.replaceState({}, "", "/?surface=Agents&agentId=agent-1");
    render(<App />);
    await screen.findByRole("button", { name: "Agents" });
    await waitFor(() => expect(active("Agents")).toBe("page"));
    expect(
      await screen.findByRole("region", { name: "Agents workspace" }),
    ).toBeTruthy();
  });
});

describe("session", () => {
  test("showsSignOutAndAuthExpiryWithoutLosingDraft", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
    await startServer("hunter2");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Agent OS" });
    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const editor = await makeDirtyDraft(user);

    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).toContain("Sign out");
    await user.click(screen.getByRole("button", { name: "Sign out anyway" }));
    await screen.findByRole("heading", { name: "Agent OS" });
    expect(screen.getByLabelText("Markdown editor")).toBe(editor);
    expect(editor.value).toBe("unsaved text");

    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(active("Notes")).toBe("page"));
    expect(editor.value).toBe("unsaved text");

    act(() => {
      window.dispatchEvent(new Event("agent-os-auth-required"));
    });
    await screen.findByRole("heading", { name: "Agent OS" });
    expect(screen.getByLabelText("Markdown editor")).toBe(editor);
    expect(editor.value).toBe("unsaved text");
  });

  test("cold protected login mounts Today only after auth with fresh data", async () => {
    await restartWithPassword("hunter2");
    await apiLogin("hunter2");
    const task = await (
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Cold login task", brief: "After auth" }),
      })
    ).json();
    await fetch("/api/tasks/" + task.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: task.revision, status: "ready" }),
    });
    await apiLogout();
    requests = [];
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Agent OS" });
    expect(screen.queryByText("Ready for your attention")).toBeNull();
    expect(
      requests.filter(
        (request) =>
          request.includes("/api/tasks") || request.includes("/api/files"),
      ),
    ).toEqual([]);

    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Cold login task")).toBeTruthy();
    expect(screen.queryByText("Authentication required")).toBeNull();
  });

  test("cold protected Notes deep link opens only after auth and keeps its path", async () => {
    await restartWithPassword("hunter2");
    await apiLogin("hunter2");
    await fetch("/api/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "Notes/deep-link.md",
        content: "opened after login",
      }),
    });
    await apiLogout();
    requests = [];
    window.history.replaceState(
      {},
      "",
      "/?surface=Notes&path=Notes%2Fdeep-link.md",
    );
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Agent OS" });
    expect(screen.queryByLabelText("Markdown editor")).toBeNull();
    expect(
      requests.some((request) => request.includes("/api/file?path=")),
    ).toBe(false);

    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: "Notes/deep-link.md" }),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText("Markdown editor") as HTMLTextAreaElement).value,
    ).toBe("opened after login");
  });

  test("auth expiry preserves a dirty Notes draft and refreshes the active view after login", async () => {
    await restartWithPassword("hunter2");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "Agent OS" });
    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const editor = await makeDirtyDraft(user);

    const task = await (
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Post-expiry task", brief: "Fresh" }),
      })
    ).json();
    await fetch("/api/tasks/" + task.id, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: task.revision, status: "ready" }),
    });

    await user.click(screen.getByRole("button", { name: "Today" }));
    const leave = await screen.findByRole("alertdialog");
    expect(leave.textContent).toContain("Leave Notes");
    await user.click(screen.getByRole("button", { name: "Leave Notes" }));
    await waitFor(() => expect(active("Today")).toBe("page"));

    act(() => {
      window.dispatchEvent(new Event("agent-os-auth-required"));
    });
    await screen.findByRole("heading", { name: "Agent OS" });
    expect(editor.value).toBe("unsaved text");

    await user.type(screen.getByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Post-expiry task")).toBeTruthy();
    expect(screen.queryByText("Authentication required")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByLabelText("Markdown editor")).toBe(editor);
    expect(editor.value).toBe("unsaved text");
  });
});

test("registered utility opens a real panel from sidebar and mobile menu with focus restore", async () => {
  const user = userEvent.setup();
  let unregister: (() => void) | undefined;
  function RegisterUtility() {
    React.useEffect(() => {
      unregister = registerShellUtility({
        id: "permissions-test",
        label: "Test grants",
        description: "Inspect grants",
        render: (close) => (
          <div>
            <p>Grants panel content</p>
            <button onClick={close}>Done</button>
          </div>
        ),
      });
      return () => unregister?.();
    }, []);
    return null;
  }

  render(
    <>
      <RegisterUtility />
      <App />
    </>,
  );
  const sidebarUtility = await screen.findByRole("button", {
    name: "Test grants",
  });

  await user.click(screen.getByRole("button", { name: "Workspace menu" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Test grants" }));
  const panel = await screen.findByRole("dialog", { name: "Test grants" });
  expect(within(panel).getByText("Grants panel content")).toBeTruthy();
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Test grants" })).toBeNull(),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Workspace menu" }),
    ),
  );

  await user.click(sidebarUtility);
  const sidebarPanel = await screen.findByRole("dialog", {
    name: "Test grants",
  });
  await user.click(within(sidebarPanel).getByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Test grants" })).toBeNull(),
  );
  await waitFor(() => expect(document.activeElement).toBe(sidebarUtility));

  act(() => unregister?.());
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Test grants" })).toBeNull(),
  );
});

test("auth expiry closes an open utility and leaves login focus reachable without losing a draft", async () => {
  await restartWithPassword("hunter2");
  let unregister: (() => void) | undefined;
  function RegisterUtility() {
    React.useEffect(() => {
      unregister = registerShellUtility({
        id: "permissions-expiry",
        label: "Test grants",
        description: "Inspect grants",
        render: () => <p>Expiry panel</p>,
      });
      return () => unregister?.();
    }, []);
    return null;
  }

  const user = userEvent.setup();
  render(
    <>
      <RegisterUtility />
      <App />
    </>,
  );
  await screen.findByRole("heading", { name: "Agent OS" });
  await user.type(screen.getByLabelText("Password"), "hunter2");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  const editor = await makeDirtyDraft(user);

  await user.click(screen.getByRole("button", { name: "Workspace menu" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Test grants" }));
  const panel = await screen.findByRole("dialog", { name: "Test grants" });
  expect(within(panel).getByText("Expiry panel")).toBeTruthy();

  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  await screen.findByRole("heading", { name: "Agent OS" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Test grants" })).toBeNull(),
  );
  expect(screen.queryByRole("dialog", { name: "Workspace menu" })).toBeNull();
  const password = screen.getByLabelText("Password");
  await waitFor(() => expect(document.activeElement).toBe(password));
  expect(editor.value).toBe("unsaved text");

  await user.type(password, "hunter2");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Sign in" })).toBeNull(),
  );
  await waitFor(() => expect(active("Notes")).toBe("page"));
  await user.click(screen.getByRole("button", { name: "Workspace menu" }));
  const reopenedMenu = await screen.findByRole("dialog", {
    name: "Workspace menu",
  });
  await user.click(
    within(reopenedMenu).getByRole("button", { name: "Test grants" }),
  );
  const reopenedPanel = await screen.findByRole("dialog", {
    name: "Test grants",
  });
  expect(within(reopenedPanel).getByText("Expiry panel")).toBeTruthy();
});

test("auth expiry closes an open workspace menu without moving focus behind login", async () => {
  await restartWithPassword("hunter2");
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("heading", { name: "Agent OS" });
  await user.type(screen.getByLabelText("Password"), "hunter2");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("button", { name: "Workspace menu" });
  await user.click(screen.getByRole("button", { name: "Workspace menu" }));
  await screen.findByRole("dialog", { name: "Workspace menu" });

  act(() => {
    window.dispatchEvent(new Event("agent-os-auth-required"));
  });
  await screen.findByRole("heading", { name: "Agent OS" });
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Workspace menu" })).toBeNull(),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText("Password")),
  );
});
