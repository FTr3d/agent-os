// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CHORD_WINDOW_MS, installKeyboard } from "../src/keyboard";
import { SURFACES, type Surface } from "../src/navigation";
import { ShortcutSheet } from "../src/components/ShortcutSheet";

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

/** Two separate lists plus a Projects-style row contract. */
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
      <div aria-label="projects">
        <button type="button" data-row>
          Project one
        </button>
        <button type="button" data-row>
          Project two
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
    press("4");
    expect(navigate).toHaveBeenCalledWith(SURFACES[3]);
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
    // Four surfaces remain after Review, Work and Agents were removed, so
    // g 4 is the last real destination; only a digit truly beyond the list
    // navigates nowhere.
    press("g");
    press("4");
    expect(navigate).toHaveBeenCalledWith(SURFACES[3]);
    press("g");
    press("5");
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

  test("Projects rows participate through the data-row contract", () => {
    render(<TwoLists />);
    install();
    const projects = [
      screen.getByText("Project one"),
      screen.getByText("Project two"),
    ];
    projects[0].focus();
    press("j");
    expect(document.activeElement).toBe(projects[1]);
    press("k");
    expect(document.activeElement).toBe(projects[0]);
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
    expect(screen.getByText("g 1-4")).toBeTruthy();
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
