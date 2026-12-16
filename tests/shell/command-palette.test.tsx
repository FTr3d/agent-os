// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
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

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const {
  workspace,
  files,
  authStatus,
  tasks,
  entries,
  proposals,
  sources,
  daily,
  create,
} = vi.hoisted(() => ({
  workspace: vi.fn(),
  files: vi.fn(),
  authStatus: vi.fn(),
  tasks: vi.fn(),
  entries: vi.fn(),
  proposals: vi.fn(),
  sources: vi.fn(),
  daily: vi.fn(),
  create: vi.fn(),
}));

vi.mock("../../src/client/api", () => {
  class ApiError extends Error {
    status: number;
    data?: unknown;
    constructor(status: number, message: string, data?: unknown) {
      super(message);
      this.status = status;
      this.data = data;
    }
  }
  return {
    api: {
      workspace,
      files,
      authStatus,
      tasks,
      entries,
      proposals,
      sources,
      daily,
      create,
    },
    isDemo: false,
    ApiError,
  };
});

import { fuzzyScore } from "../../src/lib/fuzzy";
import {
  CommandPalette,
  installPaletteShortcuts,
  resetPaletteSession,
  type PaletteItem,
} from "../../src/components/shell/CommandPalette";
import {
  registerShellCommand,
  resetShellCommands,
} from "../../src/app/navigation";
import App, { toggleNotesPreview } from "../../src/App";

function noteFile(path: string) {
  return {
    path,
    kind: "text" as const,
    revision: "rev",
    size: 10,
    mediaType: "text/markdown",
  };
}

/** The Notes toolbar note-mode control contract (owned by XWorkspace). */
function mountNotesToolbar(): HTMLDivElement {
  const toolbar = document.createElement("div");
  toolbar.innerHTML =
    '<div role="group" aria-label="Note mode">' +
    '<button aria-pressed="true">Edit</button>' +
    '<button aria-pressed="false">Preview</button>' +
    '<button aria-pressed="false">History</button>' +
    "</div>";
  // Mirror the real segmented control: pressing Edit/Preview moves the
  // aria-pressed state exactly as XWorkspace's toolbar does.
  const buttons = Array.from(toolbar.querySelectorAll("button"));
  const press = (target: HTMLButtonElement) => {
    buttons[0].setAttribute("aria-pressed", String(target === buttons[0]));
    buttons[1].setAttribute("aria-pressed", String(target === buttons[1]));
  };
  buttons[0].addEventListener("click", () => press(buttons[0]));
  buttons[1].addEventListener("click", () => press(buttons[1]));
  document.body.appendChild(toolbar);
  return toolbar;
}

