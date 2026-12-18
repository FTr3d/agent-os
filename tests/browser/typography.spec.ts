import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";

/**
 * AGENTS.md "Type floor": 11px labels, 12px body, and body prose at 15–16px on
 * a 1.6–1.7 line height. `scripts/typography/check.mjs` reads the declarations;
 * this spec reads what Chromium computed, which is the only place the cascade
 * (an inherited `.cm-scroller`, a `1em` preview paragraph) becomes a number.
 * Selectors come from docs/Screens/Screens Map.md and the screen docs it indexes and are the stable anchor: tab row §1/§2.1,
 * editor body §2.3, chat thread §4.
 *
 * Expected values, from the stylesheets:
 * - rail tab labels 11.5px (`x-workspace.css`, `.panel-tabs .rail-tabs button`)
 * - note body text 15px (`NoteEditor.tsx` theme, `.cm-scroller` → `.cm-content`)
 * - note body prose 15px / 25.5px (`lineHeight: "1.7"` on the same rule)
 * - preview prose 16px / 27.2px (`note-preview.css`, 16px at 1.7)
 * - chat empty-state paragraph 14px (`chat.css`, `.chat-empty`)
 */

/** Computed values as numbers: `27.2px` is 27.2. */
const metrics = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      size: Number.parseFloat(style.fontSize),
      lineHeight: Number.parseFloat(style.lineHeight),
    };
  });

/**
 * `27.2px / 16px` is 1.7000000000000002 in IEEE 754. The 0.005 is float noise,
 * not a loosened bound: 1.75 (the editor's former value) still fails.
 */
const PROSE_RATIO_MAX = 1.7 + 0.005;

test("rail tab labels stay at or above the 11px floor", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell");
  await page.goto("/?surface=Notes");
  const tabs = page.locator(".panel-tabs .rail-tabs button");
  await expect(tabs.first()).toBeVisible();
  const sizes = await tabs.evaluateAll((elements) =>
    elements.map((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    ),
  );
  expect(sizes.length, "the tab row carries its labels").toBeGreaterThanOrEqual(
    2,
  );
  for (const size of sizes) {
    expect(
      size,
      "a rail tab label never drops below 11px",
    ).toBeGreaterThanOrEqual(11);
  }
});

test("note body text is at least 12px and its prose sits at 15–16px / 1.6–1.7", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop editor");
  await page.goto("/?surface=Notes");
  // New note opens immediately; typing gives the preview a paragraph to render.
  await page.getByRole("button", { name: "New note", exact: true }).click();
  await page.waitForURL(/\bpath=/);
  const editor = page.getByLabel("Markdown editor");
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type("The quick brown fox crosses the page.");
  // Preview renders the saved source, not the in-memory draft: wait for the
  // footer's saved clock the way tests/browser/smoke.spec.ts does.
  await expect(page.getByText(/^saved · \d\d:\d\d$/)).toBeVisible();

  const body = page.locator(".markdown-editor .cm-content");
  await expect(body).toBeVisible();
  const editorMetrics = await metrics(body);
  expect(
    editorMetrics.size,
    "note body text never drops below the 12px body floor",
  ).toBeGreaterThanOrEqual(12);
  expect(editorMetrics.size, "editor prose is 15–16px").toBeGreaterThanOrEqual(
    15,
  );
  expect(editorMetrics.size, "editor prose is 15–16px").toBeLessThanOrEqual(16);
  const editorRatio = editorMetrics.lineHeight / editorMetrics.size;
  expect(
    editorRatio,
    "editor prose line height is 1.6–1.7",
  ).toBeGreaterThanOrEqual(1.6);
  expect(
    editorRatio,
    "editor prose line height is 1.6–1.7",
  ).toBeLessThanOrEqual(PROSE_RATIO_MAX);

  await page.getByRole("button", { name: "Note actions" }).click();
  await page.getByRole("menuitem", { name: "Preview" }).click();
  const paragraph = page.locator(".note-preview.note-preview--rich p").first();
  await expect(paragraph).toContainText("The quick brown fox");
  const previewMetrics = await metrics(paragraph);
  expect(
    previewMetrics.size,
    "preview prose is 15–16px",
  ).toBeGreaterThanOrEqual(15);
  expect(previewMetrics.size, "preview prose is 15–16px").toBeLessThanOrEqual(
    16,
  );
  const previewRatio = previewMetrics.lineHeight / previewMetrics.size;
  expect(
    previewRatio,
    "preview prose line height is 1.6–1.7",
  ).toBeGreaterThanOrEqual(1.6);
  expect(
    previewRatio,
    "preview prose line height is 1.6–1.7",
  ).toBeLessThanOrEqual(PROSE_RATIO_MAX);
});

test("chat body text stays at or above the 12px body floor", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "desktop shell");
  await page.goto("/?surface=Chat");
  // The seeded app has no conversation, so the thread's own paragraph is the
  // empty state — a real body-text node, not a chrome label.
  const empty = page.locator(".chat-thread .chat-empty").first();
  await expect(empty).toBeVisible();
  const { size } = await metrics(empty);
  expect(size, "chat body text never drops below 12px").toBeGreaterThanOrEqual(
    12,
  );
});
