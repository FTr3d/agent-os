import { expect, test } from "@playwright/test";

/**
 * AGENTS.md "Shell and design invariants", made checkable at the rendered shell:
 * a 58px icon strip, one 260px rail, and a surface that is a page (edge to edge,
 * no border, no radius). Selectors come from docs/Screens/Screens Map.md and the screen docs it indexes.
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

test("keeps the 58px icon strip and one 260px rail", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  await expect(page.locator(".app-shell")).toBeVisible();
  expect(tracks(await columns(page)).slice(0, 2)).toEqual([58, 260]);
});

test("collapsing the rail keeps the strip and drops the 260px track", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  await page.getByRole("button", { name: "Collapse panel" }).click();
  await expect(page.locator(".app-shell")).toHaveClass(/panel-collapsed/);
  // the track animates over 160ms; the settled value is what the invariant names
  await expect
    .poll(async () => tracks(await columns(page)).slice(0, 2))
    .toEqual([58, 0]);
});

test("a surface is a page: edge to edge, no border, no radius", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  const panel = page.locator(
    'main[data-surface="Notes"] .surface-panel:not([hidden])',
  );
  await expect(panel).toBeVisible();

  const box = (await panel.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(box.x), "the panel starts where the rail ends").toBe(
    58 + 260,
  );
  expect(Math.round(box.width), "and fills the rest of the viewport").toBe(
    viewport.width - (58 + 260),
  );

  const frame = await panel.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopWidth, radius: style.borderTopLeftRadius };
  });
  expect(frame).toEqual({ border: "0px", radius: "0px" });
});

test("the rail does not scroll sideways at the 260px track", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell geometry");
  await page.goto("/?surface=Notes");
  const panel = page.locator(".shell-panel");
  await expect(panel).toBeVisible();
  const fit = await panel.evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(
    fit.scroll,
    "the 260px rail holds its rows without a horizontal scrollbar",
  ).toBeLessThanOrEqual(fit.client + 1);
});

test("the phone shell does not scroll sideways", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone shell");
  await page.goto("/?surface=Notes");
  await expect(
    page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();

  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow, "the page fits the phone viewport").toBeLessThanOrEqual(0);

  const panel = page.locator(
    'main[data-surface="Notes"] .surface-panel:not([hidden])',
  );
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(Math.round(box.x), "the surface starts at the viewport edge").toBe(0);
  expect(Math.round(box.width), "and fills the phone viewport").toBe(
    page.viewportSize()!.width,
  );
});
