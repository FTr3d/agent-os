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
    press("6");
    expect(navigate).toHaveBeenCalledWith(SURFACES[5]);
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
    press("g");
    press("7");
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
  test("documents both groups, including keys wired by later tasks", () => {
    const onOpenChange = vi.fn();
    render(<ShortcutSheet open onOpenChange={onOpenChange} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Navigate")).toBeTruthy();
    expect(screen.getByText("Lists")).toBeTruthy();
    expect(screen.getByText("g 1-6")).toBeTruthy();
    expect(screen.getByText("⌘K")).toBeTruthy();
    expect(screen.getByText("⌘B")).toBeTruthy();
    expect(screen.getByText("Esc")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
