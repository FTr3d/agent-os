// @vitest-environment jsdom
/**
 * Event templates and the editor/type UI (calendar plan Task 5). Templates
 * prefill exactly four fields — title, type, notes and duration — on NEW
 * events only; the type selector defaults to `meeting` and derives the end
 * time from the row's duration while the end is untouched (an explicit end
 * is never overwritten); existing events edit verbatim and keep foreign ids
 * selectable. The agenda renders the type glyph and label once the rows
 * resolve (the bar colour stays calendar-based), and the manager creates
 * custom rows while the store's guards surface their refusals.
 */
import React, { useEffect, useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, ApiError } from "../src/api";
import { AgendaView } from "../src/components/calendar/AgendaView";
import { EventEditor } from "../src/components/calendar/EventEditor";
import { EventTypeManager } from "../src/components/calendar/EventTypeManager";
import {
  CalendarView,
  type CalendarSavedViewState,
} from "../src/components/calendar/CalendarView";
import {
  eventSpan,
  startOfDay,
  type Occurrence,
} from "../src/components/calendar/date";
import { EVENT_TEMPLATES } from "../src/components/calendar/templates";
import { BUILTIN_EVENT_TYPES } from "../shared/types";
import type { Calendar, Event, EventType, Task } from "../shared/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function mkEvent(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  const at = (hour: number) =>
    new Date(
      new Date().getFullYear(),
      new Date().getMonth(),
      new Date().getDate(),
      hour,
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

/** The editor's 09:00 start, expressed as the instant strings it round-trips. */
const NINE_LOCAL = "2026-12-14T09:00";
const isoOf = (local: string): string => new Date(local).toISOString();
const STARTS_AT = isoOf(NINE_LOCAL);
const plusMinutes = (local: string, minutes: number): string => {
  const date = new Date(local);
  date.setMinutes(date.getMinutes() + minutes);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

const EDITOR_CALENDARS = [{ id: WORK.id, name: WORK.name }];

const iso = (value: string): string => new Date(value).toISOString();

/* ------------------------------- templates ------------------------------- */

describe("EVENT_TEMPLATES", () => {
  test("exactly the five planned templates, each mapping to a built-in type", () => {
    expect(EVENT_TEMPLATES.map((template) => template.name)).toEqual([
      "1:1",
      "Deep work",
      "Weekly review",
      "School run",
      "Workout",
    ]);
    const builtInIds = new Set(BUILTIN_EVENT_TYPES.map((row) => row.id));
    for (const template of EVENT_TEMPLATES) {
      expect(builtInIds.has(template.type)).toBe(true);
      expect(template.title.trim().length).toBeGreaterThan(0);
      expect(typeof template.notes).toBe("string");
      expect(template.notes.length).toBeGreaterThan(0);
      expect(Number.isSafeInteger(template.duration)).toBe(true);
      expect(template.duration).toBeGreaterThan(0);
    }
    // Duration rides the referenced row's duration semantics, stated here so
    // a drift between the two tables fails fast.
    const durationOf = (id: string) =>
      BUILTIN_EVENT_TYPES.find((row) => row.id === id)!.duration;
    for (const template of EVENT_TEMPLATES) {
      // Templates may shorten a type's block (1:1) but never assume a type
      // the built-ins do not seed — the mapping is the contract.
      expect(durationOf(template.type)).toBeGreaterThan(0);
    }
    expect(EVENT_TEMPLATES.find((t) => t.id === "deep-work")).toMatchObject({
      type: "deep-work",
      duration: 90,
    });
  });
});

/* ------------------------------- editor ---------------------------------- */

describe("EventEditor", () => {
  test("a new event defaults the type and derives the end from its duration", () => {
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByTestId("event-templates")).toBeTruthy();
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).value,
    ).toBe("meeting");
    expect(
      (screen.getByTestId("event-editor-start") as HTMLInputElement).value,
    ).toBe(NINE_LOCAL);
    // meeting: 60 minutes.
    expect(
      (screen.getByTestId("event-editor-end") as HTMLInputElement).value,
    ).toBe(plusMinutes(NINE_LOCAL, 60));
    // The first calendar is the default landing place.
    expect(
      (screen.getByTestId("event-editor-calendar") as HTMLButtonElement).value,
    ).toBe(WORK.id);
  });

  test("the Deep work template prefills title, type, notes and duration", async () => {
    const user = userEvent.setup();
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    await user.click(screen.getByTestId("event-template-deep-work"));
    expect((screen.getByTestId("event-editor-title") as HTMLInputElement).value)
      .toBe("Deep work");
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).value,
    ).toBe("deep-work");
    expect((screen.getByTestId("event-editor-notes") as HTMLTextAreaElement).value)
      .toBe(EVENT_TEMPLATES.find((t) => t.id === "deep-work")!.notes);
    // deep-work: 90 minutes.
    expect(
      (screen.getByTestId("event-editor-end") as HTMLInputElement).value,
    ).toBe(plusMinutes(NINE_LOCAL, 90));

    // Applying another template replaces all four fields again.
    await user.click(screen.getByTestId("event-template-school-run"));
    expect(
      (screen.getByTestId("event-editor-end") as HTMLInputElement).value,
    ).toBe(plusMinutes(NINE_LOCAL, 20));
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).value,
    ).toBe("errand");
  });

  test("changing the type re-applies its duration only while the end is untouched", async () => {
    const user = userEvent.setup();
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    // untouched end: switching to Errand (45m) re-derives 09:45.
    await user.click(screen.getByTestId("event-editor-type"));
    await user.click(await screen.findByRole("option", { name: /Errand/ }));
    expect(
      (screen.getByTestId("event-editor-end") as HTMLInputElement).value,
    ).toBe(plusMinutes(NINE_LOCAL, 45));

    // an explicit end is never stomped by a later type switch
    fireEvent.change(screen.getByTestId("event-editor-end"), {
      target: { value: "2026-12-14T11:15" },
    });
    await user.click(screen.getByTestId("event-editor-type"));
    await user.click(await screen.findByRole("option", { name: /Workout/ }));
    expect(
      (screen.getByTestId("event-editor-end") as HTMLInputElement).value,
    ).toBe("2026-12-14T11:15");
  });

  test("saving a new event posts the normalized shape", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={onSave}
      />,
    );
    await user.type(screen.getByTestId("event-editor-title"), "Standup");
    fireEvent.change(screen.getByTestId("event-editor-start"), {
      target: { value: NINE_LOCAL },
    });
    await user.click(screen.getByTestId("event-template-one-on-one"));
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      calendar_id: WORK.id,
      title: "1:1",
      type: "meeting",
      starts_at: iso(NINE_LOCAL),
      ends_at: iso(plusMinutes(NINE_LOCAL, 30)),
      all_day: false,
      description: EVENT_TEMPLATES.find((t) => t.id === "one-on-one")!.notes,
      location: "",
    });
  });

  test("an existing event edits verbatim: no chips, no calendar picker, foreign ids stay", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const row = mkEvent({
      id: "e-1",
      title: "Deep focus",
      type: "focus", // an id the built-in rows never seeded
      description: "Plan the week",
      location: "Studio",
    });
    /** The local `datetime-local` string the editor derives from an instant. */
    const localInput = (instant: string): string => {
      const date = new Date(instant);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    };
    render(
      <EventEditor
        request={{ mode: "edit", event: row }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={onSave}
      />,
    );
    // Templates never apply to an existing row.
    expect(screen.queryByTestId("event-templates")).toBeNull();
    expect(screen.queryByTestId("event-editor-calendar")).toBeNull();
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).value,
    ).toBe("Deep focus");
    expect(
      (screen.getByTestId("event-editor-start") as HTMLInputElement).value,
    ).toBe(localInput(row.starts_at));
    // The stored opaque id stays selectable even though the rows lack it.
    const select = screen.getByTestId("event-editor-type") as HTMLButtonElement;
    expect(select.value).toBe("focus");
    expect(select.textContent).toContain("focus");

    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        calendar_id: WORK.id,
        title: "Deep focus",
        type: "focus",
        description: "Plan the week",
        location: "Studio",
      }),
    );
  });

  test("a recurring-series member opens read-only until series edits land", () => {
    const onSave = vi.fn();
    const onCancel = vi.fn();
    const occurrence = mkEvent({
      id: "e-series",
      title: "Weekly review",
      rrule: "FREQ=WEEKLY;BYDAY=MO", // the master's rule rides every projection
      recurrence_id: "20261214T090000Z", // an expanded instance marker
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: occurrence }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        busy={false}
        onCancel={onCancel}
        onSave={onSave}
      />,
    );
    // The visible explanation, not a silent refusal.
    expect(screen.getByTestId("event-editor-series-lock").textContent).toContain(
      "recurring series",
    );
    expect(
      screen.getByTestId("event-editor-series-lock").textContent,
    ).toContain("later step");
    // Nothing is editable and there is no save to reach.
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("event-editor-type") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByTestId("event-editor-start") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
    expect(screen.getByTestId("event-editor-cancel").textContent).toBe(
      "Cancel",
    );
    expect(onSave).not.toHaveBeenCalled();
    // A stored master (RRULE, no recurrence_id) is locked the same way.
    const master = mkEvent({
      id: "e-master",
      title: "Weekly review",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
    });
    cleanup();
    render(
      <EventEditor
        request={{ mode: "edit", event: master }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={onCancel}
        onSave={onSave}
      />,
    );
    expect(screen.getByTestId("event-editor-series-lock")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
  });

  test("moving the start keeps the applied template's duration", () => {
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    const start = screen.getByTestId("event-editor-start");
    const end = screen.getByTestId("event-editor-end");
    // 1:1 prefills 09:00–09:30; moving the start keeps the 30 minutes.
    fireEvent.click(screen.getByTestId("event-template-one-on-one"));
    expect((end as HTMLInputElement).value).toBe(plusMinutes(NINE_LOCAL, 30));
    fireEvent.change(start, { target: { value: "2026-12-14T13:00" } });
    expect((end as HTMLInputElement).value).toBe("2026-12-14T13:30");
    // School run re-applies its 20 minutes; the next start move keeps them.
    fireEvent.click(screen.getByTestId("event-template-school-run"));
    fireEvent.change(start, { target: { value: "2026-12-15T07:45" } });
    expect((end as HTMLInputElement).value).toBe("2026-12-15T08:05");
  });

  test("a cleared or reversed date range blocks save with an inline error", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "new", startsAt: STARTS_AT }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={onSave}
      />,
    );
    await user.type(screen.getByTestId("event-editor-title"), "Standup");
    const save = screen.getByTestId("event-editor-save") as HTMLButtonElement;
    expect(save.disabled).toBe(false);

    // Clearing either time disables save and explains itself inline; no
    // uncaught conversion ever leaves the component.
    fireEvent.change(screen.getByTestId("event-editor-start"), {
      target: { value: "" },
    });
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId("event-editor-invalid").textContent).toBe(
      "The start time is required.",
    );
    fireEvent.change(screen.getByTestId("event-editor-start"), {
      target: { value: NINE_LOCAL },
    });
    fireEvent.change(screen.getByTestId("event-editor-end"), {
      target: { value: "" },
    });
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId("event-editor-invalid").textContent).toBe(
      "The end time is required.",
    );

    // Reversed times are refused before any request exists.
    fireEvent.change(screen.getByTestId("event-editor-end"), {
      target: { value: "2026-12-14T08:00" },
    });
    expect(save.disabled).toBe(true);
    expect(screen.getByTestId("event-editor-invalid").textContent).toBe(
      "The end time must not be before the start time.",
    );
    fireEvent.change(screen.getByTestId("event-editor-end"), {
      target: { value: "2026-12-14T10:00" },
    });
    await waitFor(() => expect(save.disabled).toBe(false));
    await user.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------------- agenda ---------------------------------- */

