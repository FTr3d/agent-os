// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { seedReviewedDemoPolicy } from "./policy-fixture";
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});
test("demo UI labels storage honestly and supports Today, X, Kanban and simulated Work without API", async () => {
  vi.stubEnv("VITE_DATA_MODE", "demo");
  const fetch = vi.fn().mockRejectedValue(new Error("Network forbidden"));
  vi.stubGlobal("fetch", fetch);
  seedReviewedDemoPolicy(localStorage);
  const { default: App } = await import("../src/App");
  const user = userEvent.setup(),
    view = render(<App />);
  const [workButton] = await screen.findAllByRole("button", {
    name: /Open Work ↗/,
  });
  // The strip's DEMO badge is the persistent honesty marker for the build.
  expect(
    document.querySelector(
      ".shell-strip [title='Demo · browser-only sample data']",
    ),
  ).toBeTruthy();
  await user.click(workButton);
  await user.click(screen.getByRole("button", { name: "Run simulated Work" }));
  await screen.findByText("Simulated output — no agent ran.");
  await user.click(screen.getByRole("button", { name: "Kanban" }));
  await screen.findByText("Explore the sample workspace");
  await user.click(screen.getByRole("button", { name: "Projects" }));
  await screen.findByRole("heading", { name: "Get oriented in Agent OS" });
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(
    await screen.findByRole("button", { name: "Notes/Welcome.md" }),
  );
  const editor = await screen.findByLabelText("Markdown editor");
  await user.clear(editor);
  await user.type(editor, "Browser-only edit");
  await user.click(screen.getByRole("button", { name: "Save note" }));
  await screen.findByText("Saved in browser");
  expect(screen.queryByText(/on disk|local disk|FILESYSTEM/)).toBeNull();
  view.unmount();
  render(<App />);
  await user.click(await screen.findByRole("button", { name: "Notes" }));
  await user.click(
    await screen.findByRole("button", { name: "Notes/Welcome.md" }),
  );
  expect(fetch).not.toHaveBeenCalled();
});
