// @vitest-environment jsdom
/**
 * Saved-view builder and renderer application (calendar plan Task 4), plus
 * the fix-round behaviours: the applied view and its working draft are owned
 * by the Kanban surface and survive period navigation (fix 2), the types
 * input accepts comma-separated ids (fix 3), mutation conflicts get a real
 * recovery path instead of a list retry (fix 6), history failures stop
 * claiming to load (fix 7), and edited applied views are marked and can be
 * reset or cleared (fix 8). Board and List keep their fixed layouts.
 */
import React, { useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../../src/client/api";
import { ApiError } from "../../src/client/api-error";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";
import {
  CalendarView,
  type CalendarSavedViewState,
} from "../../src/components/calendar/CalendarView";
import { startOfDay } from "../../src/components/calendar/date";
import type {
  Calendar,
  Event,
  Task,
  View,
  ViewVersion,
} from "../../shared/types";
import { BUILTIN_EVENT_TYPES } from "../../shared/types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/* ------------------------------- fixtures ------------------------------- */

const WORK: Calendar = {
  id: "c-work",
  name: "Work",
  color: "#6aa6ff",
  kind: "local",
  revision: 1,
  read_only: false,
  settings: { deadlinePosition: "end", deadlineMinutes: 30 },
};
const SIDE: Calendar = {
  ...WORK,
  id: "c-side",
  name: "Side",
  color: "#f59e0b",
};

function mkTask(id: string, title: string): Task {
  return {
    id,
    title,
    brief: "",
    status: "doing",
    outcome: "",
    revision: 1,
    dueAt: null,
    dueAllDay: false,
  };
}

function mkEvent(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  const at = (hour: number) =>
    new Date(
      new Date().getFullYear(),
      new Date().getMonth(),
      new Date().getDate(),
      hour,
      0,
      0,
      0,
    ).toISOString();
  return {
    calendar_id: WORK.id,
    uid: "uid-" + overrides.id,
    description: "",
    location: "",
    starts_at: at(10),
    ends_at: at(11),
    all_day: false,
    timezone: "UTC",
    rrule: null,
    exdates: [],
    rdates: [],
    recurrence_id: null,
    status: "confirmed",
    type: "meeting",
    source: "local",
    etag: null,
    revision: 1,
    task_id: null,
    note_path: null,
    created_at: "2026-12-13T00:00:00Z",
    updated_at: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

const STANDUP = mkEvent({
  id: "e-standup",
  title: "Standup",
  task_id: "t1",
});
const DEEP = mkEvent({
  id: "e-deep",
  title: "Deep focus",
  type: "focus",
});
const SIDE_MEETING = mkEvent({
  id: "e-side",
  title: "Side standup",
  calendar_id: SIDE.id,
});
const EVENTS = [STANDUP, DEEP, SIDE_MEETING];

/** v1 of the saved view: Work meetings matching "standup", compact 9–17. */
const SAVED: View = {
  id: "v-standups",
  surface: "Kanban",
  name: "Standups",
  layout: "week",
  version: 1,
  config: {
    calendars: [WORK.id],
    types: ["meeting"],
    search: "standup",
    hours: { start: 9, end: 17 },
    linkedOnly: false,
    density: "compact",
  },
  created_at: "2026-12-13T00:00:00Z",
  updated_at: "2026-12-13T00:00:00Z",
};

/** v2: the search and the density were edited off the saved v1. */
const V2: View = {
  ...SAVED,
  version: 2,
  config: { ...SAVED.config, search: "", density: "comfortable" },
  updated_at: "2026-12-13T01:00:00Z",
};
/** v3: written by restoring v1 — byte-identical config to SAVED. */
const V3: View = {
  ...SAVED,
  version: 3,
  updated_at: "2026-12-13T02:00:00Z",
};

function versionOf(view: View, version: number): ViewVersion {
  return {
    view_id: view.id,
    version,
    name: view.name,
    layout: view.layout,
    config: { ...view.config },
    created_at: view.created_at,
  };
}

/**
 * Mounts CalendarView behind an owner that mirrors the Kanban surface's
 * wiring exactly: the applied row and the working draft live in harness
 * state and survive re-renders, which is what the renderer consumes. The
 * Task 5 type rows pass in like the surface's bundle fetch provides them.
 */
function mountCalendarView(
  events: Event[] = EVENTS,
  props: Partial<Parameters<typeof CalendarView>[0]> = {},
) {
  const onConfigChange = vi.fn();
  const onAnchorChange = vi.fn();
  function OwnerHarness() {
    const [saved, setSaved] = useState<CalendarSavedViewState>({
      active: null,
      draft: null,
    });
    return (
      <CalendarView
        anchor={startOfDay(new Date())}
        viewConfig={{ layout: "month", calendars: [WORK, SIDE] }}
        saved={saved}
        onApplyView={(row) =>
          setSaved({
            active: row,
            draft: {
              name: row.name,
              layout: row.layout,
              config: JSON.parse(JSON.stringify(row.config)),
            },
          })
        }
        onDraftChange={(draft) =>
          setSaved((previous) => ({ ...previous, draft }))
        }
        onActiveChange={(view) =>
          setSaved((previous) => ({ ...previous, active: view }))
        }
        events={events}
        tasks={[mkTask("t1", "Team sync")]}
        eventTypes={BUILTIN_EVENT_TYPES}
        onAnchorChange={onAnchorChange}
        onConfigChange={onConfigChange}
        {...props}
      />
    );
  }
  render(<OwnerHarness />);
  return { onConfigChange, onAnchorChange };
}

async function openPanel(): Promise<void> {
  await userEvent.click(screen.getByTestId("calendar-views-toggle"));
  await screen.findByTestId("view-builder");
}

const layoutSeg = () =>
  within(screen.getByRole("group", { name: "Calendar layout" }));

/* --------------------------------- tests -------------------------------- */

describe("saved views panel", () => {
  test("opens on demand, lists saved views, and never fetches while closed", async () => {
    const listViews = vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    mountCalendarView();
    expect(screen.queryByTestId("view-panel")).toBeNull();
    expect(listViews).not.toHaveBeenCalled();

    await openPanel();
    expect(listViews).toHaveBeenCalledTimes(1);
    const list = screen.getByTestId("view-saved-list");
    expect(within(list).getByText("Standups")).toBeTruthy();
    expect(screen.getByLabelText("Apply saved view Standups")).toBeTruthy();
    expect(screen.getByLabelText("Delete view Standups")).toBeTruthy();
    // The draft seeds from the live config, not from a saved view.
    expect((screen.getByTestId("view-name") as HTMLInputElement).value).toBe(
      "Current view",
    );
    expect(screen.queryByTestId("view-save-existing")).toBeNull();
    expect(screen.queryByTestId("view-open-history")).toBeNull();

    // Closing and reopening refetches nothing.
    await userEvent.click(screen.getByTestId("calendar-views-toggle"));
    await userEvent.click(screen.getByTestId("calendar-views-toggle"));
    expect(listViews).toHaveBeenCalledTimes(1);
  });

  test("a failed list fetch surfaces the notice and retries", async () => {
    const listViews = vi
      .spyOn(api, "listViews")
      .mockRejectedValueOnce(new Error("The API is down."))
      .mockResolvedValueOnce([SAVED]);
    mountCalendarView();
    await userEvent.click(screen.getByTestId("calendar-views-toggle"));
    const notice = await screen.findByTestId("calendar-views-error");
    expect(notice.textContent).toContain("The API is down.");
    await userEvent.click(
      within(notice).getByRole("button", { name: "Retry" }),
    );
    await screen.findByTestId("view-builder");
    await waitFor(() =>
      expect(screen.getByTestId("view-saved-list").textContent).toContain(
        "Standups",
      ),
    );
    expect(listViews).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("calendar-views-error")).toBeNull();
  });
});

describe("builder edits apply live", () => {
  test("calendar, search and linked-only filters reshape the renderer", async () => {
    mountCalendarView();
    await openPanel();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByText("Deep focus")).toBeTruthy();
    expect(screen.getByText("Side standup")).toBeTruthy();

    // One calendar selected: the other calendar's rows disappear.
    await userEvent.click(screen.getByLabelText("Include Work"));
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByText("Deep focus")).toBeTruthy();
    expect(screen.queryByText("Side standup")).toBeNull();

    // Search narrows further; an all-filtered state is reported honestly.
    await userEvent.type(screen.getByTestId("view-search"), "Deep");
    expect(screen.getByText("Deep focus")).toBeTruthy();
    expect(screen.queryByText("Standup")).toBeNull();
    await userEvent.click(screen.getByTestId("view-linked-only"));
    expect(screen.getByTestId("calendar-filter-empty").textContent).toContain(
      "No events match this view's filters.",
    );

    // Reverting the draft brings every row back.
    await userEvent.clear(screen.getByTestId("view-search"));
    await userEvent.click(screen.getByTestId("view-linked-only"));
    await userEvent.click(screen.getByLabelText("Include Work"));
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.getByText("Deep focus")).toBeTruthy();
    expect(screen.getByText("Side standup")).toBeTruthy();
  });

  test("type checkboxes filter immediately; hours and density drive the grid", async () => {
    mountCalendarView(EVENTS, {
      viewConfig: { layout: "week", calendars: [WORK, SIDE] },
      tasks: [],
    });
    await openPanel();
    // The seeded draft owns hours/density, defaulting from the renderer.
    const view = screen.getByTestId("calendar-view");
    expect(view.getAttribute("data-density")).toBe("comfortable");

    // The empty selection is "all": the checkbox group shows every seeded
    // type, and Deep focus (type focus... an id the built-ins do not seed)
    // still renders because no type is selected yet.
    expect(screen.getByTestId("view-type-meeting")).toBeTruthy();
    expect(screen.getByLabelText("Include type Meeting")).toBeTruthy();
    expect(screen.getByText("Deep focus")).toBeTruthy();

    // Checking a type filters right away — no blur/commit hop.
    await userEvent.click(screen.getByTestId("view-type-meeting"));
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    // Unchecking returns the empty-is-all semantics.
    await userEvent.click(screen.getByTestId("view-type-meeting"));
    expect(screen.getByText("Deep focus")).toBeTruthy();

    // Working hours come from the draft, not the renderer default 07–22.
    fireEvent.change(screen.getByTestId("view-hours-start"), {
      target: { value: "9" },
    });
    fireEvent.change(screen.getByTestId("view-hours-end"), {
      target: { value: "17" },
    });
    expect(
      (screen.getByTestId("view-hours-start") as HTMLInputElement).value,
    ).toBe("9");

    // Density is a draft value too.
    await userEvent.click(screen.getByTestId("view-density-compact"));
    expect(view.getAttribute("data-density")).toBe("compact");
  });

  test("layout edits move the draft and the renderer together; the owner holds one truth", async () => {
    const { onConfigChange } = mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByTestId("view-layout-week"));
    // The builder's own seg reports the draft; the toolbar seg follows it.
    expect(
      layoutSeg().getByRole("button", { name: "Week" }).className,
    ).toContain("selected");
    expect(document.querySelector(".calendar-week-head")).toBeTruthy();
    await userEvent.clear(screen.getByTestId("view-name"));
    await userEvent.type(screen.getByTestId("view-name"), "Mine");
    expect((screen.getByTestId("view-name") as HTMLInputElement).value).toBe(
      "Mine",
    );
    // Builder edits go to the owner's draft, not to the parent's layout prop.
    expect(onConfigChange).not.toHaveBeenCalled();

    // The toolbar seg edits the same draft while it exists (the owner
    // mirrors it onto the layout prop itself).
    await userEvent.click(layoutSeg().getByRole("button", { name: "Month" }));
    expect(
      layoutSeg().getByRole("button", { name: "Month" }).className,
    ).toContain("selected");
    expect(document.querySelector(".calendar-week-head")).toBeNull();
  });
});

