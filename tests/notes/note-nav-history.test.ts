// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  NOTE_NAV_HISTORY_LIMIT,
  emptyNoteNavHistory,
  installNoteNavKeys,
  noteNavBack,
  noteNavDirection,
  noteNavForward,
  recordNoteOpen,
} from "../../src/components/notes/navHistory";

describe("note nav history stack", () => {
  it("records opens in order and starts empty", () => {
    let history = emptyNoteNavHistory();
    expect(noteNavBack(history)).toBeNull();
    expect(noteNavForward(history)).toBeNull();
    history = recordNoteOpen(history, "A.md");
    history = recordNoteOpen(history, "B.md");
    expect(history.entries).toEqual(["A.md", "B.md"]);
    expect(history.index).toBe(1);
  });

  it("re-opening the current entry is a no-op", () => {
    let history = recordNoteOpen(emptyNoteNavHistory(), "A.md");
    history = recordNoteOpen(history, "A.md");
    expect(history.entries).toEqual(["A.md"]);
  });

  it("back and forward move through the stack and stop at the edges", () => {
    let history = emptyNoteNavHistory();
    history = recordNoteOpen(history, "A.md");
    history = recordNoteOpen(history, "B.md");
    history = recordNoteOpen(history, "C.md");

    const back = noteNavBack(history)!;
    expect(back.path).toBe("B.md");
    expect(back.history.index).toBe(1);
    const back2 = noteNavBack(back.history)!;
    expect(back2.path).toBe("A.md");
    expect(noteNavBack(back2.history)).toBeNull();

    const forward = noteNavForward(back2.history)!;
    expect(forward.path).toBe("B.md");
    const forward2 = noteNavForward(forward.history)!;
    expect(forward2.path).toBe("C.md");
    expect(noteNavForward(forward2.history)).toBeNull();
  });

  it("recording after a Back truncates the forward tail", () => {
    let history = emptyNoteNavHistory();
    history = recordNoteOpen(history, "A.md");
    history = recordNoteOpen(history, "B.md");
    const back = noteNavBack(history)!;
    history = recordNoteOpen(back.history, "C.md");
    expect(history.entries).toEqual(["A.md", "C.md"]);
    expect(history.index).toBe(1);
    expect(noteNavForward(history)).toBeNull();
  });

  it("keeps the stack bounded and the index on the newest entry", () => {
    let history = emptyNoteNavHistory();
    for (let n = 0; n < NOTE_NAV_HISTORY_LIMIT + 25; n += 1) {
      history = recordNoteOpen(history, `note-${n}.md`);
    }
    expect(history.entries.length).toBe(NOTE_NAV_HISTORY_LIMIT);
    expect(history.entries[history.index]).toBe(
      `note-${NOTE_NAV_HISTORY_LIMIT + 24}.md`,
    );
  });

  it("ignores empty paths", () => {
    const history = recordNoteOpen(emptyNoteNavHistory(), "");
    expect(history.entries).toEqual([]);
    expect(history.index).toBe(-1);
  });
});

describe("note nav key bindings", () => {
  const chord = (
    key: string,
    mods: Partial<KeyboardEventInit> = {},
  ): KeyboardEvent => new KeyboardEvent("keydown", { key, ...mods });

  it("maps Ctrl/Cmd+[ to back and Ctrl/Cmd+] to forward", () => {
    expect(noteNavDirection(chord("[", { ctrlKey: true }))).toBe("back");
    expect(noteNavDirection(chord("[", { metaKey: true }))).toBe("back");
    expect(noteNavDirection(chord("]", { ctrlKey: true }))).toBe("forward");
    expect(noteNavDirection(chord("]", { metaKey: true }))).toBe("forward");
  });

  it("leaves bare keys and Alt/Shift chords alone", () => {
    expect(noteNavDirection(chord("["))).toBeNull();
    expect(noteNavDirection(chord("]"))).toBeNull();
    expect(
      noteNavDirection(chord("[", { ctrlKey: true, altKey: true })),
    ).toBeNull();
    expect(
      noteNavDirection(chord("]", { metaKey: true, shiftKey: true })),
    ).toBeNull();
    expect(noteNavDirection(chord("k", { ctrlKey: true }))).toBeNull();
  });

  it("dispatches through the installer, honors the gate, and uninstalls", () => {
    const onBack = vi.fn();
    const onForward = vi.fn();
    let enabled = true;
    const uninstall = installNoteNavKeys({
      onBack,
      onForward,
      enabled: () => enabled,
    });

    window.dispatchEvent(chord("[", { ctrlKey: true }));
    window.dispatchEvent(chord("]", { metaKey: true }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onForward).toHaveBeenCalledTimes(1);

    enabled = false;
    window.dispatchEvent(chord("[", { ctrlKey: true }));
    expect(onBack).toHaveBeenCalledTimes(1);

    enabled = true;
    uninstall();
    window.dispatchEvent(chord("[", { ctrlKey: true }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("prevents the browser default only when it owns the chord", () => {
    const uninstall = installNoteNavKeys({
      onBack: () => {},
      onForward: () => {},
    });
    const owned = chord("[", { ctrlKey: true, cancelable: true });
    window.dispatchEvent(owned);
    expect(owned.defaultPrevented).toBe(true);

    const foreign = chord("k", { ctrlKey: true, cancelable: true });
    window.dispatchEvent(foreign);
    expect(foreign.defaultPrevented).toBe(false);
    uninstall();
  });

  it("consumes the chord in the capture phase, before editor keymaps see it", () => {
    // CodeMirror's default keymap claims Mod-[ / Mod-] as outdent/indent at
    // the target; an event from .cm-content must reach neither.
    const onBack = vi.fn();
    const uninstall = installNoteNavKeys({ onBack, onForward: () => {} });
    const targetListener = vi.fn();
    document.body.addEventListener("keydown", targetListener);
    const event = chord("[", {
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(targetListener).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
    document.body.removeEventListener("keydown", targetListener);
    uninstall();
  });
});
