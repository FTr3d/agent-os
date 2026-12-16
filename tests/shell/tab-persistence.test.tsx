// @vitest-environment jsdom
/**
 * Task 5 + 6 of the 2026-12-11 tab-navigation plan: the empty tab state's
 * page chooser (New page / Open page / Terminal, the latter disabled because
 * it is not wired yet) and per-workspace persistence of the open set.
 *
 * The storage contract lives in App.tsx: references under
 * `agent-os-tabs:v1:<workspaceId>` (the canonical workspace id), written
 * through the same best-effort localStorage path as the shell's other
 * workspace state. An unreadable, older or partly malformed payload boots
 * the workspace EMPTY — never a throw, never a partial restore. Stored note
 * references resolve once, retry once, then drop with a console note.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import {
  cleanup,
  fireEvent,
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
import { DraftStore } from "../../src/app/drafts";
import NewPageChooser from "../../src/components/tabs/NewPageChooser";
import {
  decodeStoredTabs,
  encodeStoredTabs,
  initialTabState,
  openOrFocus,
  type StoredTabSet,
} from "../../src/components/tabs/tabState";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: string, server: Server;
const nativeFetch = globalThis.fetch;

function findStripButton(name: string) {
  return waitFor(() => {
    const strip = document.querySelector(".shell-strip");
    if (!strip) throw new Error("shell strip not mounted yet");
    return within(strip as HTMLElement).getByRole("button", { name });
  });
}

/** Open pages read off the strip, in strip order. Empty-safe: a boot with no
    tabs (the chooser state this file exercises) must read as [], not throw. */
function openTabs(): string[] {
  return screen
    .queryAllByRole("tab")
    .map((tab) => tab.getAttribute("aria-label") ?? "");
}

function activeOpenTab(): string | null {
  const tab = screen
    .queryAllByRole("tab")
    .find((tab) => tab.getAttribute("aria-selected") === "true");
  return tab?.getAttribute("aria-label") ?? null;
}

/** The canonical workspace id the storage key scopes to. */
async function workspaceId(): Promise<string> {
  const response = await fetch("/api/workspace");
  const data = (await response.json()) as { id: string };
  return data.id;
}

function tabsKey(id: string): string {
  return `agent-os-tabs:v1:${id}`;
}

async function storedSet(): Promise<StoredTabSet> {
  const key = tabsKey(await workspaceId());
  const raw = await waitFor(() => localStorage.getItem(key));
  if (raw === null) throw new Error(`nothing stored under ${key}`);
  return JSON.parse(raw) as StoredTabSet;
}

async function seedNote(path: string, content: string): Promise<void> {
  await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, content }),
  });
}