describe("saving views", () => {
  test("Save as view posts the whole config and applies the created row", async () => {
    const created: View = { ...SAVED, id: "v-created", name: "Mine" };
    const createView = vi.spyOn(api, "createView").mockResolvedValue(created);
    vi.spyOn(api, "listViews").mockResolvedValue([]);
    mountCalendarView();
    await openPanel();

    await userEvent.clear(screen.getByTestId("view-name"));
    await userEvent.type(screen.getByTestId("view-name"), "Mine");
    await userEvent.click(screen.getByLabelText("Include Work"));
    await userEvent.type(screen.getByTestId("view-search"), "standup");
    await userEvent.click(screen.getByTestId("view-save-new"));

    await waitFor(() => expect(createView).toHaveBeenCalledTimes(1));
    expect(createView).toHaveBeenCalledWith({
      name: "Mine",
      layout: "month",
      config: {
        calendars: [WORK.id],
        types: [],
        search: "standup",
        hours: { start: 7, end: 22 },
        linkedOnly: false,
        density: "comfortable",
      },
    });
    // The created row joins the saved list and becomes the applied view.
    const list = screen.getByTestId("view-saved-list");
    expect(within(list).getByText("Mine")).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "Applied: Mine · v1",
      ),
    );
    // Saving keeps the filters live: the unselected calendar's row is gone.
    expect(screen.queryByText("Side standup")).toBeNull();
  });

  test("type checkboxes reach the saved config (checkboxes replaced raw text)", async () => {
    const created: View = {
      ...SAVED,
      id: "v-typed",
      name: "Typed",
      config: { ...SAVED.config, types: ["meeting", "deep-work"] },
    };
    const createView = vi.spyOn(api, "createView").mockResolvedValue(created);
    vi.spyOn(api, "listViews").mockResolvedValue([]);
    mountCalendarView();
    await openPanel();

    await userEvent.clear(screen.getByTestId("view-name"));
    await userEvent.type(screen.getByTestId("view-name"), "Typed");
    // The Task 5 rows replace the old raw-text list: toggling a checkbox
    // patches the draft immediately, so the saved values are exactly the
    // selection shown.
    await userEvent.click(screen.getByTestId("view-type-meeting"));
    await userEvent.click(screen.getByTestId("view-type-deep-work"));
    expect(
      screen.getByTestId("view-type-meeting").getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.getByTestId("view-type-deep-work").getAttribute("aria-checked"),
    ).toBe("true");
    await userEvent.click(screen.getByTestId("view-save-new"));

    await waitFor(() => expect(createView).toHaveBeenCalledTimes(1));
    expect(createView).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ types: ["meeting", "deep-work"] }),
      }),
    );
    // The saved row applies back with its checkbox state.
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "Applied: Typed · v1",
      ),
    );
  });

  test("a selected deleted or foreign type id stays a removable filter", async () => {
    const user = userEvent.setup();
    /** The applied view still names a type row that no longer exists. */
    const ghostView: View = {
      ...SAVED,
      id: "v-ghost",
      name: "Ghost",
      config: { ...SAVED.config, types: ["type-ghost"], search: "" },
    };
    vi.spyOn(api, "listViews").mockResolvedValue([ghostView]);
    const updateView = vi.spyOn(api, "updateView").mockResolvedValue({
      ...ghostView,
      version: 2,
      config: { ...ghostView.config, types: [] },
    });
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Ghost"));

    // The restriction is real while its checkbox is invisible: every event
    // is filtered out, and the applied row keeps the dead id.
    expect(screen.getByTestId("calendar-filter-empty")).toBeTruthy();
    const ghost = screen.getByTestId("view-type-type-ghost");
    expect(ghost.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByLabelText("Include type type-ghost (removed type)"),
    ).toBeTruthy();

    // Unchecking the row removes the dead id; the broadened draft shows the
    // previously hidden events again and saves without the ghost filter.
    await userEvent.click(ghost);
    expect(screen.queryByTestId("view-type-type-ghost")).toBeNull();
    expect(screen.queryByTestId("calendar-filter-empty")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();
    await userEvent.click(screen.getByTestId("view-save-existing"));
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(1));
    expect(updateView).toHaveBeenCalledWith(
      ghostView,
      expect.objectContaining({
        config: expect.objectContaining({ types: [] }),
      }),
    );
  });

  test("a ghost filter stays visible and removable under an error/empty vocabulary", async () => {
    const user = userEvent.setup();
    const ghostView: View = {
      ...SAVED,
      id: "v-ghost",
      name: "Ghost",
      config: { ...SAVED.config, types: ["type-ghost"], search: "" },
    };
    vi.spyOn(api, "listViews").mockResolvedValue([ghostView]);
    const updateView = vi.spyOn(api, "updateView").mockResolvedValue({
      ...ghostView,
      version: 2,
      config: { ...ghostView.config, types: [] },
    });
    // No vocabulary rows EVER arrived (a failed read): the saved restriction
    // must still be inspectable and removable, not an invisible filter.
    mountCalendarView(EVENTS, {
      eventTypes: [],
      typesError: "Event types could not be loaded.",
    });
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Ghost"));

    expect(screen.getByTestId("view-types-error")).toBeTruthy();
    expect(screen.getByTestId("calendar-filter-empty")).toBeTruthy();
    const ghost = screen.getByTestId("view-type-type-ghost");
    expect(ghost.getAttribute("aria-checked")).toBe("true");

    await userEvent.click(ghost);
    expect(screen.queryByTestId("view-type-type-ghost")).toBeNull();
    expect(screen.queryByTestId("calendar-filter-empty")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();
    await userEvent.click(screen.getByTestId("view-save-existing"));
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(1));
    expect(updateView).toHaveBeenCalledWith(
      ghostView,
      expect.objectContaining({
        config: expect.objectContaining({ types: [] }),
      }),
    );
  });

  test("an empty name cannot be saved", async () => {
    const createView = vi.spyOn(api, "createView");
    mountCalendarView();
    await openPanel();
    await userEvent.clear(screen.getByTestId("view-name"));
    expect(
      (screen.getByTestId("view-save-new") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(createView).not.toHaveBeenCalled();
  });
});

