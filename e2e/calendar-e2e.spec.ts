import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

/**
 * Task 12 acceptance: the calendar surface driven end-to-end in a real
 * browser, through the HUMAN hand paths. Nothing a person could do in the
 * UI is pre-provisioned through an API call in this flow:
 *
 * - the writable local calendar the event editor needs is created through
 *   the empty state's "New calendar" affordance (skipped only when an
 *   earlier run on the same data directory already left one — the
 *   affordance itself disappears once a writable calendar exists);
 * - a task's FIRST due date is set through the board card's "Set due…"
 *   editor (a native date input over `POST /api/tasks/:id/due`, the same
 *   revision-checked route the deadline editor saves to), and the deadline
 *   editor then opens on the generated row and moves it;
 * - the event is created from a day cell, keyboard-opened by focus+Enter,
 *   and the swap dialog's Escape path keeps the draft.
 *
 * Fixtures are date-stable: the ICS is generated relative to the run's
 * reference date (today) — a weekly series the current month's grid always
 * shows — and the created event/task carry unique per-run titles, so no
 * stale-name shortcut ever skips a creation step. The test deletes the
 * event it created at the end; the task stays because the server has no
 * task-delete route (recorded in the Task 12 report). The mobile project
 * seeds its OWN task/due through the API as documented fixture setup — the
 * phone pass proves layout and axe coverage and never claims the create or
 * first-due hand path; the desktop flow owns that.
 *
 * Keyboard (desktop): Tab into the Kanban switch, Enter switches, an event
 * chip opens the editor from focus, Escape dismisses the swap dialog and
 * keeps the draft, and the saved-views panel is reached and driven by
 * keyboard — Tab to the "Search events" input, type a query, assert the
 * filtered empty state, clear, assert recovery. Zero console/page errors
 * and an axe serious/critical gate close the desktop flow. The mobile axe
 * gates run on the Month, Day and List states explicitly.
 */

const RUN_ID = Date.now().toString(36);
const EVENT_TITLE = `Acceptance sync ${RUN_ID}`;
const TASK_TITLE = `Acceptance report ${RUN_ID}`;
/** The phone pass owns its fixture so the two projects never race one task. */
const MOBILE_TASK_TITLE = `Mobile acceptance ${RUN_ID}`;
/** The import refreshes an existing snapshot of this name (idempotent). */
const FEED_NAME = "Team feed (acceptance)";

type TaskRow = {
  id: string;
  title: string;
  dueAt: string | null;
  dueAllDay: boolean | null;
  revision: number;
};

type EventRow = {
  id: string;
  title: string;
  revision: number;
};