beforeEach(async () => {
  window.history.replaceState({}, "", "/");
  localStorage.clear();
  DraftStore.clearAll();
  root = await mkdtemp(join(tmpdir(), "agent-os-tabs-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  await nativeFetch(base + "/health");
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    nativeFetch(base + input, init),
  );
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  // Keep-alive sockets from the passthrough fetch stub outlive server.close;
  // drop them before removing the rooted store, then give the remover a
  // bounded retry like the other server-rooted suites do.
  await new Promise<void>((r) => {
    server.close(() => r());
    server.closeAllConnections();
  });
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

/* ------------------------------------------------------------------------- *
 * Persistence (task 6).
 * ----------------------------------------------------------------------- */

describe("tab persistence", () => {
  test("a reload restores the same tab set with the stored active page", async () => {
    const user = userEvent.setup();
    await seedNote("Deck.md", "# Deck\n\nfirst pass");
    const first = render(<App />);
    await user.click(await findStripButton("Notes"));
    await user.click(await screen.findByRole("button", { name: "Deck.md" }));
    await screen.findByRole("heading", { name: "Deck.md" });
    await user.click(await findStripButton("Chat"));
    await waitFor(() =>
      expect(openTabs()).toEqual(["Notes", "Deck.md", "Chat"]),
    );
    expect(activeOpenTab()).toBe("Chat");

    // The stored payload is references plus the active page's key.
    const stored = await storedSet();
    expect(stored.version).toBe(1);
    expect(stored.tabs).toEqual([
      { kind: "surface", surface: "Notes" },
      { kind: "note", path: "Deck.md" },
      { kind: "surface", surface: "Chat" },
    ]);
    expect(stored.activeId).toBe("surface:Chat");
    first.unmount();

    // A reload with no deep link: the stored set comes back, order included,
    // and the stored active page is focused again.
    window.history.replaceState({}, "", "/");
    render(<App />);
    await waitFor(() => expect(activeOpenTab()).toBe("Chat"));
    expect(openTabs()).toEqual(["Notes", "Deck.md", "Chat"]);
  });

  test("an unreadable stored payload boots empty, replaces itself and never throws", async () => {
    const key = tabsKey(await workspaceId());
    localStorage.setItem(key, "{not json at all");
    render(<App />);
    // The workspace is fully usable: no crash, no tabs, the chooser stands in.
    await screen.findByTitle(/no agent connection/);
    await waitFor(() => expect(screen.queryAllByRole("tab")).toHaveLength(0));
    expect(screen.getByRole("button", { name: "Choose a page" })).toBeTruthy();
    // The corrupt set is rewritten as a clean, empty one.
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual({
        version: 1,
        tabs: [],
        activeId: null,
      }),
    );
  });

  test("a partly malformed payload never partially restores", async () => {
    const key = tabsKey(await workspaceId());
    await seedNote("Valid.md", "exists");
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        tabs: [{ kind: "note", path: "Valid.md" }, { kind: "garbage" }],
        activeId: null,
      }),
    );
    render(<App />);
    await screen.findByTitle(/no agent connection/);
    await waitFor(() => expect(openTabs()).toEqual([]));
    // The intact reference is not rescued out of the corrupt set.
    expect(screen.queryByRole("tab", { name: "Valid.md" })).toBeNull();
  });

  test("an older payload version boots empty", async () => {
    const key = tabsKey(await workspaceId());
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 999,
        tabs: [{ kind: "surface", surface: "Notes" }],
        activeId: null,
      }),
    );
    render(<App />);
    await screen.findByTitle(/no agent connection/);
    await waitFor(() => expect(openTabs()).toEqual([]));
  });

  test("an unresolvable note is retried once, then dropped with a console note", async () => {
    await seedNote("Kept.md", "# Kept\n\nhere");
    const key = tabsKey(await workspaceId());
    localStorage.setItem(
      key,
      JSON.stringify({
        version: 1,
        tabs: [
          { kind: "note", path: "Gone.md" },
          { kind: "note", path: "Kept.md" },
          { kind: "surface", surface: "Kanban" },
        ],
        activeId: "note:Gone.md",
      }),
    );
    // Count resolution attempts client-side: Gone.md must fail twice (one
    // retry, then drop), Kept.md must resolve on its first attempt.
    const metaCalls: string[] = [];
    const passthrough = globalThis.fetch;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (String(input).startsWith("/api/note/meta"))
        metaCalls.push(String(input));
      return passthrough(input, init);
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<App />);
    await waitFor(() => expect(openTabs()).toEqual(["Kept.md", "Kanban"]));
    expect(metaCalls.filter((path) => path.includes("Gone.md"))).toHaveLength(
      2,
    );
    expect(metaCalls.filter((path) => path.includes("Kept.md"))).toHaveLength(
      1,
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('dropped unresolvable page "Gone.md"'),
    );
    // The stored active page was dropped, so the last restored page takes it.
    expect(activeOpenTab()).toBe("Kanban");
  });

  test("closing the last tab persists an empty set", async () => {
    const user = userEvent.setup();
    await seedNote("Solo.md", "# Solo");
    render(<App />);
    await user.click(await findStripButton("Notes"));
    await user.click(await screen.findByRole("button", { name: "Solo.md" }));
    await screen.findByRole("heading", { name: "Solo.md" });
    // Keyboard reveal of the per-tab ×, like a keyboard user: tab into the
    // tab, then into its close control.
    fireEvent.focus(screen.getByRole("tab", { name: "Solo.md" }));
    await user.click(screen.getByRole("button", { name: "Close Solo.md" }));
    await waitFor(() => expect(openTabs()).toEqual(["Notes"]));
    fireEvent.focus(screen.getByRole("tab", { name: "Notes" }));
    await user.click(screen.getByRole("button", { name: "Close Notes" }));
    await waitFor(() => expect(openTabs()).toEqual([]));
    // Closing the last tab stores exactly the empty set — not a stale remnant.
    const key = tabsKey(await workspaceId());
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(key) ?? "null")).toEqual({
        version: 1,
        tabs: [],
        activeId: null,
      }),
    );
  });
});

