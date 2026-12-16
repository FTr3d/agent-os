import { expect, test } from "@playwright/test";

/**
 * Month week-row geometry (calendar plan Task 3, fix round finding 1). The
 * shipped nested-grid bug laid weeks side by side; this spec mounts the real
 * stylesheet in a real browser and asserts rendered bounding boxes: the
 * second week row begins below the first, and both weeks' first cells share
 * one column's left edge. Desktop only — the 390px read stays in Task 12's
 * pixel pass.
 */
test("month weeks stack as rows with aligned first cells", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Desktop month geometry");

  await page.goto("/?surface=Kanban&view=calendar");
  await expect(page.getByTestId("calendar-view")).toBeVisible();

  // The month grid only renders once the workspace holds an event, so seed
  // one through the same API the surface reads (idempotent across reuses of
  // the dev data dir).
  await page.evaluate(async () => {
    const json = async (input: string, init?: RequestInit) => {
      const response = await fetch(input, init);
      if (!response.ok) throw new Error(input + " failed: " + response.status);
      return response.json();
    };
    const calendars = (await json("/api/calendars")) as Array<{
      id: string;
      name: string;
    }>;
    let calendar = calendars.find((entry) => entry.name === "Layout probe");
    if (!calendar) {
      calendar = (await json("/api/calendars", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Layout probe" }),
      })) as { id: string; name: string };
    }
    const base = new Date();
    const day = new Date(
      base.getFullYear(),
      base.getMonth(),
      base.getDate() + 2,
      10,
    );
    const events = (await json("/api/events")) as Array<{ title: string }>;
    if (!events.some((event) => event.title === "Geometry probe")) {
      await json("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          calendar_id: calendar.id,
          title: "Geometry probe",
          starts_at: day.toISOString(),
          ends_at: new Date(day.getTime() + 3_600_000).toISOString(),
        }),
      });
    }
  });

  await page.reload();
  await expect(page.getByTestId("calendar-view")).toBeVisible();
  // The month layout is the calendar default; pin the state we measure.
  await expect(page.getByRole("button", { name: "Month" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator(".calendar-month")).toBeVisible();

  const metrics = await page.evaluate(() => {
    const rows = [...document.querySelectorAll(".calendar-month-row")];
    if (rows.length !== 6)
      throw new Error("expected 6 month rows, got " + rows.length);
    const rowTop = (row: Element) =>
      (row as HTMLElement).getBoundingClientRect().top;
    const firstCellLeft = (row: Element) =>
      (
        row.querySelector(".calendar-day") as HTMLElement
      ).getBoundingClientRect().left;
    return {
      firstTop: rowTop(rows[0]),
      secondTop: rowTop(rows[1]),
      firstLeft: firstCellLeft(rows[0]),
      secondLeft: firstCellLeft(rows[1]),
    };
  });
  // Week 2 begins below week 1 — the shipped defect placed it beside it at
  // the same y.
  expect(metrics.secondTop).toBeGreaterThan(metrics.firstTop + 100);
  // Both weeks' first cells open the same column edge.
  expect(metrics.secondLeft).toBeCloseTo(metrics.firstLeft, 0);
});