beforeEach(() => {
  resetPaletteSession();
  resetShellCommands();
  window.history.replaceState({}, "", "/");
  // The tab set persists across boots now; each test boots from a clean store.
  localStorage.clear();
  workspace.mockResolvedValue({
    id: "ws1",
    name: "Vault",
    root: "/vault",
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
    dailyPath: "Daily/2026-12-08.md",
  });
  files.mockResolvedValue([
    noteFile("axb.md"),
    noteFile("zzz.md"),
    noteFile("ab.md"),
    {
      path: "src/notes.ts",
      kind: "text",
      revision: "rev",
      size: 5,
      mediaType: "text/plain",
    },
    {
      path: "assets/logo.png",
      kind: "binary",
      revision: "rev",
      size: 5,
      mediaType: "image/png",
    },
  ]);
  authStatus.mockResolvedValue({
    required: false,
    authenticated: true,
    user: null,
  });
  tasks.mockResolvedValue([]);
  entries.mockResolvedValue([]);
  proposals.mockResolvedValue([]);
  sources.mockResolvedValue([]);
  daily.mockResolvedValue({
    path: "Daily/2026-12-08.md",
    content: "",
    revision: "rev",
  });
  create.mockResolvedValue({
    path: "Untitled.md",
    content: "",
    revision: "rev",
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("fuzzyScore", () => {
  test('subsequence match: "scf" matches "Save current file" and beats "Scale"', () => {
    const better = fuzzyScore("scf", "Save current file");
    const worse = fuzzyScore("scf", "Scale");
    expect(better).not.toBeNull();
    expect(worse).toBeNull();
    expect(better!).toBeGreaterThan(worse ?? -Infinity);
  });

  test("contiguous matches beat gapped matches", () => {
    const contiguous = fuzzyScore("ab", "ab.md");
    const gapped = fuzzyScore("ab", "axb.md");
    expect(contiguous).not.toBeNull();
    expect(gapped).not.toBeNull();
    expect(contiguous!).toBeGreaterThan(gapped!);
  });

  test("no subsequence yields null; matching is case-insensitive", () => {
    expect(fuzzyScore("xyz", "abc")).toBeNull();
    expect(fuzzyScore("SCF", "save CURRENT file")).not.toBeNull();
  });
});

describe("CommandPalette", () => {
  test("renders notes in score order from the workspace file listing", async () => {
    render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={() => {}} />,
    );
    await waitFor(() => expect(files).toHaveBeenCalledWith("ws1"));
    await screen.findByRole("option", { name: "zzz.md" });
    const input = screen.getByRole("textbox");
    await userEvent.type(input, "ab");
    const labels = screen
      .getAllByRole("option")
      .map((option) => option.getAttribute("aria-label"));
    // Score order: contiguous "ab.md" first, gapped "axb.md" second, and
    // non-matching notes (zzz.md, src/notes.ts, assets/logo.png) are gone.
    expect(labels).toEqual(["ab.md", "axb.md"]);
  });

  test("Enter calls onPick with the top hit", async () => {
    const onPick = vi.fn();
    render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={onPick} />,
    );
    await screen.findByRole("option", { name: "zzz.md" });
    const user = userEvent.setup();
    const input = screen.getByRole("textbox");
    await user.click(input);
    await user.type(input, "ab");
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith({ kind: "note", path: "ab.md" });
  });

  test("Esc closes; ArrowDown moves the active option and Enter picks it", async () => {
    const onClose = vi.fn();
    const onPick = vi.fn();
    render(
      <CommandPalette open mode="notes" onClose={onClose} onPick={onPick} />,
    );
    await screen.findByRole("option", { name: "zzz.md" });
    const user = userEvent.setup();
    const input = screen.getByRole("textbox");
    await user.click(input);
    await user.keyboard("{ArrowDown}");
    const options = screen.getAllByRole("option");
    expect(options[1].getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith({ kind: "note", path: "axb.md" });
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  test("commands mode lists registered commands and picks one", async () => {
    const run = vi.fn();
    registerShellCommand({
      id: "notes.new",
      title: "New note",
      hint: "Notes",
      run,
    });
    registerShellCommand({ id: "notes.daily", title: "Open daily note", run });
    const onPick = vi.fn();
    render(
      <CommandPalette
        open
        mode="commands"
        onClose={() => {}}
        onPick={onPick}
      />,
    );
    await screen.findByRole("option", { name: "New note" });
    expect(
      screen.getByRole("option", { name: "Open daily note" }),
    ).toBeTruthy();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox");
    await user.click(input);
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith({
      kind: "command",
      command: expect.objectContaining({ id: "notes.new" }),
    });
  });

  test('a ">" prefix switches the listing to actions', async () => {
    registerShellCommand({ id: "notes.new", title: "New note", run: vi.fn() });
    render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={() => {}} />,
    );
    await screen.findByRole("option", { name: "zzz.md" });
    const input = screen.getByRole("textbox");
    await userEvent.type(input, ">new");
    expect(screen.getByRole("option", { name: "New note" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "ab.md" })).toBeNull();
  });

  test("recents first on an empty query, session state only", async () => {
    files.mockResolvedValue([noteFile("b.md"), noteFile("a.md")]);
    const onPick = vi.fn();
    const first = render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={onPick} />,
    );
    await screen.findByRole("option", { name: "b.md" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onPick).toHaveBeenCalledWith({ kind: "note", path: "b.md" });
    first.unmount();
    render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={() => {}} />,
    );
    await screen.findByRole("option", { name: "a.md" });
    const labels = screen
      .getAllByRole("option")
      .map((option) => option.getAttribute("aria-label"));
    expect(labels).toEqual(["b.md", "a.md"]);
  });

  test("arrow navigation scrolls the active option into view", async () => {
    render(
      <CommandPalette open mode="notes" onClose={() => {}} onPick={() => {}} />,
    );
    await screen.findByRole("option", { name: "zzz.md" });
    const spy = vi.spyOn(Element.prototype, "scrollIntoView");
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{ArrowDown}");
    expect(spy).toHaveBeenCalledWith({ block: "nearest" });
    const target = spy.mock.instances[0] as Element;
    expect(target.getAttribute("role")).toBe("option");
  });

  test("failed reopen clears stale options and Enter emits nothing", async () => {
    const onPick = vi.fn();
    function Harness() {
      const [open, setOpen] = React.useState(true);
      return (
        <div>
          <button onClick={() => setOpen(true)}>Reopen the palette</button>
          <CommandPalette
            open={open}
            mode="notes"
            onClose={() => setOpen(false)}
            onPick={onPick}
          />
        </div>
      );
    }
    render(<Harness />);
    await screen.findByRole("option", { name: "zzz.md" });
    const user = userEvent.setup();

    // Close, then reopen onto a listing that fails: the stale rows from the
    // earlier successful fetch must be gone and nothing pickable.
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Note switcher" }),
      ).toBeNull(),
    );
    files.mockRejectedValue(new Error("listing down"));
    await user.click(
      screen.getByRole("button", { name: "Reopen the palette" }),
    );
    await screen.findByText("listing down");
    expect(screen.queryByRole("option")).toBeNull();
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{Enter}");
    expect(onPick).not.toHaveBeenCalled();

    // A reopen still in flight shows no stale options either.
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Note switcher" }),
      ).toBeNull(),
    );
    files.mockReturnValue(new Promise(() => {}));
    await user.click(
      screen.getByRole("button", { name: "Reopen the palette" }),
    );
    await screen.findByText("Loading notes…");
    expect(screen.queryByRole("option")).toBeNull();
    await user.click(screen.getByRole("textbox"));
    await user.keyboard("{Enter}");
    expect(onPick).not.toHaveBeenCalled();
  });

  test("contains focus while open and restores it to the opener on close", async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button onClick={() => setOpen(true)}>Open the palette</button>
          <button>Outside control</button>
          <CommandPalette
            open={open}
            mode="notes"
            onClose={() => setOpen(false)}
            onPick={() => {}}
          />
        </div>
      );
    }
    render(<Harness />);
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Open the palette" });
    await user.click(opener);
    const input = await screen.findByRole("textbox");
    await waitFor(() => expect(document.activeElement).toBe(input));
    // Tab is contained by the modal while the palette is open.
    await user.tab();
    await user.tab();
    const dialog = screen.getByRole("dialog", { name: "Note switcher" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Note switcher" }),
      ).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });
});

