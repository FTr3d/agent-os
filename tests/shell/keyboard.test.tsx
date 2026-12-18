// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import {
  act,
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
import { CHORD_WINDOW_MS, installKeyboard } from "../../src/app/keyboard";
import { SURFACES, type Surface } from "../../src/app/navigation";
import { ShortcutSheet } from "../../src/components/shell/ShortcutSheet";
import App from "../../src/App";

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key, ...init });

function Fixture() {
  return (
    <div>
      <input aria-label="note editor" />
      <ul aria-label="rows">
        <li>
          <button type="button">Row one</button>
        </li>
        <li>
          <button type="button">Row two</button>
        </li>
        <li>
          <button type="button">Row three</button>
        </li>
      </ul>
    </div>
  );
}

/** Two separate lists plus a Kanban-style row contract. */
function TwoLists() {
  return (
    <div>
      <ul aria-label="first list">
        <li>
          <button type="button">Alpha one</button>
        </li>
        <li>
          <button type="button">Alpha two</button>
        </li>
      </ul>
      <ul aria-label="second list">
        <li>
          <button type="button">Beta one</button>
        </li>
      </ul>
      <div aria-label="board">
        <button type="button" data-row>
          Card one
        </button>
        <button type="button" data-row>
          Card two
        </button>
      </div>
    </div>
  );
}

