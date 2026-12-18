import { expect, test } from "@playwright/test";

/**
 * Observation flow: photograph the Notes, Kanban and Chat surfaces, so a change can be looked at
 * without clicking through the app by hand. Run with
 * `npm run drive -- shell [--phone]`, never in the suite.
 *
 * The region label is also the assertion: a surface that stops rendering its
 * workspace region fails here rather than producing a plausible screenshot.
 */
const OUT = process.env.DRIVE_OUT ?? "artifacts/drive/shell";

const SURFACES = ["Notes", "Kanban", "Chat"];

test("shell: Notes, Kanban and Chat render", async ({ page }) => {
  for (const [index, surface] of SURFACES.entries()) {
    await page.goto(`/?surface=${surface}`);
    await expect(
      (page.viewportSize()?.width ?? 1400) <= 760
        ? page.getByRole("navigation", { name: "Main navigation" })
        : page.getByRole("region", { name: `${surface} workspace` }),
    ).toBeVisible();
    await page.screenshot({
      path: `${OUT}/${String(index + 1).padStart(2, "0")}-${surface.toLowerCase()}.png`,
    });
  }
});