describe("AgendaView type rendering", () => {
  const event = mkEvent({ id: "e-1", title: "Coaching call", type: "meeting" });
  const baseProps = {
    range: {
      start: startOfDay(new Date(2026, 11, 13)),
      end: startOfDay(new Date(2027, 0, 12)),
    },
  };

  test("the first resolved row renders its glyph, label and colour", () => {
    render(
      <AgendaView
        {...baseProps}
        occurrences={[eventSpan(event) as Occurrence]}
        tasks={[]}
        calendarOf={() => ({ name: WORK.name, color: WORK.color })}
        typeOf={() => ({
          name: "Meeting",
          glyph: "👥",
          color: "#6b7280",
        })}
        onSelectEvent={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", { name: /Coaching call/ });
    expect(row.textContent).toContain("👥");
    expect(row.textContent).toContain("Meeting");
    // The colour bar stays calendar-based: --c carries the calendar colour.
    expect((row as HTMLElement).getAttribute("style")).toContain(WORK.color);
  });

  test("an id the rows never listed keeps the raw rendering", () => {
    render(
      <AgendaView
        {...baseProps}
        occurrences={[eventSpan(event) as Occurrence]}
        tasks={[]}
        calendarOf={() => null}
        typeOf={() => null}
        onSelectEvent={vi.fn()}
      />,
    );
    const row = screen.getByRole("button", { name: /Coaching call/ });
    expect(row.textContent).toContain("meeting");
    expect(row.textContent).not.toContain("Meeting");
  });
});

/* ------------------------------ type manager ----------------------------- */

describe("EventTypeManager within the calendar surface", () => {
  /**
   * Mounts CalendarView behind an owner that mirrors the Kanban surface's
   * Task 5 wiring: the type rows AND their load/error state live in the
   * harness (surviving re-renders), the retry refetches through the mocked
   * api, and the saved-view trio is wired so both panels can open.
   */
  function mountSurface(
    options: {
      /** Rows the harness starts with; a failed load keeps these last-good. */
      initialTypes?: EventType[];
      /** Mirrors TaskBoard: the vocabulary loads with the bundled range read. */
      loadOnMount?: boolean;
      /** api.listEventTypes fails this many times before resolving. */
      failsFirstLoads?: number;
    } = {},
    viewProps: Partial<Parameters<typeof CalendarView>[0]> = {},
  ) {
    const onConfigChange = vi.fn();
    const onAnchorChange = vi.fn();
    let listCalls = 0;
    const listEventTypes = vi
      .spyOn(api, "listEventTypes")
      .mockImplementation(async () => {
        listCalls += 1;
        if (
          options.failsFirstLoads !== undefined &&
          listCalls <= options.failsFirstLoads
        )
          throw new Error("Event types could not be loaded.");
        return BUILTIN_EVENT_TYPES;
      });
    function OwnerHarness() {
      const [types, setTypes] = useState<EventType[]>(
        options.initialTypes ?? [],
      );
      const [typesError, setTypesError] = useState("");
      const [saved, setSaved] = useState<CalendarSavedViewState>({
        active: null,
        draft: null,
      });
      // The harness's own bundled fetch (TaskBoard loads the vocabulary with
      // every range read): a rejection records exactly the read failure the
      // retry then repairs.
      useEffect(() => {
        if (!options.loadOnMount) return;
        api
          .listEventTypes()
          .then((rows) => {
            setTypes(rows);
            setTypesError("");
          })
          .catch((e) =>
            setTypesError(
              (e as Error).message || "Event types could not be loaded.",
            ),
          );
      }, []);
      return (
        <CalendarView
          anchor={startOfDay(new Date())}
          viewConfig={{ layout: "month", calendars: [WORK] }}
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
          events={[mkEvent({ id: "e-1", title: "Standup" })]}
          tasks={[mkTask("t1", "Team sync")]}
          eventTypes={types}
          typesError={typesError || undefined}
          onTypesChange={setTypes}
          onTypesRetry={() => {
            api
              .listEventTypes()
              .then((rows) => {
                setTypes(rows);
                setTypesError("");
              })
              .catch((e) => setTypesError((e as Error).message));
          }}
          onAnchorChange={onAnchorChange}
          onConfigChange={onConfigChange}
          {...viewProps}
        />
      );
    }
    render(<OwnerHarness />);
    return { onConfigChange, onAnchorChange, listEventTypes };
  }

  test("the manager lists the seeded rows and never fetches while closed", async () => {
    const { listEventTypes } = mountSurface({
      initialTypes: BUILTIN_EVENT_TYPES,
    });
    const user = userEvent.setup();
    expect(listEventTypes).not.toHaveBeenCalled();
    expect(screen.queryByTestId("type-panel")).toBeNull();

    await user.click(screen.getByTestId("calendar-types-toggle"));
    const panel = await screen.findByTestId("type-panel");
    const rows = within(panel).getByTestId("event-type-rows");
    for (const row of BUILTIN_EVENT_TYPES)
      expect(
        within(rows).getByTestId(`event-type-row-${row.id}`),
      ).toBeTruthy();
    // Built-ins cannot be removed: the row says so instead of hiding it.
    const meetingDelete = within(rows).getByLabelText(
      "Delete event type Meeting",
    ) as HTMLButtonElement;
    expect(meetingDelete.disabled).toBe(true);
    expect(meetingDelete.title).toContain("Builtin event types cannot be removed");
    // Reading the list is the store's job, not the panel's: no new fetches.
    expect(listEventTypes).not.toHaveBeenCalled();
    expect(within(panel).getByText("6 built-in · 0 custom")).toBeTruthy();
  });

  test("a failed vocabulary load shows error + retry and recovers everywhere", async () => {
    const user = userEvent.setup();
    mountSurface({ loadOnMount: true, failsFirstLoads: 1 });
    await user.click(screen.getByTestId("calendar-types-toggle"));
    const panel = await screen.findByTestId("type-panel");
    // An unavailable list never poses as loaded-empty: the error carries a
    // Retry and the fake "Loading…" placeholder is gone.
    const error = await screen.findByTestId("event-types-error");
    expect(error.textContent).toContain("Event types could not be loaded.");
    expect(within(panel).getByTestId("event-types-retry")).toBeTruthy();
    expect(screen.queryByText("Loading event types…")).toBeNull();
    // The header and the error block both say it: nothing loaded.
    expect(
      within(panel).getAllByText("Event types could not be loaded.").length,
    ).toBeGreaterThanOrEqual(1);
    expect(within(panel).queryByTestId("event-type-row-meeting")).toBeNull();

    // Retry resolves the vocabulary: the manager rows, the builder
    // checkboxes and the editor selector all read the recovered list.
    await user.click(within(panel).getByTestId("event-types-retry"));
    await waitFor(() =>
      expect(
        within(panel).getByTestId("event-type-row-meeting"),
      ).toBeTruthy(),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("event-types-error")).toBeNull(),
    );
    expect(within(panel).getByText("6 built-in · 0 custom")).toBeTruthy();

    await user.click(screen.getByTestId("calendar-views-toggle"));
    const builder = await screen.findByTestId("view-builder");
    await waitFor(() =>
      expect(within(builder).getByTestId("view-type-meeting")).toBeTruthy(),
    );
    expect(
      within(builder).queryByText(
        "Event types could not be loaded; existing type filters still apply. Retry from the Event types panel.",
      ),
    ).toBeNull();
  });

  test("a failed creation keeps every entered value through network and validation refusals", async () => {
    const user = userEvent.setup();
    const custom: EventType = {
      id: "type-coaching",
      name: "Coaching",
      glyph: "🎯",
      color: "#16a34a",
      duration: 45,
      revision: 1,
      builtin: false,
    };
    const createEventType = vi
      .spyOn(api, "createEventType")
      /** 1. a transport-level failure is as non-destructive as a 400. */
      .mockRejectedValueOnce(new Error("The API is unreachable."))
      /** 2. a realistic validation refusal of the entered colour. */
      .mockRejectedValueOnce(
        new ApiError(400, "color must be a #rrggbb hex colour", {
          error: "color must be a #rrggbb hex colour",
        }),
      )
      /** 3. the corrected submission lands. */
      .mockResolvedValueOnce(custom);
    mountSurface({ initialTypes: BUILTIN_EVENT_TYPES });
    await user.click(screen.getByTestId("calendar-types-toggle"));
    await screen.findByTestId("type-panel");

    await user.type(screen.getByTestId("event-type-new-name"), "Coaching");
    await user.type(screen.getByTestId("event-type-new-glyph"), "🎯");
    await user.type(screen.getByTestId("event-type-new-color"), "#badhex");
    await user.type(screen.getByTestId("event-type-new-duration"), "45");
    await user.click(screen.getByTestId("event-type-create"));

    // Network failure: every field keeps its value for retrying.
    await waitFor(() => expect(createEventType).toHaveBeenCalledTimes(1));
    const networkError = await screen.findByTestId("event-types-error");
    expect(networkError.textContent).toContain("The API is unreachable.");
    const keepAll = () => {
      expect(
        (screen.getByTestId("event-type-new-name") as HTMLInputElement).value,
      ).toBe("Coaching");
      expect(
        (screen.getByTestId("event-type-new-glyph") as HTMLInputElement).value,
      ).toBe("🎯");
      expect(
        (screen.getByTestId("event-type-new-color") as HTMLInputElement).value,
      ).toBe("#badhex");
      expect(
        (screen.getByTestId("event-type-new-duration") as HTMLInputElement)
          .value,
      ).toBe("45");
    };
    keepAll();
    expect(screen.queryByTestId(`event-type-row-${custom.id}`)).toBeNull();

    // Validation failure: still nothing cleared, and the 400 wording shows.
    await user.click(screen.getByTestId("event-type-create"));
    await waitFor(() => expect(createEventType).toHaveBeenCalledTimes(2));
    const validationError = await screen.findByTestId("event-types-error");
    expect(validationError.textContent).toContain(
      "color must be a #rrggbb hex colour",
    );
    keepAll();

    // A realistic correction — fix the colour, then the same form succeeds
    // and ALL four fields clear exactly once, only on success.
    await user.clear(screen.getByTestId("event-type-new-color"));
    await user.type(screen.getByTestId("event-type-new-color"), "#16a34a");
    await user.click(screen.getByTestId("event-type-create"));
    await waitFor(() => expect(createEventType).toHaveBeenCalledTimes(3));
    await screen.findByTestId(`event-type-row-${custom.id}`);
    await waitFor(() => {
      expect(
        (screen.getByTestId("event-type-new-name") as HTMLInputElement).value,
      ).toBe("");
      expect(
        (screen.getByTestId("event-type-new-glyph") as HTMLInputElement).value,
      ).toBe("");
      expect(
        (screen.getByTestId("event-type-new-color") as HTMLInputElement).value,
      ).toBe("");
      expect(
        (screen.getByTestId("event-type-new-duration") as HTMLInputElement)
          .value,
      ).toBe("");
    });
    expect(screen.queryByTestId("event-types-error")).toBeNull();
  });

  test("a custom type is created and only deletable once unused", async () => {
    const user = userEvent.setup();
    const custom: EventType = {
      id: "type-coaching",
      name: "Coaching",
      glyph: "🎯",
      color: "#16a34a",
      duration: 45,
      revision: 1,
      builtin: false,
    };
    const createEventType = vi
      .spyOn(api, "createEventType")
      .mockResolvedValue(custom);
    mountSurface({ initialTypes: BUILTIN_EVENT_TYPES });
    await user.click(screen.getByTestId("calendar-types-toggle"));
    await screen.findByTestId("type-panel");

    await user.type(screen.getByTestId("event-type-new-name"), "Coaching");
    await user.type(screen.getByTestId("event-type-new-glyph"), "🎯");
    await user.type(screen.getByTestId("event-type-new-duration"), "45");
    await user.click(screen.getByTestId("event-type-create"));

    await waitFor(() => expect(createEventType).toHaveBeenCalledTimes(1));
    expect(createEventType).toHaveBeenCalledWith({
      name: "Coaching",
      glyph: "🎯",
      duration: 45,
    });
    // The created row joins the list through the owner's handler...
    const row = await screen.findByTestId(`event-type-row-${custom.id}`);
    expect(row.textContent).toContain("Coaching");
    expect(row.textContent).toContain("45 min");

    // The in-use guard surfaces exactly as the store words it.
    const deleteEventType = vi
      .spyOn(api, "deleteEventType")
      .mockRejectedValue(
        new ApiError(
          409,
          "This event type is not actually in use — mocked refusal",
          { error: "refusal", code: "type-in-use" },
        ),
      );
    const deleteButton = within(row).getByLabelText(
      "Delete event type Coaching",
    );
    await user.click(deleteButton); // arm
    await user.click(
      within(row).getByLabelText("Confirm delete event type Coaching"),
    );
    const error = await screen.findByTestId("event-types-error");
    expect(error.textContent).toContain("mocked refusal");
    deleteEventType.mockRestore();

    // Unused, the two-step delete sends the row's revision and removes it.
    const deleteResolved = vi
      .spyOn(api, "deleteEventType")
      .mockResolvedValue({ id: custom.id });
    await user.click(within(row).getByLabelText("Delete event type Coaching"));
    await user.click(
      within(row).getByLabelText("Confirm delete event type Coaching"),
    );
    await waitFor(() => {
      expect(deleteResolved).toHaveBeenCalledWith(custom);
    });
    await waitFor(() =>
      expect(screen.queryByTestId(`event-type-row-${custom.id}`)).toBeNull(),
    );
    expect(screen.queryByTestId("event-types-error")).toBeNull();
  });
});