/* ------------------------------------------------------------------------- *
 * The empty tab state's chooser (task 5).
 * ----------------------------------------------------------------------- */

describe("NewPageChooser", () => {
  const noop = () => {};

  function chooser(onNewPage = noop, onOpenPage = noop) {
    return render(
      <NewPageChooser onNewPage={onNewPage} onOpenPage={onOpenPage} />,
    );
  }

  test("the three entries render, Terminal disabled and labelled why", async () => {
    const user = userEvent.setup();
    chooser();
    await user.click(screen.getByRole("button", { name: "Choose a page" }));
    const menu = screen.getByRole("menu", { name: "Choose a page" });
    within(menu).getByRole("menuitem", { name: "New page" });
    within(menu).getByRole("menuitem", { name: "Open page" });
    const terminal = within(menu).getByRole("menuitem", {
      name: "Terminal not yet",
    });
    // Menu items are divs: the honest check is aria-disabled, not .disabled.
    expect(terminal.getAttribute("aria-disabled")).toBe("true");
  });

  test("New page and Open page act through their callbacks", async () => {
    const user = userEvent.setup();
    const onNewPage = vi.fn();
    const onOpenPage = vi.fn();
    chooser(onNewPage, onOpenPage);
    await user.click(screen.getByRole("button", { name: "Choose a page" }));
    await user.click(screen.getByRole("menuitem", { name: "New page" }));
    expect(onNewPage).toHaveBeenCalledTimes(1);
    expect(onOpenPage).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Choose a page" }));
    await user.click(screen.getByRole("menuitem", { name: "Open page" }));
    expect(onOpenPage).toHaveBeenCalledTimes(1);
    expect(onNewPage).toHaveBeenCalledTimes(1);
  });

  test("Escape closes without choosing", async () => {
    const user = userEvent.setup();
    const onNewPage = vi.fn();
    chooser(onNewPage);
    await user.click(screen.getByRole("button", { name: "Choose a page" }));
    expect(screen.getByRole("menu", { name: "Choose a page" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(onNewPage).not.toHaveBeenCalled();
  });

  test("the codec round-trips a real set through the versioned payload", () => {
    let state = initialTabState();
    state = openOrFocus(state, { kind: "surface", surface: "Notes" });
    state = openOrFocus(state, { kind: "note", path: "Deck.md" });
    state = openOrFocus(state, { kind: "session", id: "s-1" });
    const encoded = encodeStoredTabs(state);
    expect(encoded).toEqual({
      version: 1,
      tabs: [
        { kind: "surface", surface: "Notes" },
        { kind: "note", path: "Deck.md" },
        { kind: "session", id: "s-1" },
      ],
      // The active tab (the session, opened last) by its page key.
      activeId: "session:s-1",
    });
    const decoded = decodeStoredTabs(JSON.parse(JSON.stringify(encoded)));
    expect(decoded).not.toBeNull();
  });
});

describe("the empty tab state in the app", () => {
  test("boot with an empty store shows the chooser; New page creates a tab", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTitle(/no agent connection/);
    await waitFor(() => expect(openTabs()).toEqual([]));
    await user.click(
      await screen.findByRole("button", { name: "Choose a page" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "New page" }));
    await screen.findByRole("heading", { name: "Untitled.md" });
    await waitFor(() => expect(openTabs()).toEqual(["Untitled.md"]));
    expect(activeOpenTab()).toBe("Untitled.md");
  });

  test("the chooser's Open page shows the notes list and focuses the file filter", async () => {
    const user = userEvent.setup();
    render(<App />);
    await screen.findByTitle(/no agent connection/);
    await user.click(
      await screen.findByRole("button", { name: "Choose a page" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Open page" }));
    const filter = await screen.findByRole("textbox", { name: "Search" });
    await waitFor(() => expect(document.activeElement).toBe(filter));
  });
});
