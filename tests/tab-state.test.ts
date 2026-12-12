/**
 * The tab model (task 1): open-or-focus, close with the neighbour rule,
 * plain activate/reorder/retitle, the unresolvable drop, and rename
 * reconciliation — all pure, no DOM.
 */
import { describe, expect, it } from "vitest";
import {
  activate,
  closeTab,
  dropUnresolvable,
  followRename,
  initialTabState,
  isPageRef,
  openOrFocus,
  pageRefKey,
  pageRefTitle,
  reorder,
  retitle,
  tabReducer,
  type PageRef,
  type TabState,
} from "../src/components/tabs/tabState";

/** Build a state by opening refs in order; returns the final state. */
function opened(...refs: PageRef[]): TabState {
  let state = initialTabState();
  for (const ref of refs) state = openOrFocus(state, ref);
  return state;
}

const note = (path: string): PageRef => ({ kind: "note", path });
const surface = (name: "Notes" | "Projects" | "Kanban" | "Chat"): PageRef => ({
  kind: "surface",
  surface: name,
});
const session = (id: string): PageRef => ({ kind: "session", id });

describe("openOrFocus", () => {
  it("opens a new tab at the end and focuses it", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    expect(state.tabs.map((tab) => tab.title)).toEqual(["Alpha.md", "Beta.md"]);
    expect(state.activeId).toBe(state.tabs[1].id);
  });

  it("focuses the existing tab instead of opening a duplicate", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const again = openOrFocus(state, note("Alpha.md"));
    expect(again.tabs).toEqual(state.tabs);
    expect(again.activeId).toBe(state.tabs[0].id);

    // Re-focusing the already active tab is a no-op that returns the state.
    expect(openOrFocus(again, note("Alpha.md"))).toBe(again);
  });

  it("never produces two tabs for the same reference, across kinds", () => {
    const state = opened(note("Alpha.md"), surface("Chat"), session("s-1"));
    const refilled = openOrFocus(
      openOrFocus(
        openOrFocus(state, note("Alpha.md")),
        surface("Chat"),
      ),
      session("s-1"),
    );
    expect(refilled.tabs).toHaveLength(3);
    expect(refilled.activeId).toBe(state.tabs[2].id);
    expect(pageRefKey(note("Alpha.md"))).toBe("note:Alpha.md");
  });

  it("derives the title from the reference unless told otherwise", () => {
    expect(pageRefTitle(note("Folder/Alpha.md"))).toBe("Alpha.md");
    expect(pageRefTitle(surface("Kanban"))).toBe("Kanban");
    // The notes home is a surface page like the others: the notes list's own
    // page, launched by the strip's Notes icon.
    expect(pageRefTitle(surface("Notes"))).toBe("Notes");
    // A session has no local title; a caller that loads one retitles later.
    expect(pageRefTitle(session("s-1"))).toBe("Chat session");
    const created = openOrFocus(initialTabState(), note("Daily/A.md"), "Today");
    expect(created.tabs[0].title).toBe("Today");
  });

  it("rejects invalid references and returns the state unchanged", () => {
    const state = opened(note("Alpha.md"));
    expect(openOrFocus(state, { kind: "note", path: "" })).toBe(state);
    expect(
      openOrFocus(state, { kind: "session" } as unknown as PageRef),
    ).toBe(state);
    expect(isPageRef({ kind: "note", path: "a.md" })).toBe(true);
    // The notes home joined the surface pages (the strip's Notes icon opens
    // the notes list's own page).
    expect(isPageRef({ kind: "surface", surface: "Notes" })).toBe(true);
    expect(isPageRef({ kind: "surface", surface: "Chat" })).toBe(true);
    expect(isPageRef({ kind: "session", id: "s-1" })).toBe(true);
    expect(isPageRef({})).toBe(false);
    expect(isPageRef(null)).toBe(false);
  });
});

describe("closeTab", () => {
  it("closes a background tab without moving the focus", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const next = closeTab(state, state.tabs[0].id);
    expect(next.tabs.map((tab) => tab.title)).toEqual(["Beta.md"]);
    expect(next.activeId).toBe(state.tabs[1].id);
  });

  it("closing the active tab activates its right neighbour", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"), note("Gamma.md"));
    const next = closeTab(state, state.tabs[1].id);
    expect(next.activeId).toBe(state.tabs[2].id);
    expect(next.tabs.map((tab) => tab.title)).toEqual(["Alpha.md", "Gamma.md"]);
  });

  it("closing the right-most active tab falls back to the left neighbour", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const next = closeTab(state, state.tabs[1].id);
    expect(next.activeId).toBe(state.tabs[0].id);
  });

  it("closing the last tab empties the workspace", () => {
    const state = opened(note("Alpha.md"));
    const next = closeTab(state, state.tabs[0].id);
    expect(next.tabs).toEqual([]);
    expect(next.activeId).toBeNull();
    expect(next).toEqual(initialTabState());
  });

  it("an unknown tab id is a no-op", () => {
    const state = opened(note("Alpha.md"));
    expect(closeTab(state, "nope")).toBe(state);
  });
});

