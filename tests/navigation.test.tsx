// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../server/app.js";
import App from "../src/App";
import { DraftStore, useDraft } from "../src/drafts";
import {
  readLocation,
  registerShellUtility,
  resetShellUtilities,
  writeLocation,
} from "../src/navigation";

let root: string, server: Server;
const nativeFetch = globalThis.fetch;
let cookie = "";

async function startServer(password?: string) {
  root = await mkdtemp(join(tmpdir(), "agent-os-nav-"));
  server = createApp(
    root,
    password
      ? { env: { AGENT_OS_PASSWORD: password } as NodeJS.ProcessEnv }
      : {},
  ).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  cookie = "";
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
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
      (screen.getByLabelText("Prepared task") as HTMLSelectElement).value,
    ).toBe(task.id);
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
});
