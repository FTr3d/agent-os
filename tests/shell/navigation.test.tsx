// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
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
import { createApp } from "../../domain/app.js";
import App from "../../src/App";
import { DraftStore, useDraft } from "../../src/app/drafts";
import {
  readLocation,
  registerShellUtility,
  resetShellUtilities,
  writeLocation,
  type WorkspaceLocation,
} from "../../src/app/navigation";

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
  // The tab set now persists across boots; each boot starts from a clean
  // store so no test inherits another test's open tabs (the suite boots the
  // app itself, the same way panel-state clears its panel keys).
  localStorage.clear();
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
  // Strip navigation only: since the Notes tabs moved into the panel header,
  // a plain "Notes" name matches both the strip destination and the tab.
  const strip = document.querySelector(".shell-strip") as HTMLElement;
  return within(strip)
    .getByRole("button", { name: surface })
    .getAttribute("aria-current");
}

async function findStripButton(name: string) {
  // The strip mounts only after auth resolves; wait for it.
  return waitFor(() => {
    const strip = document.querySelector(".shell-strip");
    if (!strip) throw new Error("shell strip not mounted yet");
    return within(strip as HTMLElement).getByRole("button", { name });
  });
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
    ).toEqual({ surface: "Notes" });
    // Review, Work and Agents no longer exist: an unknown ?surface= falls
    // back to Notes and keeps no payload the user never addressed.
    expect(
      readLocation(
        new URL("https://example.test/?surface=Review&path=Notes/a.md"),
      ),
    ).toEqual({ surface: "Notes" });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Work&entityId=..%2Fx"),
      ),
    ).toEqual({ surface: "Notes" });
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Agents&agentId=a1&path=Notes/a.md",
        ),
      ),
    ).toEqual({ surface: "Notes" });
  });

  test("writeLocation keeps unrelated query state and never writes unsafe selection", () => {
    window.history.replaceState({}, "", "/start?keep=1");
    writeLocation({ surface: "Kanban" });
    expect(window.location.pathname).toBe("/start");
    expect(new URLSearchParams(window.location.search).get("keep")).toBe("1");
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Kanban",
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

  test("round-trips the Kanban entity selection without unrelated keys", () => {
    window.history.replaceState({}, "", "/start?keep=1");
    writeLocation({
      surface: "Kanban",
      entityId: "task_1",
    });
    const written = new URLSearchParams(window.location.search);
    expect(written.get("entityId")).toBe("task_1");
    expect(written.get("keep")).toBe("1");
    // The deleted Projects payload keys never reach the URL again.
    expect(written.get("filter")).toBeNull();
    expect(written.get("query")).toBeNull();
    expect(written.get("archived")).toBeNull();
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Kanban",
      entityId: "task_1",
    });
  });

  test("rejects unsafe additive context values and falls back from a deleted surface", () => {
    expect(
      readLocation(
        new URL("https://example.test/?surface=Kanban&entityId=..%2Fx"),
      ),
    ).toEqual({ surface: "Kanban" });
    // `?surface=Projects` is a dead deep link: it lands on Notes and keeps
    // none of the payload the deleted surface used to own.
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Projects&entityId=project_1&filter=active&query=alpha&archived=1",
        ),
      ),
    ).toEqual({ surface: "Notes" });
  });

  test("reads the Kanban view token and strips it everywhere else", () => {
    expect(
      readLocation(new URL("https://example.test/?surface=Kanban&view=list")),
    ).toEqual({ surface: "Kanban", view: "list" });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Kanban&view=calendar"),
      ),
    ).toEqual({ surface: "Kanban", view: "calendar" });
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Kanban&view=board&entityId=task_1",
        ),
      ),
    ).toEqual({ surface: "Kanban", view: "board", entityId: "task_1" });
    // Absent or unknown: no view key survives — the surface renders board.
    expect(
      readLocation(new URL("https://example.test/?surface=Kanban")),
    ).toEqual({
      surface: "Kanban",
    });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Kanban&view=yesterday"),
      ),
    ).toEqual({ surface: "Kanban" });
    // Non-Kanban surfaces never carry the token.
    expect(
      readLocation(
        new URL(
          "https://example.test/?surface=Notes&view=list&path=Notes/a.md",
        ),
      ),
    ).toEqual({ surface: "Notes", path: "Notes/a.md" });
    expect(
      readLocation(
        new URL("https://example.test/?surface=Chat&view=list&sessionId=s1"),
      ),
    ).toEqual({ surface: "Chat", sessionId: "s1" });
  });

  test("writes the view for Kanban alone and drops unknown tokens", () => {
    window.history.replaceState({}, "", "/start?keep=1");
    const strays = {
      surface: "Notes",
      view: "list",
    } as unknown as WorkspaceLocation;
    writeLocation(strays, true);
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("keep")).toBe("1");

    window.history.replaceState({}, "", "/start");
    writeLocation(
      { surface: "Kanban", entityId: "task_1", view: "list" },
      true,
    );
    const written = new URLSearchParams(window.location.search);
    expect(written.get("view")).toBe("list");
    expect(written.get("entityId")).toBe("task_1");
    expect(readLocation(new URL(window.location.href))).toEqual({
      surface: "Kanban",
      entityId: "task_1",
      view: "list",
    });

    writeLocation({ surface: "Kanban", view: "calendar" }, true);
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "calendar",
    );
    // A token outside the three views normalizes away and never reaches
    // the URL.
    const bogus = {
      surface: "Kanban",
      view: "kanbans",
    } as unknown as WorkspaceLocation;
    writeLocation(bogus, true);
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();
    expect(readLocation(new URL(window.location.href)).view).toBeUndefined();
  });

  test("a cross-surface replace upgrades to push so Back keeps the departed URL", async () => {
    window.history.replaceState({}, "", "/");
    const lengthBefore = window.history.length;
    // The notes workspace syncs its activation with replace=true. Crossing
    // from a Kanban entry must not destroy it: the write upgrades to push.
    window.history.replaceState(
      {},
      "",
      "/?surface=Kanban&view=list&entityId=task_1",
    );
    writeLocation({ surface: "Notes", path: "Notes/a.md" }, true);
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Notes",
    );
    expect(window.history.length).toBe(lengthBefore + 1);

    // Back lands on the departed surface with its view intact.
    window.history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Kanban",
    );
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );

    // A same-surface replace stays a replace: the entry is overwritten.
    const lengthAtKanban = window.history.length;
    writeLocation({ surface: "Kanban", view: "board" }, true);
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "board",
    );
    expect(window.history.length).toBe(lengthAtKanban);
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
  /** Open pages read off the strip (the model's face over every surface). */
  function openTabs(): string[] {
    return screen
      .getAllByRole("tab")
      .map((tab) => tab.getAttribute("aria-label") ?? "");
  }

  test("restoresLocationOnBackForward", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(await findStripButton("Notes"));
    await waitFor(() => expect(openTabs()).toEqual(["Notes"]));
    await user.click(screen.getByRole("button", { name: "Kanban" }));
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(openTabs()).toEqual(["Notes", "Kanban"]);
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Kanban",
    );

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Notes")).toBe("page"));
    // Back relands on the notes home's tab; nothing appended.
    expect(openTabs()).toEqual(["Notes", "Kanban"]);

    await act(async () => {
      window.history.forward();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(openTabs()).toEqual(["Notes", "Kanban"]);
  });

  test("deep links open the requested note, not only a selected nav item", async () => {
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
  });
});