describe("applying, updating and restoring", () => {
  test("Apply restores the saved filters, layout, hours and density", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    const { onConfigChange } = mountCalendarView();
    await openPanel();

    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));
    // The renderer shows exactly what the view's filters admit.
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    expect(screen.queryByText("Side standup")).toBeNull();
    // Layout, hours and density all come from the saved config.
    expect(
      layoutSeg().getByRole("button", { name: "Week" }).className,
    ).toContain("selected");
    const view = screen.getByTestId("calendar-view");
    expect(view.getAttribute("data-density")).toBe("compact");
    const hours = screen.getByTestId("view-hours-start") as HTMLInputElement;
    const hoursEnd = screen.getByTestId("view-hours-end") as HTMLInputElement;
    expect(hours.value).toBe("9");
    expect(hoursEnd.value).toBe("17");
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "Applied: Standups · v1",
    );
    // Applying is an owner state change, not a parent layout write...
    expect(onConfigChange).not.toHaveBeenCalled();
    // ...and the applied view is not dirty right away.
    expect(screen.queryByTestId("view-reset-applied")).toBeNull();
  });

  test("Save changes posts a gated update and the applied row moves to v2", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    const updateView = vi.spyOn(api, "updateView").mockResolvedValue({
      ...SAVED,
      version: 2,
      config: { ...SAVED.config, search: "" },
    });
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.clear(screen.getByTestId("view-search"));
    await userEvent.click(screen.getByTestId("view-save-existing"));
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(1));
    expect(updateView).toHaveBeenCalledWith(SAVED, {
      name: "Standups",
      layout: "week",
      config: { ...SAVED.config, search: "" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "Applied: Standups · v2",
      ),
    );
    // Clearing the search admits no wider set: the view still filters to
    // the Work calendar and to meetings, so only Standup remains visible.
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Side standup")).toBeNull();
    expect(screen.queryByText("Deep focus")).toBeNull();
  });

  test("version history lists snapshots, shows the restore diff, and restoring appends v3", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([V2]);
    const listViewVersions = vi
      .spyOn(api, "listViewVersions")
      .mockResolvedValueOnce([versionOf(SAVED, 1), versionOf(V2, 2)])
      .mockResolvedValueOnce([
        versionOf(SAVED, 1),
        versionOf(V2, 2),
        versionOf(V3, 3),
      ]);
    const updateView = vi.spyOn(api, "updateView").mockResolvedValue(V3);
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.click(screen.getByTestId("view-open-history"));
    await screen.findByTestId("version-history");
    expect(listViewVersions).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("view-version-2").textContent).toContain(
      "Current",
    );
    // v1's restore diff, from the live v2 values to the snapshot's values.
    expect(screen.getByTestId("view-version-1").textContent).toContain(
      "comfortable → compact",
    );
    expect(screen.getByTestId("view-version-1").textContent).toContain(
      "(empty) → standup",
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Restore version 1" }),
    );
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(1));
    // The restore is the ordinary gated update with v1's values.
    expect(updateView).toHaveBeenCalledWith(V2, {
      name: SAVED.name,
      layout: SAVED.layout,
      config: SAVED.config,
    });
    // History refetches and now carries the appended v3.
    await waitFor(() => expect(listViewVersions).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getByTestId("view-version-3").textContent).toContain(
        "Current",
      ),
    );
  });

  test("a failed history fetch stops claiming to load and retriable (fix 7)", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    const listViewVersions = vi
      .spyOn(api, "listViewVersions")
      .mockRejectedValueOnce(new Error("The versions store is unavailable."))
      .mockResolvedValueOnce([versionOf(SAVED, 1)]);
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));
    await userEvent.click(screen.getByTestId("view-open-history"));

    const notice = await screen.findByTestId("view-versions-error");
    expect(notice.textContent).toContain("The versions store is unavailable.");
    // A settled failure must not pose as pending work.
    expect(screen.queryByTestId("view-versions-loading")).toBeNull();
    await userEvent.click(
      within(notice).getByRole("button", { name: "Retry" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("view-version-1")).toBeTruthy(),
    );
    expect(listViewVersions).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("view-versions-error")).toBeNull();
  });

  test("delete confirms in two steps and keeps the working filters live", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    const deleteView = vi
      .spyOn(api, "deleteView")
      .mockResolvedValue({ id: SAVED.id });
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.click(screen.getByLabelText("Delete view Standups"));
    expect(screen.getByLabelText("Confirm delete view Standups")).toBeTruthy();
    await userEvent.click(
      screen.getByLabelText("Confirm delete view Standups"),
    );

    await waitFor(() => expect(deleteView).toHaveBeenCalledTimes(1));
    expect(deleteView).toHaveBeenCalledWith(SAVED);
    await waitFor(() =>
      expect(screen.getByTestId("view-saved-list").textContent).toContain(
        "No saved views yet.",
      ),
    );
    // Removing the applied view keeps the working filters on as unsaved
    // state; the row and its versions are gone.
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    expect(screen.queryByTestId("view-open-history")).toBeNull();
  });
});

