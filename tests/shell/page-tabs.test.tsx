// @vitest-environment jsdom
/**
 * The universal strip component (task 2): one tab per open page, the active
 * tab marked, the per-tab × (named `Close <title>`) revealed by hover or
 * keyboard focus, the trailing + (named `New tab`) after the last tab, and
 * activation by click or keyboard. The strip's own styles live in
 * x-workspace.css (text-forward: 13px title, --text + accent underline for
 * the active tab, one hairline under the strip, no pills, no wrap).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import PageTabs from "../../src/components/tabs/PageTabs";
import {
  initialTabState,
  openOrFocus,
  type PageRef,
} from "../../src/components/tabs/tabState";

const note = (path: string): PageRef => ({ kind: "note", path });

/** Build tabs through the model so ids and titles are the real ones. */
function tabsWith(...paths: string[]) {
  let state = initialTabState();
  for (const path of paths) state = openOrFocus(state, note(path));
  return state;
}

afterEach(() => {
  cleanup();
});

describe("PageTabs", () => {
  it("renders one text tab per open page and marks the active one", () => {
    const { activeId, tabs } = tabsWith("Alpha.md", "Folder/Beta.md");
    render(
      <PageTabs
        tabs={tabs}
        activeId={activeId}
        onClickTab={() => {}}
        onCloseTab={() => {}}
        onNewTab={() => {}}
      />,
    );

    const list = screen.getByRole("tablist", { name: "Open pages" });
    expect(list).toBeTruthy();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Alpha.md",
      "Beta.md",
    ]);
    expect(
      screen
        .getByRole("tab", { name: "Beta.md" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      screen
        .getByRole("tab", { name: "Alpha.md" })
        .getAttribute("aria-selected"),
    ).toBe("false");
  });

  it("renders the empty strip with only its trailing +", () => {
    const { tabs } = initialTabState();
    render(
      <PageTabs
        tabs={tabs}
        activeId={null}
        onClickTab={() => {}}
        onCloseTab={() => {}}
        onNewTab={() => {}}
      />,
    );
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "New tab" })).toBeTruthy();
  });

  it("routes clicks: activate, close without activating, and the +", async () => {
    const user = userEvent.setup();
    const { activeId, tabs } = tabsWith("Alpha.md", "Beta.md");
    const onClickTab = vi.fn();
    const onCloseTab = vi.fn();
    const onNewTab = vi.fn();
    render(
      <PageTabs
        tabs={tabs}
        activeId={activeId}
        onClickTab={onClickTab}
        onCloseTab={onCloseTab}
        onNewTab={onNewTab}
      />,
    );

    // The close control carries the tab's title and lives inside the tab
    // body — but it is not rendered until the tab is hovered or holds focus.
    expect(screen.queryByRole("button", { name: "Close Alpha.md" })).toBeNull();
    fireEvent.mouseEnter(screen.getByRole("tab", { name: "Alpha.md" }));
    await user.click(screen.getByRole("button", { name: "Close Alpha.md" }));
    expect(onCloseTab).toHaveBeenCalledTimes(1);
    expect(onCloseTab).toHaveBeenCalledWith(tabs[0].id);
    expect(onClickTab).toHaveBeenCalledTimes(0); // closing never activates

    await user.click(screen.getByRole("tab", { name: "Alpha.md" }));
    expect(onClickTab).toHaveBeenCalledWith(tabs[0].id);
    expect(onClickTab).toHaveBeenCalledTimes(1);

    // Leaving the tab hides it again; keyboard focus reveals it instead.
    fireEvent.mouseLeave(screen.getByRole("tab", { name: "Alpha.md" }));
    fireEvent.blur(screen.getByRole("tab", { name: "Alpha.md" }));
    expect(screen.queryByRole("button", { name: "Close Alpha.md" })).toBeNull();
    fireEvent.focus(screen.getByRole("tab", { name: "Alpha.md" }));
    await user.click(screen.getByRole("button", { name: "Close Alpha.md" }));
    expect(onCloseTab).toHaveBeenCalledTimes(2);

    // The + sits after the last tab, not inside one.
    const plus = screen.getByRole("button", { name: "New tab" });
    expect(
      screen
        .getByRole("tab", { name: "Beta.md" })
        .compareDocumentPosition(plus) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(plus);
    expect(onNewTab).toHaveBeenCalledTimes(1);
  });

  it("activates by keyboard: Enter and Space, like a real tab", async () => {
    const user = userEvent.setup();
    const { activeId, tabs } = tabsWith("Alpha.md", "Beta.md");
    const onClickTab = vi.fn();
    render(
      <PageTabs
        tabs={tabs}
        activeId={activeId}
        onClickTab={onClickTab}
        onCloseTab={() => {}}
        onNewTab={() => {}}
      />,
    );
    const tab = screen.getByRole("tab", { name: "Alpha.md" });
    tab.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClickTab).toHaveBeenCalledTimes(2);
    expect(onClickTab).toHaveBeenCalledWith(tabs[0].id);
  });

  it("survives five tabs: every page renders in order and the + follows the last", async () => {
    const user = userEvent.setup();
    const { activeId, tabs } = tabsWith(
      "Alpha.md",
      "Beta.md",
      "Gamma.md",
      "Delta.md",
      "A very long note name that must ellipsize instead of wrapping.md",
    );
    const onNewTab = vi.fn();
    render(
      <PageTabs
        tabs={tabs}
        activeId={activeId}
        onClickTab={() => {}}
        onCloseTab={() => {}}
        onNewTab={onNewTab}
      />,
    );

    const rendered = screen.getAllByRole("tab");
    expect(rendered).toHaveLength(5);
    expect(rendered.map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "Alpha.md",
      "Beta.md",
      "Gamma.md",
      "Delta.md",
      "A very long note name that must ellipsize instead of wrapping.md",
    ]);

    // The + is the strip's last element and stays clickable — the row scrolls
    // instead of wrapping (overflow-x handles five or fifty).
    const plus = screen.getByRole("button", { name: "New tab" });
    expect(
      rendered[4].compareDocumentPosition(plus) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(plus);
    expect(onNewTab).toHaveBeenCalledTimes(1);

    // Only the active tab is marked — the model focuses the latest open.
    const selected = rendered.filter(
      (tab) => tab.getAttribute("aria-selected") === "true",
    );
    expect(selected).toHaveLength(1);
    expect(selected[0].getAttribute("aria-label")).toBe(
      "A very long note name that must ellipsize instead of wrapping.md",
    );
  });
});
