// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { getBacklinks } = vi.hoisted(() => ({ getBacklinks: vi.fn() }));

vi.mock("../src/api", () => ({
  api: { getBacklinks },
  isDemo: false,
}));

import BacklinksPane from "../src/components/notes/BacklinksPane";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

/** Two linked hits and one unlinked hit, per the Task 9 brief. */
const linked = [
  { source: "Notes/Alpha.md", line: 2, context: "See [[Beta]] for the plan." },
  {
    source: "Notes/Gamma.md",
    line: 5,
    context: "Related: the Beta.md target.",
  },
];
const unlinked = [
  {
    source: "Notes/Delta.md",
    line: 9,
    context: "Beta came up again in the review.",
  },
];

describe("BacklinksPane", () => {
  test("renders the linked and unlinked sections with the match highlighted in each context", async () => {
    getBacklinks.mockResolvedValue({ linked, unlinked });
    const { container } = render(
      <BacklinksPane path="Notes/Beta.md" onOpenNote={() => {}} />,
    );
    expect(getBacklinks).toHaveBeenCalledWith("Notes/Beta.md");
    expect(
      await screen.findByRole("heading", { name: "Linked mentions" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Unlinked mentions" }),
    ).toBeTruthy();
    // Every hit shows its context with the matched name wrapped for highlight.
    const highlights = container.querySelectorAll(".backlinks-highlight");
    expect(highlights.length).toBe(3);
    expect(
      Array.from(highlights, (node) => node.textContent),
    ).toEqual(["Beta", "Beta", "Beta"]);
    const firstHit = screen.getByRole("button", {
      name: "Open Notes/Alpha.md, line 2",
    });
    expect(firstHit.textContent).toContain("See [[Beta]] for the plan.");
  });

  test("clicking a hit opens the source note", async () => {
    getBacklinks.mockResolvedValue({ linked, unlinked });
    const onOpenNote = vi.fn();
    render(<BacklinksPane path="Notes/Beta.md" onOpenNote={onOpenNote} />);
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", {
        name: "Open Notes/Alpha.md, line 2",
      }),
    );
    expect(onOpenNote).toHaveBeenCalledWith("Notes/Alpha.md");
    await user.click(
      screen.getByRole("button", { name: "Open Notes/Delta.md, line 9" }),
    );
    expect(onOpenNote).toHaveBeenCalledWith("Notes/Delta.md");
  });

  test("the rail icon shows the total mention count as a badge", async () => {
    getBacklinks.mockResolvedValue({ linked, unlinked });
    render(<BacklinksPane path="Notes/Beta.md" onOpenNote={() => {}} />);
    const badge = await screen.findByTestId("backlinks-count");
    expect(badge.textContent).toBe("3");
  });

  test("shows the empty state when nothing mentions the note", async () => {
    getBacklinks.mockResolvedValue({ linked: [], unlinked: [] });
    render(<BacklinksPane path="Notes/Quiet.md" onOpenNote={() => {}} />);
    expect(await screen.findByText("No mentions yet")).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Linked mentions" }),
    ).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Unlinked mentions" }),
    ).toBeNull();
  });

  test("refetches when the active path changes", async () => {
    getBacklinks.mockResolvedValue({ linked, unlinked });
    const { rerender } = render(
      <BacklinksPane path="Notes/Beta.md" onOpenNote={() => {}} />,
    );
    await screen.findByRole("heading", { name: "Linked mentions" });
    rerender(<BacklinksPane path="Notes/Other.md" onOpenNote={() => {}} />);
    await waitFor(() =>
      expect(getBacklinks).toHaveBeenLastCalledWith("Notes/Other.md"),
    );
  });
});
