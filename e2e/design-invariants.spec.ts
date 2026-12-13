import { expect, test } from "@playwright/test";

/**
 * AGENTS.md "Shell and design invariants", made checkable at the rendered shell:
 * a 58px icon strip, one 260px rail, and a surface that is a page (edge to edge,
 * no border, no radius). Selectors come from docs/ui-map.md.
 */

const tracks = (value: string) =>
  value
    .split(" ")
    .filter(Boolean)
    .map((part) => Number.parseFloat(part));

const columns = (page: import("@playwright/test").Page) =>
  page
    .locator(".app-shell")
    .evaluate((element) => getComputedStyle(element).gridTemplateColumns);

test("keeps the 58px icon strip and one 260px rail", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  await expect(page.locator(".app-shell")).toBeVisible();
  expect(tracks(await columns(page)).slice(0, 2)).toEqual([58, 260]);
});

test("collapsing the rail keeps the strip and drops the 260px track", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  await page.getByRole("button", { name: "Collapse panel" }).click();
  await expect(page.locator(".app-shell")).toHaveClass(/panel-collapsed/);
  // the track animates over 160ms; the settled value is what the invariant names
  await expect
    .poll(async () => tracks(await columns(page)).slice(0, 2))
    .toEqual([58, 0]);
});

test("a surface is a page: no inset within its column, no border, no radius", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  const panel = page.locator('main[data-surface="Notes"] .surface-panel:not([hidden])');
  await expect(panel).toBeVisible();

  // The surface must not inset itself inside the content column. The column's
  // own padding is a separate decision: .content pads 32px desktop / 16px mobile,
  // which is why the panel does not reach the rail edge (see the PR notes).
  const fit = await panel.evaluate((element) => {
    const column = element.closest(".content") as HTMLElement;
    const style = getComputedStyle(column);
    const box = element.getBoundingClientRect();
    const outer = column.getBoundingClientRect();
    return {
      insetLeft: Math.round(box.left - (outer.left + Number.parseFloat(style.paddingLeft))),
      insetRight: Math.round(outer.right - Number.parseFloat(style.paddingRight) - box.right),
      border: getComputedStyle(element).borderTopWidth,
      radius: getComputedStyle(element).borderTopLeftRadius,
    };
  });
  expect(fit).toEqual({ insetLeft: 0, insetRight: 0, border: "0px", radius: "0px" });
});

test("the phone shell does not scroll sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone shell");
  await page.goto("/?surface=Notes");
  await expect(
    page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, "the page fits the phone viewport").toBeLessThanOrEqual(0);

  const panel = page.locator('main[data-surface="Notes"] .surface-panel:not([hidden])');
  await expect(panel).toBeVisible();
  const inset = await panel.evaluate((element) => {
    const column = element.closest(".content") as HTMLElement;
    const style = getComputedStyle(column);
    const box = element.getBoundingClientRect();
    const outer = column.getBoundingClientRect();
    return Math.round(box.left - (outer.left + Number.parseFloat(style.paddingLeft)));
  });
  expect(inset, "the surface starts at the column's content edge").toBe(0);
});
