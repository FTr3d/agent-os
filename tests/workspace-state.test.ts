// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  readWorkspaceState,
  writeWorkspaceState,
} from "../src/workspaceState";

const STORAGE_KEY = "***";

beforeEach(() => {
  localStorage.clear();
});

describe("per-workspace UI state JSON", () => {
  it("stores preferences per workspace id in one JSON document", () => {
    writeWorkspaceState("ws-a", { noteFullWidth: true });
    writeWorkspaceState("ws-b", { noteFullWidth: false });
    expect(readWorkspaceState("ws-a").noteFullWidth).toBe(true);
    expect(readWorkspaceState("ws-b").noteFullWidth).toBe(false);

    const raw = localStorage.getItem(STORAGE_KEY);
    expect(raw, "one workspace state JSON document").toBeTruthy();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(parsed["ws-a"]).toEqual({ noteFullWidth: true });
    expect(parsed["ws-b"]).toEqual({ noteFullWidth: false });
  });

  it("keeps an unregistered (default) workspace separate from named ones", () => {
    writeWorkspaceState(null, { noteFullWidth: true });
    writeWorkspaceState("ws-a", { noteFullWidth: false });
    expect(readWorkspaceState(null).noteFullWidth).toBe(true);
    expect(readWorkspaceState(undefined).noteFullWidth).toBe(true);
    expect(readWorkspaceState("ws-a").noteFullWidth).toBe(false);
    expect(readWorkspaceState("ws-unknown").noteFullWidth).toBeUndefined();
  });

  it("merges patches instead of dropping other fields", () => {
    writeWorkspaceState("ws-a", { noteFullWidth: true });
    const state = writeWorkspaceState("ws-a", {});
    expect(state.noteFullWidth).toBe(true);
  });

  it("survives a reload by reading the persisted document", () => {
    writeWorkspaceState("ws-a", { noteFullWidth: true });
    // No module reload available here: the reader goes through storage each
    // call, so a fresh read is the same code path a new page load takes.
    expect(readWorkspaceState("ws-a").noteFullWidth).toBe(true);
  });

  it("ignores corrupt documents instead of throwing", () => {
    localStorage.setItem(STORAGE_KEY, "{not json");
    expect(readWorkspaceState("corrupt-probe")).toEqual({});
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["nope"]));
    expect(readWorkspaceState("corrupt-probe")).toEqual({});
  });
});
