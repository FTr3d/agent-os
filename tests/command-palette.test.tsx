// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { workspace, files } = vi.hoisted(() => ({
  workspace: vi.fn(),
  files: vi.fn(),
}));

vi.mock("../src/api", () => ({
  api: { workspace, files },
  isDemo: false,
}));

import { fuzzyScore } from "../src/lib/fuzzy";
import {
  CommandPalette,
  installPaletteShortcuts,
  resetPaletteSession,
  type PaletteItem,
} from "../src/components/CommandPalette";
import {
  registerShellCommand,
  resetShellCommands,
} from "../src/navigation";

function noteFile(path: string) {
  return {
    path,
    kind: "text" as const,
    revision: "rev",
    size: 10,
    mediaType: "text/markdown",
  };
}

beforeEach(() => {
  resetPaletteSession();
  resetShellCommands();
  workspace.mockResolvedValue({
    id: "ws1",
    name: "Vault",
    root: "/vault",
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
  });
  files.mockResolvedValue([
    noteFile("axb.md"),
    noteFile("zzz.md"),
    noteFile("ab.md"),
    { path: "src/notes.ts", kind: "text", revision: "rev", size: 5, mediaType: "text/plain" },
    { path: "assets/logo.png", kind: "binary", revision: "rev", size: 5, mediaType: "image/png" },
  ]);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("fuzzyScore", () => {
  test("subsequence match: \"scf\" matches \"Save current file\" and beats \"Scale\"", () => {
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
      <CommandPalette open mode="commands" onClose={() => {}} onPick={onPick} />,
    );
    await screen.findByRole("option", { name: "New note" });
    expect(screen.getByRole("option", { name: "Open daily note" })).toBeTruthy();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox");
    await user.click(input);
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenCalledWith({
      kind: "command",
      command: expect.objectContaining({ id: "notes.new" }),
    });
  });

  test("a \">\" prefix switches the listing to actions", async () => {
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
});

describe("installPaletteShortcuts", () => {
  test("Ctrl/Cmd+K opens commands and Ctrl/Cmd+O opens notes", () => {
    const open = vi.fn();
    const stop = installPaletteShortcuts(open);
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "o", metaKey: true, cancelable: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "j", ctrlKey: true, cancelable: true }),
    );
    expect(open).toHaveBeenNthCalledWith(1, "commands");
    expect(open).toHaveBeenNthCalledWith(2, "notes");
    expect(open).toHaveBeenCalledTimes(2);
    stop();
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, cancelable: true }),
    );
    expect(open).toHaveBeenCalledTimes(2);
  });
});