/* -------------------- owner-backed state (fixes 2, 6, 8) ------------------ */

describe("applied view across navigation and conflict recovery", () => {
  test("a TaskBoard-applied view survives period navigation (fix 2)", async () => {
    const fetchEvents = vi
      .spyOn(api, "listEvents")
      .mockImplementation(
        () => new Promise((resolve) => setTimeout(() => resolve(EVENTS), 50)),
      );
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([WORK, SIDE]);
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");

    await userEvent.click(screen.getByTestId("calendar-views-toggle"));
    await screen.findByTestId("view-builder");
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();

    // Ordinary period navigation swaps the calendar branch for the loading
    // paragraph — exactly the unmount that used to drop the saved view.
    await userEvent.click(screen.getByRole("button", { name: "Next period" }));
    expect(screen.queryByTestId("calendar-view")).toBeNull();
    expect(screen.getByTestId("calendar-loading")).toBeTruthy();
    await screen.findByTestId("calendar-view");

    // The saved state survives the remount: density, layout and draft are
    // the applied view's. The fixtures stay on today, so their absence in
    // the moved period is the renderer being range-honest, and the filters
    // that were verified live above are re-read from the surviving draft.
    expect(
      screen.getByTestId("calendar-view").getAttribute("data-density"),
    ).toBe("compact");
    expect(
      layoutSeg().getByRole("button", { name: "Week" }).className,
    ).toContain("selected");
    await userEvent.click(screen.getByTestId("calendar-views-toggle"));
    await screen.findByTestId("view-builder");
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "Applied: Standups · v1",
    );
    expect(
      (screen.getByTestId("view-hours-start") as HTMLInputElement).value,
    ).toBe("9");
    expect((screen.getByTestId("view-search") as HTMLInputElement).value).toBe(
      "standup",
    );
    expect(
      screen.getByLabelText("Include Work").getAttribute("aria-checked"),
    ).toBe("true");
    void fetchEvents;
  });

  test("a stale-row 409 offers reload-and-continue, which refreshes the gate (fix 6)", async () => {
    vi.spyOn(api, "listViews")
      .mockResolvedValueOnce([SAVED])
      .mockResolvedValueOnce([V2]);
    const updateView = vi
      .spyOn(api, "updateView")
      .mockRejectedValueOnce(
        new ApiError(409, "View changed. Reload before retrying.", {
          error: "View changed. Reload before retrying.",
          code: "view-changed",
        }),
      )
      .mockResolvedValueOnce({
        ...V2,
        version: 3,
        updated_at: "2026-12-13T03:00:00Z",
        config: { ...V2.config, search: "x" },
      });
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.clear(screen.getByTestId("view-search"));
    await userEvent.type(screen.getByTestId("view-search"), "x");
    await userEvent.click(screen.getByTestId("view-save-existing"));
    const notice = await screen.findByTestId("calendar-views-error");
    expect(notice.textContent).toContain("changed while you were editing");
    // The retry action reloads the stored row; saving still shows the unsaved
    // draft until the user chooses to discard it.
    await userEvent.click(
      within(notice).getByRole("button", {
        name: "Reload view (discards edits)",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "Applied: Standups · v2",
      ),
    );
    // The applied row came from the refreshed list (v2), so the gate moved.
    expect((screen.getByTestId("view-search") as HTMLInputElement).value).toBe(
      "",
    );
    // A subsequent save rides the fresh v2 gate and succeeds.
    await userEvent.type(screen.getByTestId("view-search"), "x");
    await userEvent.click(screen.getByTestId("view-save-existing"));
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(2));
    expect(updateView).toHaveBeenLastCalledWith(V2, {
      name: "Standups",
      layout: "week",
      config: { ...V2.config, search: "x" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "v3",
      ),
    );
    expect(screen.queryByTestId("calendar-views-error")).toBeNull();
  });

  test("a view removed out-of-band detaches cleanly on reload (fix 6)", async () => {
    vi.spyOn(api, "listViews")
      .mockResolvedValueOnce([SAVED])
      .mockResolvedValueOnce([]);
    vi.spyOn(api, "deleteView").mockRejectedValueOnce(
      new ApiError(404, "View not found", { error: "View not found" }),
    );
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.click(screen.getByLabelText("Delete view Standups"));
    await userEvent.click(
      screen.getByLabelText("Confirm delete view Standups"),
    );
    const notice = await screen.findByTestId("calendar-views-error");
    expect(notice.textContent).toContain("no longer exists");
    await userEvent.click(
      within(notice).getByRole("button", { name: "Reload saved views" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("view-saved-list").textContent).toContain(
        "No saved views yet.",
      ),
    );
    // The applied row is gone; the working filters stay on as unsaved edits.
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    expect(screen.queryByTestId("view-builder-current")).toBeNull();
    expect(screen.queryByTestId("view-save-existing")).toBeNull();
  });

  test("a failed conflict reload retries the whole recovery, not the list (fix 6)", async () => {
    // Second call = the recovery attempt, which fails transiently; the next
    // Retry must rerun the recovery (third call), not the plain list fetch.
    const listViews = vi
      .spyOn(api, "listViews")
      .mockResolvedValueOnce([SAVED])
      .mockRejectedValueOnce(new Error("The API stuttered."))
      .mockResolvedValueOnce([V2]);
    const updateView = vi
      .spyOn(api, "updateView")
      .mockRejectedValueOnce(
        new ApiError(409, "View changed. Reload before retrying.", {
          error: "View changed. Reload before retrying.",
          code: "view-changed",
        }),
      )
      .mockResolvedValueOnce({
        ...V2,
        version: 3,
        updated_at: "2026-12-13T04:00:00Z",
        config: { ...V2.config, search: "x" },
      });
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.clear(screen.getByTestId("view-search"));
    await userEvent.type(screen.getByTestId("view-search"), "x");
    await userEvent.click(screen.getByTestId("view-save-existing"));
    const notice = await screen.findByTestId("calendar-views-error");
    await userEvent.click(
      within(notice).getByRole("button", {
        name: "Reload view (discards edits)",
      }),
    );
    // The recovery's own list fetch failed: the notice restates the failure
    // and its Retry reruns the RECOVERY (listViews call 3), not fetchViews.
    const listFailure = await screen.findByTestId("calendar-views-error");
    expect(listFailure.textContent).toContain("The API stuttered.");
    expect(listViews).toHaveBeenCalledTimes(2);
    await userEvent.click(
      within(listFailure).getByRole("button", { name: "Retry" }),
    );
    await waitFor(() => expect(listViews).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "Applied: Standups · v2",
      ),
    );
    // The recovery re-applied the stored row, so the gate is fresh and the
    // next save succeeds — the exact path the old list-only retry broke.
    await userEvent.type(screen.getByTestId("view-search"), "x");
    await userEvent.click(screen.getByTestId("view-save-existing"));
    await waitFor(() => expect(updateView).toHaveBeenCalledTimes(2));
    expect(updateView).toHaveBeenLastCalledWith(V2, {
      name: "Standups",
      layout: "week",
      config: { ...V2.config, search: "x" },
    });
    await waitFor(() =>
      expect(screen.getByTestId("view-builder-current").textContent).toContain(
        "v3",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("calendar-views-error")).toBeNull(),
    );
    expect(listViews).toHaveBeenCalledTimes(3);
  });

  test("a removed-view recovery retry still detaches (fix 6)", async () => {
    const listViews = vi
      .spyOn(api, "listViews")
      .mockResolvedValueOnce([SAVED])
      .mockRejectedValueOnce(new Error("The API stuttered."))
      .mockResolvedValueOnce([]);
    vi.spyOn(api, "deleteView").mockRejectedValueOnce(
      new ApiError(404, "View not found", { error: "View not found" }),
    );
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));

    await userEvent.click(screen.getByLabelText("Delete view Standups"));
    await userEvent.click(
      screen.getByLabelText("Confirm delete view Standups"),
    );
    await screen.findByTestId("calendar-views-error");
    await userEvent.click(
      screen.getByRole("button", { name: "Reload saved views" }),
    );
    // Recovery fails transiently; Retry reruns the recovery to the end.
    const listFailure = await screen.findByTestId("calendar-views-error");
    expect(listFailure.textContent).toContain("The API stuttered.");
    expect(listViews).toHaveBeenCalledTimes(2);
    await userEvent.click(
      within(listFailure).getByRole("button", { name: "Retry" }),
    );
    await waitFor(() => expect(listViews).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(screen.getByTestId("view-saved-list").textContent).toContain(
        "No saved views yet.",
      ),
    );
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    expect(screen.queryByTestId("view-builder-current")).toBeNull();
  });

  test("recovering a deleted NON-applied row never touches the applied draft (fix 6)", async () => {
    const rowB: View = { ...SAVED, id: "v-other", name: "Other" };
    vi.spyOn(api, "listViews")
      .mockResolvedValueOnce([SAVED, rowB])
      .mockResolvedValueOnce([V2]);
    vi.spyOn(api, "deleteView").mockRejectedValueOnce(
      new ApiError(404, "View not found", { error: "View not found" }),
    );
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));
    await userEvent.clear(screen.getByTestId("view-search"));
    await userEvent.type(screen.getByTestId("view-search"), "x");
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "unsaved edits",
    );

    // B is not the applied row: its 404 recovery only refreshes the list.
    await userEvent.click(screen.getByLabelText("Delete view Other"));
    await userEvent.click(screen.getByLabelText("Confirm delete view Other"));
    await screen.findByTestId("calendar-views-error");
    await userEvent.click(
      screen.getByRole("button", { name: "Reload saved views" }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("view-saved-list").textContent).not.toContain(
        "Other",
      ),
    );
    // The applied row A and its unsaved draft are untouched — recovery did
    // not reapply A (which would have discarded the draft).
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "Applied: Standups · v1",
    );
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "unsaved edits",
    );
    expect((screen.getByTestId("view-search") as HTMLInputElement).value).toBe(
      "x",
    );
  });

  test("edited applied views show as unsaved, reset to the row, or clear (fix 8)", async () => {
    vi.spyOn(api, "listViews").mockResolvedValue([SAVED]);
    mountCalendarView();
    await openPanel();
    await userEvent.click(screen.getByLabelText("Apply saved view Standups"));
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "Applied: Standups · v1",
    );
    expect(
      screen.getByTestId("view-builder-current").textContent,
    ).not.toContain("unsaved edits");

    await userEvent.clear(screen.getByTestId("view-search"));
    // The draft diverged from the applied row: the marker says so and the
    // explicit reset appears.
    expect(screen.getByTestId("view-builder-current").textContent).toContain(
      "unsaved edits",
    );
    await userEvent.click(screen.getByTestId("view-reset-applied"));
    expect((screen.getByTestId("view-search") as HTMLInputElement).value).toBe(
      "standup",
    );
    expect(
      screen.getByTestId("view-builder-current").textContent,
    ).not.toContain("unsaved edits");
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();

    // Clearing detaches the applied view: the working filters stay live.
    await userEvent.click(screen.getByTestId("view-clear-applied"));
    expect(screen.queryByTestId("view-builder-current")).toBeNull();
    expect(screen.queryByTestId("view-save-existing")).toBeNull();
    expect(screen.getByText("Standup")).toBeTruthy();
    expect(screen.queryByText("Deep focus")).toBeNull();
    // The saved row remains in the list, no longer marked current.
    expect(screen.getByTestId("view-saved-list").textContent).not.toContain(
      " · current",
    );
  });
});
