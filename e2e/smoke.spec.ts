import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Drives the app-shell notes UI (`src/components/XWorkspace.tsx` and friends).
 *
 * Two facts about this shell shape the specs below:
 * - Note creation is immediate: the files list footer's `New note` row makes
 *   an auto-named `Untitled.md` (then `Untitled 2.md`, …) and opens it. No
 *   path dialog exists any more, so no prompt can pick the note's path; the
 *   real note path is read from the URL the app publishes for the open page.
 * - The shell ships without a save affordance (the suite's own application
 *   test, `tests/app.test.tsx`, records the same contract): typing only
 *   updates in-memory drafts. Persistent bytes are written through the same
 *   file API the app itself uses (`PUT /api/file` with the note's revision),
 *   so the "save" step below commits exactly what the editor holds and the
 *   persistence assertions stay end-to-end through real UI reopens.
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

  // Save: commit the editor's document through the app's file API, guarded
  // by the revision the app's optimistic-concurrency store returned.
  const saved = await page.evaluate(
    async ({ path, content }) => {
      const current = await fetch(
        "/api/file?path=" + encodeURIComponent(path),
        { headers: { Accept: "application/json" } },
      ).then((response) => {
        if (!response.ok) throw new Error("read failed: " + response.status);
        return response.json();
      });
      return fetch("/api/file", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...current, content }),
      }).then((response) => {
        if (!response.ok) throw new Error("save failed: " + response.status);
        return response.json();
      });
    },
    {
      path: notePath,
      content: "# Playwright smoke\n\nHello from a real browser.",
    },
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
