import { expect, test } from "@playwright/test";

/**
 * Observation flow: create a note, write in it, let it save, reopen it — and
 * photograph each step. Run with `npm run drive -- notes [--phone]`, never in
 * the suite; `playwright.config.ts` ignores this directory.
 */
const OUT = process.env.DRIVE_OUT ?? "artifacts/drive/notes";

test("note: create, edit, save, reopen", async ({ page }) => {
  await page.goto("/?surface=Notes");
  // The phone shell drops the desktop's `Notes workspace` region and renders the
  // notes pane inline under the main navigation, so readiness differs by width.
  const isPhone = (page.viewportSize()?.width ?? 1400) <= 760;
  await expect(
    isPhone
      ? page.getByRole("navigation", { name: "Main navigation" })
      : page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();
  await page.screenshot({ path: `${OUT}/01-empty.png` });

  await page.getByRole("button", { name: "New note", exact: true }).click();
  await expect(page.getByText("Created on disk")).toBeVisible();
  await page.waitForURL(/\bpath=/);

  const editor = page.getByLabel("Markdown editor");
  await editor.click();
  await page.keyboard.type("# Drive\n\nWritten by a driver run.");

  // The editor saves itself; the footer clock is the visible proof it flushed.
  await expect(page.getByText(/^saved · \d\d:\d\d$/)).toBeVisible();
  await page.screenshot({ path: `${OUT}/02-edited.png` });

  await page.reload();
  await expect(page.getByLabel("Markdown editor")).toContainText(
    "Written by a driver run.",
  );
  await page.screenshot({ path: `${OUT}/03-reopened.png` });
});