function dayKey(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/** `YYYYMMDDTHHMMSSZ` at the given UTC hour. */
function icsUtc(day: Date, hour: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}` +
    `T${pad(hour)}0000Z`
  );
}

/**
 * The ICS fixture, generated for THIS run: a weekly series anchored on
 * today (the current month's grid always carries at least one chip of it)
 * and an all-day event on the reference day itself. Nothing here expires
 * with the wall clock, and re-importing refreshes the snapshot in place.
 */
function buildIcs(reference: Date): string {
  const day = icsUtc(reference, 0).slice(0, 8);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Task 12 acceptance//Team feed//EN",
    "BEGIN:VEVENT",
    "UID:team-weekly@t12.example",
    "DTSTAMP:20261213T120000Z",
    `DTSTART:${icsUtc(reference, 10)}`,
    `DTEND:${icsUtc(reference, 11)}`,
    "RRULE:FREQ=WEEKLY;COUNT=6",
    "SUMMARY:Team sync",
    "LOCATION:Room 2",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:team-offsite@t12.example",
    "DTSTAMP:20261213T120000Z",
    `DTSTART;VALUE=DATE:${day}`,
    `DTEND;VALUE=DATE:${day}`,
    "SUMMARY:Planning offsite",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return lines.join("\r\n");
}

/** Watch console errors and uncaught page failures for the whole test. */
function watchConsole(page: Page): () => string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push("pageerror: " + error.message));
  page.on("console", (message) => {
    if (message.type() === "error")
      problems.push("console.error: " + message.text());
  });
  return () => problems;
}

/** Fetch through the page, so the request rides the app's own origin. */
async function apiGet<T>(page: Page, path: string): Promise<T> {
  return page.evaluate(async (p) => {
    const response = await fetch("/api" + p);
    if (!response.ok) throw new Error(p + " failed: " + response.status);
    return (await response.json()) as unknown;
  }, path) as Promise<T>;
}

/**
 * Fixture setup for the MOBILE pass only (documented deviation): a bare
 * task row plus its due through the same route the deadline editor saves
 * to. The desktop flow owns the human hand path for both.
 */
async function seedMobileFixture(
  page: Page,
  title: string,
  dueKey: string,
): Promise<void> {
  await page.evaluate(
    async ([titleArg, key]) => {
      const rows = (await (await fetch("/api/tasks")).json()) as Array<TaskRow>;
      let task = rows.find((row) => row.title === titleArg);
      if (!task) {
        const created = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: titleArg, brief: "Phone fixture." }),
        });
        if (!created.ok) throw new Error("task seed failed: " + created.status);
        task = (await created.json()) as TaskRow;
      }
      if (task.dueAt === key && task.dueAllDay !== false) return;
      const response = await fetch("/api/tasks/" + task.id + "/due", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueAt: key,
          dueAllDay: true,
          revision: task.revision,
        }),
      });
      if (!response.ok) throw new Error("due seed failed: " + response.status);
    },
    [title, dueKey],
  );
}

/**
 * Fixture hygiene for THIS test's namespaces (run-scoped titles make every
 * fixture identifiable): crashed or superseded earlier runs can leave
 * deadline rows and events behind, which would fold the fresh assertions'
 * chips into a month cell's "+N more". Clearing them at the start makes the
 * next run self-healing; only `Acceptance `-prefix fixtures are touched,
 * never product data. (The server has no task-delete route, so leftover
 * task ROWS stay; their generated calendar rows go.)
 */
async function tidyAcceptanceFixtures(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const events = (await (
      await fetch("/api/events")
    ).json()) as Array<EventRow>;
    for (const event of events) {
      if (!event.title.startsWith("Acceptance sync ")) continue;
      await fetch("/api/events/" + event.id, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: event.revision }),
      });
    }
    const tasks = (await (await fetch("/api/tasks")).json()) as Array<TaskRow>;
    for (const task of tasks) {
      if (!task.title.startsWith("Acceptance report ")) continue;
      if (task.dueAt === null) continue;
      await fetch("/api/tasks/" + task.id + "/due", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueAt: null,
          dueAllDay: false,
          revision: task.revision,
        }),
      });
    }
  });
}

/**
 * Fixture hygiene for the MOBILE pass namespace, same contract as above.
 */
async function tidyMobileFixtureDues(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const tasks = (await (await fetch("/api/tasks")).json()) as Array<TaskRow>;
    for (const task of tasks) {
      if (!task.title.startsWith("Mobile acceptance ")) continue;
      if (task.dueAt === null) continue;
      await fetch("/api/tasks/" + task.id + "/due", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueAt: null,
          dueAllDay: false,
          revision: task.revision,
        }),
      });
    }
  });
}

/** One axe gate: serious and critical violations must be absent. */
async function expectAxeClean(page: Page): Promise<void> {
  const axe = await new AxeBuilder({ page }).analyze();
  expect(
    axe.violations.filter(
      (violation) =>
        violation.impact === "critical" || violation.impact === "serious",
    ),
  ).toEqual([]);
}

/**
 * Keyboard reachability: walk Tab from the currently focused element until
 * `isTarget` says the target has focus. Bounded, so a broken focus path
 * fails the walk with its step budget instead of hanging.
 */
async function keyboardWalkTo(
  page: Page,
  isTarget: (walker: Page) => Promise<boolean>,
  label: string,
  limit = 60,
): Promise<void> {
  for (let step = 0; step < limit; step++) {
    if (await isTarget(page)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(
    `keyboard walk stopped after ${limit} tabs without reaching ${label}`,
  );
}

test.describe("calendar acceptance (desktop)", () => {
  test("the full human flow: new calendar, import, create, first due, move, keyboard", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Full flow runs at desktop width; the phone pass has its own project",
    );
    const problems = watchConsole(page);
    const reference = new Date();
    const dueFrom = new Date(
      reference.getFullYear(),
      reference.getMonth(),
      reference.getDate() + 3,
    );
    const dueTo = new Date(
      reference.getFullYear(),
      reference.getMonth(),
      reference.getDate() + 5,
    );
    const fromKey = dayKey(dueFrom);
    const toKey = dayKey(dueTo);

    // Deep link: the URL lands the Kanban surface straight on the calendar.
    await page.goto("/?surface=Kanban&view=calendar");
    await expect(page.getByTestId("calendar-view")).toBeVisible();
    // View-switch buttons live in their group: byRole names substring-match,
    // and the empty state's "Import a calendar" would otherwise collide.
    const viewSwitch = page.getByRole("group", { name: "Kanban view" });
    await expect(
      viewSwitch.getByRole("button", { name: "Calendar" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page
        .getByRole("group", { name: "Calendar layout" })
        .getByRole("button", { name: "Month" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.waitForLoadState("networkidle");
    // Fixture hygiene first: crashed earlier runs must not leave deadline
    // rows that fold this run's chips into a month cell's "+N more".
    await tidyAcceptanceFixtures(page);

    // ---------- import FIRST, exactly as a person meets the surface ----------
    // A supported first action (import) must never strand event creation:
    // imports are read-only snapshots, so the writable-calendar affordance
    // stays reachable in the calendar toolbar after the import lands. On a
    // pristine workspace the empty state offers the same affordance before
    // the import (presence asserted; the toolbar copy carries the click so
    // the import-first ordering is the exercised path).
    if (await page.getByTestId("calendar-empty").count()) {
      await expect(page.getByTestId("calendar-empty")).toBeVisible();
      await expect(page.getByTestId("calendar-new-calendar")).toBeEnabled();
    }
    await page.getByTestId("calendar-import-toggle").click();
    const panel = page.getByTestId("import-calendar");
    await expect(panel).toBeVisible();
    await panel.locator('[data-testid="import-file"]').setInputFiles({
      name: "team-feed.ics",
      mimeType: "text/calendar",
      buffer: Buffer.from(buildIcs(reference), "utf8"),
    });
    await expect(
      panel.locator('[data-testid="import-name"]').getAttribute("placeholder"),
    ).resolves.toBe("team-feed");
    await panel.locator('[data-testid="import-name"]').fill(FEED_NAME);
    await panel.locator('[data-testid="import-submit"]').click();
    await expect(panel.locator('[data-testid="import-result"]')).toContainText(
      "is ready and read-only.",
    );
    const imported = panel.locator('[data-testid="imported-calendars"]');
    await expect(imported).toContainText(FEED_NAME);
    await expect(imported).toContainText("RO");
    await panel.locator('[data-testid="import-cancel"]').click();
    await expect(panel).toHaveCount(0);

    // ---------- then provision the writable destination ----------
    // The renderer branch is active now (events exist), so the toolbar's
    // New calendar is the only writable-calendar control — exactly the
    // import-first dead-end the review called; clicking it provisions the
    // destination and the refetch takes the affordance off the surface.
    const newCalendar = page.getByTestId("calendar-new-calendar-toolbar");
    if (await newCalendar.count()) {
      await expect(newCalendar).toBeEnabled();
      await newCalendar.click();
      await expect(
        page.locator(
          '[data-testid="calendar-loading"], [data-testid="calendar-new-calendar-toolbar"]',
        ),
      ).toHaveCount(0, { timeout: 15_000 });
    }
    // Terminal provisioning check (no silent bypass): NO writable-calendar
    // affordance may remain anywhere — the workspace holds a writable
    // destination, so the next Create an event cannot strand.
    await expect(page.getByTestId("calendar-new-calendar-toolbar")).toHaveCount(
      0,
      { timeout: 15_000 },
    );
    if (await page.getByTestId("calendar-empty").count()) {
      await expect(page.getByTestId("calendar-new-calendar")).toHaveCount(0, {
        timeout: 15_000,
      });
    }

    // ---------- create an event from a day cell ----------
    // Created on EVERY run — the run-scoped title means no stale-name skip —
    // and deleted again at the end of the test.
    await page
      .locator(`.calendar-day[aria-label="${toKey}"] .calendar-plus`)
      .click();
    const createdEditor = page.getByTestId("event-editor");
    await expect(createdEditor).toBeVisible();
    await expect(createdEditor).toHaveAttribute("aria-label", "New event");
    await page.getByTestId("event-editor-title").fill(EVENT_TITLE);
    await expect(page.getByTestId("event-editor-save")).toBeEnabled();
    await page.getByTestId("event-editor-save").click();
    await expect(page.getByTestId("event-editor")).toHaveCount(0);
    await expect(
      page
        .locator(`.calendar-day[aria-label="${toKey}"]`)
        .locator(".calendar-chip", { hasText: EVENT_TITLE }),
    ).toBeVisible();

    // ---------- create a task on the board ----------
    await viewSwitch.getByRole("button", { name: "Board" }).click();
    await expect(page.getByRole("button", { name: "New task" })).toBeVisible();
    await page.getByRole("button", { name: "New task", exact: true }).click();
    await page.locator('input[data-slot="input"]').first().fill(TASK_TITLE);
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page.locator(".task-form")).toHaveCount(0);
    await expect(
      page.locator(".kanban-row-title", { hasText: TASK_TITLE }),
    ).toBeVisible();

    // ---------- the first due, through the board card's own editor ----------
    const testRow = page
      .locator(".kanban-row", { hasText: TASK_TITLE })
      .first();
    // The card's action row is hover/focus-revealed; focusing the card's
    // title (as a keyboard user arriving on the row would) reveals it.
    await testRow.locator(".kanban-row-title").focus();
    await testRow.getByTestId("task-set-due").click();
    const duePanel = page.getByTestId("task-due");
    await expect(duePanel).toBeVisible();
    await expect(duePanel.locator('[data-testid="task-due-task"]')).toHaveText(
      TASK_TITLE,
    );
    await expect(
      duePanel.locator('[data-testid="task-due-all-day"]'),
    ).toBeChecked();
    await duePanel.locator('[data-testid="task-due-input"]').fill(fromKey);

    // ---------- N1 regression: a pending save locks the whole panel ----------
    // The due write is held in flight; while it is, the input, the all-day
    // toggle and Cancel are all disabled — nothing a person edits during the
    // request can be silently discarded by its completion.
    let releaseDue!: () => void;
    const dueRequestHeld = new Promise<void>(
      (resolve) => (releaseDue = resolve),
    );
    await page.route("**/api/tasks/*/due", async (route) => {
      await dueRequestHeld;
      await route.continue();
    });
    await duePanel.locator('[data-testid="task-due-save"]').click();
    await expect(
      duePanel.locator('[data-testid="task-due-input"]'),
    ).toBeDisabled();
    await expect(
      duePanel.locator('[data-testid="task-due-all-day"]'),
    ).toBeDisabled();
    await expect(
      duePanel.locator('[data-testid="task-due-cancel"]'),
    ).toBeDisabled();
    // the submitted value is the one kept, never a mid-flight overwrite
    await expect(
      duePanel.locator('[data-testid="task-due-input"]'),
    ).toHaveValue(fromKey);
    releaseDue();
    await expect(duePanel).toHaveCount(0, { timeout: 15_000 });
    await page.unroute("**/api/tasks/*/due");
    // The write went through the due route: the surface's task list carries
    // the fresh row, and the generated calendar row follows.
    const tasks = await apiGet<TaskRow[]>(page, "/tasks");
    expect(tasks.find((task) => task.title === TASK_TITLE)?.dueAt).toBe(
      fromKey,
    );

    // ---------- move the deadline through its row editor ----------
    await page.goto("/?surface=Kanban&view=calendar");
    await expect(page.getByTestId("calendar-view")).toBeVisible();
    const deadlineChip = page
      .locator(`.calendar-day[aria-label="${fromKey}"]`)
      .locator(".calendar-chip", { hasText: TASK_TITLE });
    await expect(deadlineChip).toBeVisible();
    // a deadline-kind row opens the due editor, not the event editor
    await deadlineChip.scrollIntoViewIfNeeded();
    await deadlineChip.click();
    const badge = page.getByTestId("deadline-badge");
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAttribute("aria-label", "Deadline");
    await expect(
      badge.locator('[data-testid="deadline-task-title"]'),
    ).toHaveText(TASK_TITLE);
    await expect(
      badge.locator('[data-testid="deadline-all-day"]'),
    ).toBeChecked();
    await expect(badge.locator('[data-testid="deadline-due"]')).toHaveValue(
      fromKey,
    );
    await badge.locator('[data-testid="deadline-due"]').fill(toKey);
    await badge.locator('[data-testid="deadline-save"]').click();
    // the row moves with the due date; the panel survives the refetch
    await expect(
      page
        .locator(`.calendar-day[aria-label="${toKey}"]`)
        .locator(".calendar-chip", { hasText: TASK_TITLE }),
    ).toBeVisible();
    await expect(
      page
        .locator(`.calendar-day[aria-label="${fromKey}"]`)
        .locator(".calendar-chip", { hasText: TASK_TITLE }),
    ).toHaveCount(0);
    const afterMove = await apiGet<TaskRow[]>(page, "/tasks");
    expect(afterMove.find((task) => task.title === TASK_TITLE)?.dueAt).toBe(
      toKey,
    );
    await badge.locator('[data-testid="deadline-cancel"]').click();
    await expect(badge).toHaveCount(0);

    // ---------- view switch: URL token + pressed states ----------
    await viewSwitch.getByRole("button", { name: "List" }).click();
    await expect(page).toHaveURL(/view=list/);
    await expect(
      page.locator(".task-list-row", { hasText: TASK_TITLE }),
    ).toContainText(`Due ${toKey}`);
    await viewSwitch.getByRole("button", { name: "Board" }).click();
    await expect(page).toHaveURL(/view=board/);
    await expect(
      page.locator(".kanban-row-title", { hasText: TASK_TITLE }),
    ).toBeVisible();
    await expect(
      viewSwitch.getByRole("button", { name: "Calendar" }),
    ).toHaveAttribute("aria-pressed", "false");

    // ---------- keyboard: Tab into the switch, Enter switches ----------
    await viewSwitch.getByRole("button", { name: "Board" }).focus();
    await page.keyboard.press("Tab"); // Board -> Calendar
    const onCalendar = await viewSwitch.evaluate(
      () => (document.activeElement as HTMLElement).textContent,
    );
    expect(onCalendar).toBe("Calendar");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/view=calendar/);
    await expect(
      viewSwitch.getByRole("button", { name: "Calendar" }),
    ).toHaveAttribute("aria-pressed", "true");

    // ---------- keyboard: focus + Enter opens an event; Escape keeps the draft ----------
    const syncChip = page
      .locator(`.calendar-day[aria-label="${toKey}"]`)
      .locator(".calendar-chip", { hasText: EVENT_TITLE });
    await syncChip.focus();
    await page.keyboard.press("Enter");
    const editor = page.getByTestId("event-editor");
    await expect(editor).toBeVisible();
    await expect(editor).toHaveAttribute("aria-label", "Edit event");
    await page.getByTestId("event-editor-title").fill(EVENT_TITLE + " v2");
    // selecting another event while the draft is dirty asks first
    await page
      .locator(".calendar-chip", { hasText: "Team sync" })
      .first()
      .click();
    const confirm = page.locator(".confirm-dialog");
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("Discard the unsaved event draft?");
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(editor).toBeVisible();
    await expect(page.getByTestId("event-editor-title")).toHaveValue(
      EVENT_TITLE + " v2",
    );
    await page.getByTestId("event-editor-cancel").click();
    await expect(editor).toHaveCount(0);

    // ---------- keyboard: reach Saved views and Search events ----------
    const savedViewsToggle = page
      .getByRole("button", { name: "Saved views" })
      .first();
    await savedViewsToggle.focus();
    await page.keyboard.press("Enter");
    const builder = page.getByTestId("view-builder");
    await expect(builder).toBeVisible();
    await keyboardWalkTo(
      page,
      async (walker) =>
        (await walker.evaluate(() =>
          (document.activeElement as HTMLElement | null)?.getAttribute(
            "data-testid",
          ),
        )) === "view-search",
      "the saved-view search input",
    );
    await page.keyboard.type("zzz-no-such-event");
    await expect(page.getByTestId("calendar-filter-empty")).toBeVisible();
    await expect(page.locator(".calendar-chip")).toHaveCount(0);
    // recovery: an empty query shows the events again
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await expect(
      page.locator(".calendar-chip", { hasText: "Team sync" }).first(),
    ).toBeVisible();
    await expect(page.getByTestId("calendar-filter-empty")).toHaveCount(0);
    // close the panel the way it was reached
    await savedViewsToggle.focus();
    await page.keyboard.press("Enter");
    await expect(builder).toHaveCount(0);

    // ---------- axe: no serious/critical violations ----------
    await expectAxeClean(page);

    // ---------- persistence: reload keeps the moved deadline ----------
    await page.reload();
    await expect(page.getByTestId("calendar-view")).toBeVisible();
    await expect(
      page
        .locator(`.calendar-day[aria-label="${toKey}"]`)
        .locator(".calendar-chip", { hasText: TASK_TITLE }),
    ).toBeVisible();

    // ---------- cleanup this run's fixtures ----------
    // The event fixture is deleted outright; the task fixture's due is
    // cleared — the server has no task-delete route, so the bare row stays
    // (recorded in the report) but its generated calendar row does not out
    // live the test. Repeated runs therefore stop piling rows onto the
    // same month cell.
    await page.evaluate(
      async ([eventTitle, taskTitle]) => {
        const events = (await (
          await fetch("/api/events")
        ).json()) as Array<EventRow>;
        const event = events.find((entry) => entry.title === eventTitle);
        if (event) {
          const removed = await fetch("/api/events/" + event.id, {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: event.revision }),
          });
          if (!removed.ok)
            throw new Error("event cleanup failed: " + removed.status);
        }
        const tasks = (await (
          await fetch("/api/tasks")
        ).json()) as Array<TaskRow>;
        const task = tasks.find((entry) => entry.title === taskTitle);
        if (task && task.dueAt !== null) {
          const cleared = await fetch("/api/tasks/" + task.id + "/due", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              dueAt: null,
              dueAllDay: false,
              revision: task.revision,
            }),
          });
          if (!cleared.ok)
            throw new Error("due cleanup failed: " + cleared.status);
        }
      },
      [EVENT_TITLE, TASK_TITLE],
    );

    // ---------- no console errors through the whole flow ----------
    expect(problems()).toEqual([]);
  });
});

test.describe("calendar acceptance (390px)", () => {
  test("month/day/agenda/list hold without horizontal overflow", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile", "Phone-width pass");
    const problems = watchConsole(page);
    const reference = new Date();
    const dueKey = dayKey(
      new Date(
        reference.getFullYear(),
        reference.getMonth(),
        reference.getDate() + 3,
      ),
    );

    // Fixture setup (documented deviation from the human flow): the phone
    // pass proves layout and accessibility of the 390px calendar, not the
    // create or first-due hand path — the desktop flow owns those. The task
    // title is unique per run so no earlier fixture can shadow it.
    await page.goto("/?surface=Kanban&view=calendar");
    await tidyMobileFixtureDues(page);
    await seedMobileFixture(page, MOBILE_TASK_TITLE, dueKey);
    await page.reload();
    await expect(page.getByTestId("calendar-view")).toBeVisible();

    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );

    // --- month: no document overflow; the deadline chip sits in its cell ---
    await expect(
      page
        .locator(`.calendar-day[aria-label="${dueKey}"]`)
        .locator(".calendar-chip", { hasText: MOBILE_TASK_TITLE }),
    ).toBeVisible();
    expect(await overflow()).toBe(false);
    await page.screenshot({ path: "e2e-artifacts/mobile-month.png" });
    // axe on the MONTH calendar state at 390px
    await expectAxeClean(page);

    // --- day view usable at 390px: the drill-in shows the row in one piece ---
    await page
      .locator(`.calendar-day[aria-label="${dueKey}"] .calendar-dnum`)
      .click();
    await expect(
      page
        .getByRole("group", { name: "Calendar layout" })
        .getByRole("button", { name: "Day" }),
    ).toHaveAttribute("aria-pressed", "true");
    const dayChip = page
      .locator(".calendar-allday .calendar-chip, .calendar-ev")
      .filter({ hasText: MOBILE_TASK_TITLE })
      .first();
    await expect(dayChip).toBeVisible();
    const dayBox = (await dayChip.boundingBox())!;
    expect(dayBox.height).toBeGreaterThan(10);
    expect(dayBox.width).toBeGreaterThan(80);
    expect(await overflow()).toBe(false);
    await page.screenshot({ path: "e2e-artifacts/mobile-day.png" });
    // axe on the DAY calendar state at 390px
    await expectAxeClean(page);

    // --- agenda: full-text rows, still inside the viewport ---
    await page
      .getByRole("group", { name: "Calendar layout" })
      .getByRole("button", { name: "Agenda" })
      .click();
    await expect(
      page
        .locator(".calendar-arow")
        .filter({ hasText: MOBILE_TASK_TITLE })
        .first(),
    ).toBeVisible();
    expect(await overflow()).toBe(false);
    await page.screenshot({ path: "e2e-artifacts/mobile-agenda.png" });

    // --- list: due rows readable, closed with the List axe gate ---
    await page.goto("/?surface=Kanban&view=list");
    await expect(
      page.locator(".task-list-row", { hasText: MOBILE_TASK_TITLE }).first(),
    ).toContainText(`Due ${dueKey}`);
    expect(await overflow()).toBe(false);
    await page.screenshot({ path: "e2e-artifacts/mobile-list.png" });
    await expectAxeClean(page);

    // cleanup: the fixture's due goes away with it (no task-delete route);
    // the bare row stays, the generated calendar row never outlives the run
    await page.evaluate(async (taskTitle) => {
      const tasks = (await (
        await fetch("/api/tasks")
      ).json()) as Array<TaskRow>;
      const task = tasks.find((entry) => entry.title === taskTitle);
      if (!task || task.dueAt === null) return;
      const cleared = await fetch("/api/tasks/" + task.id + "/due", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dueAt: null,
          dueAllDay: false,
          revision: task.revision,
        }),
      });
      if (!cleared.ok) throw new Error("due cleanup failed: " + cleared.status);
    }, MOBILE_TASK_TITLE);

    expect(problems()).toEqual([]);
  });
});
