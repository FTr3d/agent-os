import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("creates, previews and persists a note", async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "Full note flow runs at desktop width",
  );
  const path = `Smoke-${Date.now()}.md`;

  await page.goto("/?surface=Notes");
  await expect(
    page.getByRole("region", { name: "Notes workspace" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "New note" }).first().click();
  await page.getByLabel("Note path").fill(path);
  await page.getByRole("button", { name: "Create note" }).click();

  const editor = page.getByLabel("Markdown editor");
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type("# Playwright smoke");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Hello from a real browser.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("✓ On disk")).toBeVisible();

  await page
    .getByRole("group", { name: "Note mode" })
    .getByRole("button", { name: "Preview" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Playwright smoke" }),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: path })).toBeVisible();
  await expect(page.getByLabel("Markdown editor")).toContainText(
    "Playwright smoke",
  );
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
  await expect(
    page
      .getByRole("button", { name: "Show file sidebar" })
      .or(page.getByRole("button", { name: "Hide file sidebar" })),
  ).toBeVisible();

  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    ),
  ).toEqual([]);
});