describe("kanban views", () => {
  async function taskFixture(
    title: string,
    brief: string,
    due?: string,
    dueAllDay?: boolean,
  ) {
    const created = (await (
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, brief }),
      })
    ).json()) as { id: string; revision: number };
    if (due === undefined) return;
    const response = await fetch(`/api/tasks/${created.id}/due`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dueAt: due,
        dueAllDay,
        revision: created.revision,
      }),
    });
    if (!response.ok) throw new Error(await response.text());
  }

  /** Fresh App boot at a URL, settling on the Kanban strip selection. */
  async function bootOn(search: string) {
    window.history.replaceState({}, "", search);
    const mounted = render(<App />);
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    return mounted;
  }

  test("deep links open each view; an unknown token lands on the board", async () => {
    await taskFixture("List first", "By due date", "2026-12-26", true);
    await taskFixture("List second", "No due date");

    const first = await bootOn("/?surface=Kanban&view=list");
    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    // Dated tasks lead, undated ones close the list.
    expect(rows[0].textContent).toContain("List first");
    expect(rows[0].textContent).toContain("Due 2026-12-26");
    expect(rows[1].textContent).toContain("List second");
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );
    first.unmount();

    const second = await bootOn("/?surface=Kanban&view=calendar");
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Inbox" })).toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
    second.unmount();

    const third = await bootOn("/?surface=Kanban&view=board");
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeTruthy();
    expect(screen.queryByTestId("calendar-placeholder")).toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
    // A stale Board mount must never stand in for the next boot's result.
    third.unmount();

    // An unknown view token coerces to the board; nothing crashes. The
    // The assertions are scoped to the fresh render: its switch reports Board,
    // and no Board-foreign content (calendar surface, list rows) appears.
    await bootOn("/?surface=Kanban&view=yesterday");
    const group = screen.getByRole("group", { name: "Kanban view" });
    const pressed = within(group)
      .getAllByRole("button")
      .filter((button) => button.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(pressed[0].textContent).toBe("Board");
    expect(
      within(group)
        .getByRole("button", { name: "Calendar" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      within(group)
        .getByRole("button", { name: "List" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeTruthy();
    expect(screen.queryByTestId("calendar-placeholder")).toBeNull();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  test("switching views rewrites the URL and a fresh render restores it", async () => {
    const user = userEvent.setup();
    const first = await bootOn("/?surface=Kanban");
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();

    await user.click(screen.getByRole("button", { name: "List" }));
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );
    expect(screen.queryByRole("heading", { name: "Inbox" })).toBeNull();

    // "Reload": a fresh render against the same URL restores the view.
    first.unmount();
    const again = await bootOn("/?surface=Kanban&view=list");
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );

    await user.click(screen.getByRole("button", { name: "Calendar" }));
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "calendar",
    );

    await user.click(screen.getByRole("button", { name: "Board" }));
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeTruthy();
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "board",
    );
    again.unmount();
  });

  test("back/forward restore the view and the strip relands on it", async () => {
    const user = userEvent.setup();
    await bootOn("/?surface=Kanban");
    await user.click(screen.getByRole("button", { name: "List" }));
    await user.click(await findStripButton("Notes"));
    await waitFor(() => expect(active("Notes")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();

    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "List" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );

    await act(async () => {
      window.history.forward();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Notes")).toBe("page"));

    // Opening Kanban from the strip keeps the stored view.
    await user.click(await findStripButton("Kanban"));
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );
  });
});

describe("session", () => {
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
});

test("registered utility opens a real panel from the workspace menu with focus restore", async () => {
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

  await user.click(await screen.findByRole("button", { name: "Utilities" }));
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
      screen.getByRole("button", { name: "Utilities" }),
    ),
  );

  act(() => unregister?.());
});

test("auth expiry closes an open utility and leaves login focus reachable", async () => {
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
  await user.click(await findStripButton("Notes"));
  await user.click(await screen.findByRole("button", { name: "Utilities" }));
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

  await user.type(password, "hunter2");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Sign in" })).toBeNull(),
  );
  await waitFor(() => expect(active("Notes")).toBe("page"));
  await user.click(screen.getByRole("button", { name: "Utilities" }));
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

test("the Agents dialog opens from the utilities menu and lists sources with sessions", async () => {
  const user = userEvent.setup();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Utilities" }));
  const menu = await screen.findByRole("dialog", { name: "Workspace menu" });
  await user.click(within(menu).getByRole("button", { name: "Agents" }));
  const agents = await screen.findByRole("dialog", { name: "Agents" });
  expect(within(agents).getByText("SOURCES")).toBeTruthy();
  expect(within(agents).getByText(/Hermes cloud/)).toBeTruthy();
  expect(within(agents).getByText(/Hermes local/)).toBeTruthy();
  expect(within(agents).getByText(/Codex CLI/)).toBeTruthy();
  // The same connected/not-configured wording the menu's capabilities block
  // uses, one line per known source.
  expect(
    within(agents).getAllByText(/disconnected · no remote execution\./),
  ).toHaveLength(3);
  expect(within(agents).getByText("SESSIONS")).toBeTruthy();
  // The session feed is the existing SessionsList component, unchanged.
  await within(agents).findByText("No agent sessions yet — connect an agent.");
  await user.keyboard("{Escape}");
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Agents" })).toBeNull(),
  );
});

test("auth expiry closes an open workspace menu without moving focus behind login", async () => {
  await restartWithPassword("hunter2");
  const user = userEvent.setup();
  render(<App />);
  await screen.findByRole("heading", { name: "Agent OS" });
  await user.type(screen.getByLabelText("Password"), "hunter2");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByRole("button", { name: "Utilities" });
  await user.click(screen.getByRole("button", { name: "Utilities" }));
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