describe("installPaletteShortcuts", () => {
  test("Ctrl/Cmd+K opens commands and Ctrl/Cmd+O opens notes", () => {
    const open = vi.fn();
    const stop = installPaletteShortcuts(open);
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "k",
        ctrlKey: true,
        cancelable: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "o",
        metaKey: true,
        cancelable: true,
      }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "j",
        ctrlKey: true,
        cancelable: true,
      }),
    );
    expect(open).toHaveBeenNthCalledWith(1, "commands");
    expect(open).toHaveBeenNthCalledWith(2, "notes");
    expect(open).toHaveBeenCalledTimes(2);
    stop();
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "k",
        ctrlKey: true,
        cancelable: true,
      }),
    );
    expect(open).toHaveBeenCalledTimes(2);
  });

  test("a closed gate swallows nothing: no preventDefault and no open", () => {
    const open = vi.fn();
    const gated = installPaletteShortcuts(open, () => false);
    const blocked = new KeyboardEvent("keydown", {
      key: "o",
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(false);
    expect(open).not.toHaveBeenCalled();
    gated();
    const stop = installPaletteShortcuts(open, () => true);
    const allowed = new KeyboardEvent("keydown", {
      key: "o",
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(allowed);
    expect(allowed.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith("notes");
    stop();
  });
});

describe("App palette wiring", () => {
  /** Strip navigation only: the Notes tab also lives in the panel header now. */
  const findStripNotes = () =>
    waitFor(() => {
      const strip = document.querySelector(".shell-strip");
      if (!strip) throw new Error("shell strip not mounted yet");
      return within(strip as HTMLElement).getByRole("button", {
        name: "Notes",
      });
    });

  test("registers the Notes commands and Toggle preview runs through the palette", async () => {
    const toolbar = mountNotesToolbar();
    try {
      render(<App />);
      await findStripNotes();
      const user = userEvent.setup();
      await user.keyboard("{Control>}k{/Control}");
      const dialog = await screen.findByRole("dialog", {
        name: "Command palette",
      });
      expect(
        await within(dialog).findByRole("option", { name: "Open daily note" }),
      ).toBeTruthy();
      expect(
        within(dialog).getByRole("option", { name: "New note" }),
      ).toBeTruthy();
      expect(
        within(dialog).getByRole("option", { name: "Toggle preview" }),
      ).toBeTruthy();
      await user.type(within(dialog).getByRole("textbox"), "toggle");
      await user.keyboard("{Enter}");
      const buttons = toolbar.querySelectorAll("button");
      await waitFor(() =>
        expect(buttons[1].getAttribute("aria-pressed")).toBe("true"),
      );
    } finally {
      toolbar.remove();
    }
  });

  test("gate-closed + Cmd+O is not swallowed and no palette opens", async () => {
    authStatus.mockResolvedValue({
      required: true,
      authenticated: false,
      user: null,
    });
    render(<App />);
    await screen.findByLabelText("Password");
    const event = new KeyboardEvent("keydown", {
      key: "o",
      metaKey: true,
      cancelable: true,
      bubbles: true,
    });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(screen.queryByRole("dialog", { name: "Note switcher" })).toBeNull();
    expect(
      screen.queryByRole("dialog", { name: "Command palette" }),
    ).toBeNull();
  });

  test("toggleNotesPreview flips the note-mode control both ways", () => {
    // No toolbar mounted: the command is a safe no-op.
    toggleNotesPreview();
    const toolbar = mountNotesToolbar();
    try {
      const buttons = toolbar.querySelectorAll("button");
      toggleNotesPreview();
      expect(buttons[1].getAttribute("aria-pressed")).toBe("true");
      expect(buttons[0].getAttribute("aria-pressed")).toBe("false");
      toggleNotesPreview();
      expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
      expect(buttons[1].getAttribute("aria-pressed")).toBe("false");
    } finally {
      toolbar.remove();
    }
  });

  test("agent-os-auth-required clears the palette state", async () => {
    render(<App />);
    await findStripNotes();
    const user = userEvent.setup();
    await user.keyboard("{Control>}o{/Control}");
    await screen.findByRole("dialog", { name: "Note switcher" });
    act(() => {
      window.dispatchEvent(new Event("agent-os-auth-required"));
    });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Note switcher" }),
      ).toBeNull(),
    );
  });

  test("a surface confirmation blocks the palette, and the palette can still close itself", async () => {
    render(<App />);
    await findStripNotes();
    // Stand in for a surface-owned confirmation (Review reject, Notes trash):
    // the gate reads the DOM, so a modal it did not create must suppress ⌘K.
    const surfaceDialog = document.createElement("div");
    surfaceDialog.setAttribute("role", "alertdialog");
    surfaceDialog.setAttribute("aria-label", "Reject this proposal?");
    document.body.append(surfaceDialog);

    const blocked = new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      cancelable: true,
      bubbles: true,
    });
    act(() => {
      window.dispatchEvent(blocked);
    });
    // The strike is not swallowed: the browser keeps its own key handling.
    expect(blocked.defaultPrevented).toBe(false);
    expect(
      screen.queryByRole("dialog", { name: "Command palette" }),
    ).toBeNull();

    surfaceDialog.remove();
    // With no modal up the palette opens, and Escape closes it again.
    const user = userEvent.setup();
    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByLabelText("Palette search");
    expect(input).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByLabelText("Palette search")).toBeNull(),
    );
  });
});

// Type-level check that the pick union stays discriminated.
const _pickShape: PaletteItem = { kind: "note", path: "x.md" };
void _pickShape;