describe("keyboard registry", () => {
  let navigate: (surface: Surface) => void;
  let openSheet: () => void;
  let closeSheet: () => void;
  let uninstall: (() => void) | undefined;

  beforeEach(() => {
    navigate = vi.fn();
    openSheet = vi.fn();
    closeSheet = vi.fn();
  });
  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    cleanup();
    vi.useRealTimers();
  });

  function install() {
    uninstall = installKeyboard({ navigate, openSheet, closeSheet });
  }

  test("g then a digit navigates in SURFACES order", () => {
    install();
    press("g");
    press("2");
    expect(navigate).toHaveBeenCalledWith(SURFACES[1]);
    press("g");
    press("3");
    expect(navigate).toHaveBeenCalledWith(SURFACES[2]);
  });

  test("the chord window expires after 1200ms", () => {
    vi.useFakeTimers();
    install();
    press("g");
    vi.advanceTimersByTime(CHORD_WINDOW_MS - 1);
    press("1");
    expect(navigate).toHaveBeenCalledWith(SURFACES[0]);
    press("g");
    vi.advanceTimersByTime(CHORD_WINDOW_MS + 1);
    press("1");
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  test("a wrong key cancels the chord", () => {
    install();
    press("g");
    press("x");
    press("2");
    expect(navigate).not.toHaveBeenCalled();
    // A second g is just another wrong key for the armed chord.
    press("g");
    press("g");
    press("2");
    expect(navigate).not.toHaveBeenCalled();
    // A bare modifier also cancels.
    press("g");
    fireEvent.keyDown(window, { key: "Shift" });
    press("2");
    expect(navigate).not.toHaveBeenCalled();
  });

  test("digits beyond the surfaces navigate nowhere", () => {
    install();
    // Three surfaces remain after Projects was deleted, so g 3 is the last
    // real destination; only a digit truly beyond the list navigates nowhere.
    press("g");
    press("3");
    expect(navigate).toHaveBeenCalledWith(SURFACES[2]);
    press("g");
    press("4");
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  test("handlers are dereferenced at invocation time", () => {
    // App installs once with forwarding callbacks over a ref that is replaced
    // every render; the registry must keep honouring the latest handlers.
    let live = { navigate, openSheet, closeSheet };
    uninstall = installKeyboard({
      navigate: (surface) => live.navigate(surface),
      openSheet: () => live.openSheet(),
      closeSheet: () => live.closeSheet(),
    });
    press("g");
    press("2");
    expect(navigate).toHaveBeenCalledWith(SURFACES[1]);
    const replaced = vi.fn();
    live = { navigate: replaced, openSheet, closeSheet };
    press("g");
    press("1");
    expect(replaced).toHaveBeenCalledWith(SURFACES[0]);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  test("a suppressed event cancels an armed chord", () => {
    render(<Fixture />);
    install();
    // An OS chord struck mid-chord leaves nothing armed behind.
    press("g");
    fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    press("2");
    expect(navigate).not.toHaveBeenCalled();
    // Neither does typing into an input while the chord is pending.
    press("g");
    fireEvent.keyDown(screen.getByLabelText("note editor"), { key: "x" });
    press("2");
    expect(navigate).not.toHaveBeenCalled();
  });

  test("? opens the sheet and Escape closes it", () => {
    install();
    press("?");
    expect(openSheet).toHaveBeenCalledTimes(1);
    press("Escape");
    expect(closeSheet).toHaveBeenCalledTimes(1);
  });

  test("typing in an input suppresses every shortcut", () => {
    render(<Fixture />);
    install();
    const input = screen.getByLabelText("note editor");
    input.focus();
    for (const key of ["g", "2", "?", "j", "k", "Escape"]) {
      fireEvent.keyDown(input, { key });
    }
    expect(navigate).not.toHaveBeenCalled();
    expect(openSheet).not.toHaveBeenCalled();
    expect(closeSheet).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });

  test("ctrl/meta combos are ignored, ⌘1-9 never bound", () => {
    render(<Fixture />);
    install();
    press("g", { ctrlKey: true });
    press("2");
    expect(navigate).not.toHaveBeenCalled();
    press("2", { metaKey: true });
    press("1", { metaKey: true });
    press("j", { ctrlKey: true });
    press("k", { metaKey: true });
    press("?", { ctrlKey: true });
    expect(navigate).not.toHaveBeenCalled();
    expect(openSheet).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(
      screen.getByText("Row one").closest("li")?.querySelector("button"),
    );
  });

  test("j/k move focus through rows and wrap at the ends", () => {
    render(<Fixture />);
    install();
    const rows = [
      screen.getByText("Row one"),
      screen.getByText("Row two"),
      screen.getByText("Row three"),
    ];
    press("j");
    expect(document.activeElement).toBe(rows[0]);
    press("j");
    expect(document.activeElement).toBe(rows[1]);
    press("k");
    expect(document.activeElement).toBe(rows[0]);
    press("k");
    expect(document.activeElement).toBe(rows[2]);
    press("j");
    expect(document.activeElement).toBe(rows[0]);
  });

  test("j/k wrap inside their own list and never cross into another", () => {
    render(<TwoLists />);
    install();
    const alpha = [
      screen.getByText("Alpha one"),
      screen.getByText("Alpha two"),
    ];
    const beta = screen.getByText("Beta one");
    alpha[1].focus();
    press("j");
    expect(document.activeElement).toBe(alpha[0]);
    beta.focus();
    press("j");
    expect(document.activeElement).toBe(beta);
    // Nothing focused yet: the first reachable row on the page wins.
    (document.activeElement as HTMLElement).blur();
    press("j");
    expect(document.activeElement).toBe(alpha[0]);
  });

  test("data-row rows participate through the data-row contract", () => {
    render(<TwoLists />);
    install();
    const cards = [screen.getByText("Card one"), screen.getByText("Card two")];
    cards[0].focus();
    press("j");
    expect(document.activeElement).toBe(cards[1]);
    press("k");
    expect(document.activeElement).toBe(cards[0]);
  });

  test("cleanup unbinds every key", () => {
    install();
    uninstall?.();
    uninstall = undefined;
    press("g");
    press("1");
    press("?");
    press("Escape");
    press("j");
    expect(navigate).not.toHaveBeenCalled();
    expect(openSheet).not.toHaveBeenCalled();
    expect(closeSheet).not.toHaveBeenCalled();
  });
});

describe("ShortcutSheet", () => {
  let uninstall: (() => void) | undefined;
  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    cleanup();
  });

  test("documents both groups, including keys wired by later tasks", () => {
    const onOpenChange = vi.fn();
    render(<ShortcutSheet open onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Navigate")).toBeTruthy();
    expect(screen.getByText("Lists")).toBeTruthy();
    expect(screen.getByText("g 1-3")).toBeTruthy();
    expect(screen.getByText("⌘K")).toBeTruthy();
    expect(screen.getByText("⌘B")).toBeTruthy();
    expect(screen.getByText("Esc")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("? reaches the registry while the sheet is the open dialog", () => {
    const onOpenChange = vi.fn();
    render(<ShortcutSheet open onOpenChange={onOpenChange} />);
    const openSheet = vi.fn();
    const closeSheet = vi.fn();
    uninstall = installKeyboard({ navigate: vi.fn(), openSheet, closeSheet });
    const dialog = screen.getByRole("dialog");
    expect(dialog.hasAttribute("data-shortcut-sheet")).toBe(true);
    dialog.focus();
    // The registry fires the handler; in App it toggles, so `?` closes the
    // sheet it opened.
    fireEvent.keyDown(dialog, { key: "?" });
    expect(openSheet).toHaveBeenCalledTimes(1);
    // Other keys stay suppressed inside the dialog: j must not move focus
    // behind the overlay and Escape still only closes.
    const before = document.activeElement;
    fireEvent.keyDown(dialog, { key: "j" });
    expect(document.activeElement).toBe(before);
    fireEvent.keyDown(dialog, { key: "g" });
    fireEvent.keyDown(dialog, { key: "2" });
    expect(closeSheet).not.toHaveBeenCalled();
  });
});

describe("g-chords drive the mounted shell", () => {
  let root: string, server: Server;
  const nativeFetch = globalThis.fetch;
  let cookie = "";

  async function startServer() {
    root = await mkdtemp(join(tmpdir(), "agent-os-keyboard-"));
    seedReviewedPolicySync(root);
    const app = createApp(root);
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    await (app.locals as { ready: Promise<unknown> }).ready;
    cookie = "";
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      if (cookie) headers.set("Cookie", cookie);
      const response = await nativeFetch(
        `http://127.0.0.1:${(server.address() as { port: number }).port}` +
          input,
        { ...init, headers },
      );
      const setCookie = response.headers.get("set-cookie");
      if (setCookie) {
        cookie = /max-age=0/i.test(setCookie) ? "" : setCookie.split(";")[0];
      }
      return response;
    });
  }

  beforeEach(async () => {
    window.history.replaceState({}, "", "/");
    localStorage.clear();
    await startServer();
  });
  afterEach(async () => {
    cleanup();
    vi.unstubAllGlobals();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  });

  function active(surface: string) {
    const strip = document.querySelector(".shell-strip") as HTMLElement;
    return within(strip)
      .getByRole("button", { name: surface })
      .getAttribute("aria-current");
  }

  async function findStripButton(name: string) {
    return waitFor(() => {
      const strip = document.querySelector(".shell-strip");
      if (!strip) throw new Error("shell strip not mounted yet");
      return within(strip as HTMLElement).getByRole("button", { name });
    });
  }

  test("g 2 opens Kanban without resetting a deep-linked view", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/?surface=Kanban&view=list");
    render(<App />);
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");

    // Leave over the strip, then return with the same chord.
    await user.click(await findStripButton("Notes"));
    await waitFor(() => expect(active("Notes")).toBe("page"));
    press("g");
    press("2");
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("view")).toBe(
      "list",
    );
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryByTestId("calendar-placeholder")).toBeNull();
  });

  test("the chord still navigates in SURFACES order over the shell", async () => {
    render(<App />);
    await waitFor(() => expect(active("Notes")).toBe("page"));
    press("g");
    press("2");
    await waitFor(() => expect(active("Kanban")).toBe("page"));
    expect(new URLSearchParams(window.location.search).get("surface")).toBe(
      "Kanban",
    );
    // The bare surface launch carries no view rewrite: board is the default.
    expect(new URLSearchParams(window.location.search).get("view")).toBeNull();
    await act(async () => {
      window.history.back();
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    await waitFor(() => expect(active("Notes")).toBe("page"));
  });
});
