import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Drives the app-shell notes UI (`src/components/workspace/XWorkspace.tsx` and friends).
 *
 * Two facts about this shell shape the specs below:
 * - Note creation is immediate: the files list footer's `New note` row makes
 *   an auto-named `Untitled.md` (then `Untitled 2.md`, …) and opens it. No
 *   path dialog exists any more, so no prompt can pick the note's path; the
 *   real note path is read from the URL the app publishes for the open page.
 * - The editor saves itself: a 600 ms trailing debounce writes through
 *   `PUT /api/file` carrying the revision its read returned, and the editor
 *   footer reports `saving…` then `saved · HH:MM`. The persistence assertions
 *   below wait for that indicator and then read the bytes back through the
 *   same file API, so they stay end-to-end through real UI reopens.
 */

function notePathFromUrl(page: { url: () => string }): string {
  const path = new URL(page.url()).searchParams.get("path");
  expect(path, "the open note's address appears in the page URL").toBeTruthy();
  return path as string;
}

test("creates, previews and persists a note", async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Full note flow runs at desktop width",
  );

  await page.goto("/?surface=Notes");
  await expect(
    page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();

  // One click creates an auto-named note and opens its page — no path form.
  await page.getByRole("button", { name: "New note", exact: true }).click();
  await expect(page.getByText("Created on disk")).toBeVisible();

  // The opened note page publishes its workspace-relative path in the URL.
  await page.waitForURL(/\bpath=/);
  const notePath = notePathFromUrl(page);

  const editor = page.getByLabel("Markdown editor");
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type("# Playwright smoke");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hello from a real browser.");

  // Save: the editor writes itself. Wait for the footer's saved clock — the
  // visible proof the debounce flushed — then read the bytes back through the
  // same file API the app used.
  await expect(page.getByText(/^saved · \d\d:\d\d$/)).toBeVisible();
  const saved = await page.evaluate(
    async (path) =>
      fetch("/api/file?path=" + encodeURIComponent(path), {
        headers: { Accept: "application/json" },
      }).then((response) => {
        if (!response.ok) throw new Error("read failed: " + response.status);
        return response.json();
      }),
    notePath,
  );
  expect(saved.content).toBe(
    "# Playwright smoke\n\nHello from a real browser.",
  );

  // The note's preview renders the same document as a Markdown page.
  await page.getByRole("button", { name: "Note actions" }).click();
  await page.getByRole("menuitem", { name: "Preview" }).click();
  await expect(
    page.getByRole("heading", { name: "Playwright smoke" }),
  ).toBeVisible();
  await expect(page.getByText("Hello from a real browser.")).toBeVisible();

  // Reload: the app re-opens the addressed note page, and the editor shows
  // the saved bytes rather than an in-memory draft.
  await page.reload();
  const reopened = page.getByLabel("Markdown editor");
  await expect(reopened).toBeVisible();
  await expect(reopened).toContainText("Playwright smoke");
  await expect(page.getByRole("heading", { name: notePath })).toBeVisible();
});

test("renders the notes surface at phone width", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "Phone-width smoke");
  await page.goto("/?surface=Notes");
  await expect(
    page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  // The phone shell has no sidebar toggle: the files list is an inline pane
  // with its own create row, still labelled "New note".
  await expect(
    page.getByRole("button", { name: "New note", exact: true }),
  ).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    ),
  ).toEqual([]);
});