describe("activate and reorder", () => {
  it("activates an existing tab and ignores unknown or current ids", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const back = activate(state, state.tabs[0].id);
    expect(back.activeId).toBe(state.tabs[0].id);
    expect(activate(back, "missing")).toBe(back);
    expect(activate(back, back.activeId ?? "")).toBe(back);
  });

  it("reorder moves a tab by index and keeps the focus by id", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"), note("Gamma.md"));
    const moved = reorder(state, 2, 0);
    expect(moved.tabs.map((tab) => tab.title)).toEqual([
      "Gamma.md",
      "Alpha.md",
      "Beta.md",
    ]);
    expect(moved.activeId).toBe(state.activeId);
    // Moving the active tab must not change which page is focused.
    const focused = state.tabs[1].id;
    const movedActive = reorder(activate(state, focused), 0, 2);
    expect(movedActive.activeId).toBe(focused);
    expect(movedActive.tabs[0].id).toBe(focused);
  });

  it("reorder refuses degenerate or out-of-range moves", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    expect(reorder(state, 1, 1)).toBe(state);
    expect(reorder(state, 0, 2)).toBe(state);
    expect(reorder(state, -1, 0)).toBe(state);
    expect(reorder(state, 0.5, 1)).toBe(state);
  });
});

describe("retitle", () => {
  it("updates a single tab's title in place", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const next = retitle(state, state.tabs[0].id, "New head");
    expect(next.tabs[0].title).toBe("New head");
    expect(next.tabs[1].title).toBe("Beta.md");
  });

  it("an unknown id or unchanged title is a no-op", () => {
    const state = opened(note("Alpha.md"));
    expect(retitle(state, "nope", "x")).toBe(state);
    expect(retitle(state, state.tabs[0].id, "Alpha.md")).toBe(state);
  });
});

describe("dropUnresolvable", () => {
  it("drops the listed tabs and keeps the focus when it survives", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"), note("Gamma.md"));
    const next = dropUnresolvable(state, [state.tabs[1].id]);
    expect(next.tabs.map((tab) => tab.title)).toEqual(["Alpha.md", "Gamma.md"]);
    expect(next.activeId).toBe(state.activeId);
  });

  it("dropping the active tab follows the neighbour rule", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"), note("Gamma.md"));
    // Make each dropped tab the active one, like a strip close would.
    const middle = dropUnresolvable(activate(state, state.tabs[1].id), [
      state.tabs[1].id,
    ]);
    expect(middle.activeId).toBe(state.tabs[2].id);
    const first = dropUnresolvable(activate(state, state.tabs[0].id), [
      state.tabs[0].id,
    ]);
    expect(first.activeId).toBe(state.tabs[1].id);
  });

  it("dropping every tab empties the workspace", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    const next = dropUnresolvable(state, state.tabs.map((tab) => tab.id));
    expect(next.tabs).toEqual([]);
    expect(next.activeId).toBeNull();
  });

  it("an empty or unmatched list is a no-op", () => {
    const state = opened(note("Alpha.md"));
    expect(dropUnresolvable(state, [])).toBe(state);
    expect(dropUnresolvable(state, ["nope"])).toBe(state);
  });
});

describe("followRename (retitle on rename)", () => {
  it("rewrites ref AND title of every tab showing the moved path", () => {
    // `openOrFocus` can never build two tabs of one reference, so a hand-made
    // historical state (an import path that pre-dated dedupe) stands in for
    // the every-matching-tab sweep.
    const state: TabState = {
      tabs: [
        { id: "tab-1", ref: note("Alpha.md"), title: "Alpha.md" },
        { id: "tab-2", ref: note("Beta.md"), title: "Beta.md" },
        { id: "tab-3", ref: surface("Chat"), title: "Chat" },
        { id: "tab-4", ref: note("Alpha.md"), title: "Alpha.md" },
      ],
      activeId: "tab-4",
    };
    const next = followRename(state, "Alpha.md", "Renamed.md");
    expect(next.tabs.map((tab) => tab.title)).toEqual([
      "Renamed.md",
      "Beta.md",
      "Chat",
      "Renamed.md",
    ]);
    expect(
      next.tabs.map(
        (tab) => (tab.ref.kind === "note" ? tab.ref.path : null),
      ),
    ).toEqual(["Renamed.md", "Beta.md", null, "Renamed.md"]);
    expect(next.activeId).toBe("tab-4");
  });

  it("leaves other kinds and other paths alone", () => {
    const state = opened(note("Alpha.md"), surface("Chat"), session("s-1"));
    const next = followRename(state, "Beta.md", "Moved.md");
    expect(next.tabs.map((tab) => tab.title)).toEqual([
      "Alpha.md",
      "Chat",
      "Chat session",
    ]);
  });

  it("a rename matching nothing (or to itself) is a no-op", () => {
    const state = opened(note("Alpha.md"));
    expect(followRename(state, "Gamma.md", "Delta.md")).toBe(state);
    expect(followRename(state, "Alpha.md", "Alpha.md")).toBe(state);
  });
});

describe("tabReducer", () => {
  it("routes every action to the same rules and resets", () => {
    const state = opened(note("Alpha.md"), note("Beta.md"));
    expect(tabReducer(state, { type: "activate", id: state.tabs[0].id })).toEqual(
      activate(state, state.tabs[0].id),
    );
    const fresh = tabReducer(initialTabState(), {
      type: "openOrFocus",
      ref: note("A.md"),
    });
    expect(fresh.tabs.map((tab) => tab.title)).toEqual(["A.md"]);
    expect(fresh.activeId).toBe(fresh.tabs[0].id);
    const reset = tabReducer(state, { type: "reset" });
    expect(reset).toEqual(initialTabState());
    expect(tabReducer(reset, { type: "reorder", from: 0, to: 1 })).toEqual(reset);
  });
});
