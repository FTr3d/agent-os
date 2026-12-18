// @vitest-environment jsdom
/**
 * The recurrence editor and series scopes (calendar plan Task 8): the visual
 * builder composes daily/weekly/monthly/yearly, interval, weekdays, COUNT and
 * UNTIL; the Advanced raw RRULE field takes over for hand-written rules; the
 * shared engine validates the built rule in the event's own context and the
 * failing token shows inline; series members open the scope dialog ("this"
 * event, "this and future", "all") and dispatch through `onSeriesSave` —
 * "all" carrying the edited rule but never a projection's times. Stored
 * exception rows edit like plain rows, and an owner without `onSeriesSave`
 * keeps the read-only seam.
 */
import React from "react";
import { chooseCalendarOption } from "../helpers/calendar-select";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EventEditor } from "../../src/components/calendar/EventEditor";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";
import { api } from "../../src/client/api";
import { expandEvent } from "../../shared/calendar/recurrence";
import { startOfDay, dayKey } from "../../src/components/calendar/date";
import { BUILTIN_EVENT_TYPES } from "../../shared/types";
import type { Calendar, Event } from "../../shared/types";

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
const EDITOR_CALENDARS = [{ id: WORK.id, name: WORK.name }];

/** The editor's fixed start (a Monday, 09:00 UTC so the UTC wall clock holds). */
const STARTS_AT = "2026-03-09T09:00:00Z";

function mkEvent(
  overrides: Partial<Event> & Pick<Event, "id" | "title">,
): Event {
  return {
    calendar_id: WORK.id,
    uid: "uid-" + overrides.id,
    description: "",
    location: "",
    starts_at: STARTS_AT,
    ends_at: "2026-03-09T10:00:00Z",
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

const renderNew = () =>
  render(
    <EventEditor
      request={{ mode: "new", startsAt: STARTS_AT }}
      calendars={EDITOR_CALENDARS}
      eventTypes={BUILTIN_EVENT_TYPES}
      onCancel={vi.fn()}
      onSave={vi.fn()}
    />,
  );

describe("the recurrence builder", () => {
  test("a weekly pattern with interval, weekdays and a count composes its RRULE", async () => {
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
    await chooseCalendarOption(user, "event-editor-rec-freq", /Weekly/);
    // The anchor's own weekday seeds the selection (Mar 9 2026 is a Monday).
    expect(
      screen.getByTestId("event-editor-rec-wd-MO").getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.change(screen.getByTestId("event-editor-rec-interval"), {
      target: { value: "2" },
    });
    await user.click(screen.getByTestId("event-editor-rec-wd-WE"));
    await user.click(screen.getByTestId("event-editor-rec-end-count"));
    fireEvent.change(screen.getByTestId("event-editor-rec-count"), {
      target: { value: "5" },
    });
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5",
    );
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].timezone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    expect(onSave.mock.calls[0][0].rrule).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=5",
    );
  });

  test("monthly, yearly and until modes compose their stored forms", async () => {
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
    await chooseCalendarOption(user, "event-editor-rec-freq", /Monthly/);
    await user.click(screen.getByTestId("event-editor-rec-monthly-weekday"));
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=MONTHLY;BYDAY=1MO",
    );
    await user.click(screen.getByTestId("event-editor-rec-end-until"));
    fireEvent.change(screen.getByTestId("event-editor-rec-until"), {
      target: { value: "2026-06-30" },
    });
    // The timed rule's UNTIL serializes as the zone's end-of-day in compact
    // UTC — for a UTC-anchored event that is deterministic in any host zone.
    // The editor assembles the stored rule in its own part order (FREQ, BY*,
    // COUNT, UNTIL), which the listing pipeline reads in any order.
    const rule = screen.getByTestId("event-editor-rec-rule").textContent ?? "";
    expect(rule).toBe("FREQ=MONTHLY;BYDAY=1MO;UNTIL=20260630T235959Z");
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave.mock.calls[0][0].rrule).toBe(rule);

    await user.click(screen.getByTestId("event-editor-rec-end-never"));
    await chooseCalendarOption(user, "event-editor-rec-freq", /Yearly/);
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=9",
    );
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(onSave.mock.calls[1][0].rrule).toBe(
      "FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=9",
    );
  });

  test("selecting a pattern that does not repeat keeps the plain payload", async () => {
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
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave.mock.calls[0][0].rrule).toBeUndefined();
  });

  test("the Advanced raw field is authoritative and an invalid token shows inline", async () => {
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
    await chooseCalendarOption(user, "event-editor-rec-freq", /Advanced/);
    const raw = screen.getByTestId("event-editor-rec-raw") as HTMLInputElement;
    expect(raw.value).toBe(""); // nothing built yet — the field starts empty
    fireEvent.change(raw, { target: { value: "FREQ=WEEKLY;BYDAY=XY" } });
    const failure = screen.getByTestId("event-editor-rrule-error");
    expect(failure.textContent).toContain("BYDAY");
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.change(raw, {
      target: { value: "FREQ=DAILY;COUNT=3" },
    });
    expect(screen.queryByTestId("event-editor-rrule-error")).toBeNull();
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].rrule).toBe("FREQ=DAILY;COUNT=3");
  });

  test("the rule validates in the event's context, not just the grammar", async () => {
    const user = userEvent.setup();
    renderNew();
    await user.type(screen.getByTestId("event-editor-title"), "Fair day");
    await user.click(screen.getByTestId("event-editor-all-day"));
    await chooseCalendarOption(user, "event-editor-rec-freq", /Advanced/);
    fireEvent.change(screen.getByTestId("event-editor-rec-raw"), {
      target: { value: "FREQ=MINUTELY" },
    });
    // A sub-daily rule cannot drive an all-day series — the trial knows the
    // event's day kind, and the failure names FREQ.
    expect(
      screen.getByTestId("event-editor-rrule-error").textContent,
    ).toContain("FREQ");
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("the series editor", () => {
  const OCCURRENCE = mkEvent({
    id: "e-series",
    title: "Weekly review",
    rrule: "FREQ=WEEKLY;BYDAY=MO", // the master's rule rides every projection
    recurrence_id: "2026-03-16T09:00:00Z",
    starts_at: "2026-03-16T09:00:00Z",
    ends_at: "2026-03-16T10:00:00Z",
  });

  test("a series member opens the scope dialog and 'this' dispatches an exception", async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    const onSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "edit", event: OCCURRENCE }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={onSave}
        onSeriesSave={onSeriesSave}
      />,
    );
    // The dialog is the only save affordance; the master is never PATCHed.
    expect(screen.getByTestId("event-editor-series")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
    await user.click(screen.getByTestId("event-editor-series-save"));
    expect(onSave).not.toHaveBeenCalled();
    expect(onSeriesSave).toHaveBeenCalledTimes(1);
    const value = onSeriesSave.mock.calls[0][0];
    expect(value.scope).toBe("this");
    expect(value.occurrence).toBe("2026-03-16T09:00:00Z");
    expect(value.title).toBe("Weekly review");
    // "this" carries this occurrence's shape (the form started from the
    // row); the round-trip restores the stored instants in any host zone.
    expect(Date.parse(value.starts_at)).toBe(
      Date.parse("2026-03-16T09:00:00Z"),
    );
    expect(Date.parse(value.ends_at)).toBe(Date.parse("2026-03-16T10:00:00Z"));
    expect(value.all_day).toBe(false);
  });

  test("'this and future' dispatches the split scope on the same occurrence token", async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "edit", event: OCCURRENCE }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={onSeriesSave}
      />,
    );
    await user.click(screen.getByTestId("series-scope-future"));
    expect(screen.getByTestId("event-editor-series-save").textContent).toBe(
      "Save this and future",
    );
    await user.click(screen.getByTestId("event-editor-series-save"));
    expect(onSeriesSave).toHaveBeenCalledTimes(1);
    expect(onSeriesSave.mock.calls[0][0].scope).toBe("future");
    expect(onSeriesSave.mock.calls[0][0].rrule).toBeUndefined();
  });

  test('"Does not repeat" on "all" also clears scheduled additions', async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    const master = mkEvent({
      id: "e-master-rdates",
      title: "Ad hoc",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
      rdates: ["2026-03-20T09:00:00Z"],
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: master }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={onSeriesSave}
        seriesMaster={master}
        seriesMasterLoad="ready"
      />,
    );
    await user.click(screen.getByTestId("series-scope-all"));
    await chooseCalendarOption(
      user,
      "event-editor-rec-freq",
      /Does not repeat/,
    );
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0];
    // An omitted rdates list would keep the series expanding on those dates.
    expect(value.rrule).toBeNull();
    expect(value.rdates).toEqual([]);
  });

  test("'all' sends the edited rule and never the projection's times", async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "edit", event: OCCURRENCE }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={onSeriesSave}
        seriesMaster={OCCURRENCE}
        seriesMasterLoad="ready"
      />,
    );
    await user.click(screen.getByTestId("series-scope-all"));
    // The builder seeds from the master's stored rule and shows inline.
    expect(screen.getByTestId("event-editor-recurrence")).toBeTruthy();
    expect(
      (screen.getByTestId("event-editor-start") as HTMLInputElement).disabled,
    ).toBe(true); // the projection's times belong to "this event"
    fireEvent.change(screen.getByTestId("event-editor-rec-interval"), {
      target: { value: "2" },
    });
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
    );
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0];
    expect(value.scope).toBe("all");
    expect(value.rrule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO");
    expect(value.starts_at).toBeUndefined();
    expect(value.ends_at).toBeUndefined();
  });

  test("an existing exception row (no rule of its own) edits like a plain row", async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    const onSave = vi.fn();
    const exception = mkEvent({
      id: "e-exception",
      title: "Moved review",
      rrule: null,
      recurrence_id: "2026-03-16T09:00:00Z",
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: exception }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={onSave}
        onSeriesSave={onSeriesSave}
      />,
    );
    expect(screen.queryByTestId("event-editor-series")).toBeNull();
    expect(screen.getByTestId("event-editor-save")).toBeTruthy();
    await user.click(screen.getByTestId("event-editor-save"));
    expect(onSeriesSave).not.toHaveBeenCalled();
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  test("a rule-less series member keeps 'future' disabled with its reason", async () => {
    const user = userEvent.setup();
    const onSeriesSave = vi.fn();
    const additions = mkEvent({
      id: "e-additions",
      title: "Ad hoc",
      rrule: null,
      rdates: ["2026-03-09T09:00:00Z"],
      recurrence_id: "2026-03-09T09:00:00Z",
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: additions }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={onSeriesSave}
      />,
    );
    const future = screen.getByTestId(
      "series-scope-future",
    ) as HTMLButtonElement;
    expect(future.disabled).toBe(false); // selectable…
    expect(future.title).toContain("no recurrence rule to split"); // …with a reason
    await user.click(future);
    await user.click(screen.getByTestId("event-editor-series-save"));
    // The save route refuses without an rrule, so nothing dispatches.
    expect(onSeriesSave).not.toHaveBeenCalled();
  });

  test("an unwired owner keeps the read-only series seam", () => {
    render(
      <EventEditor
        request={{ mode: "edit", event: OCCURRENCE }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(
      screen.getByTestId("event-editor-series-lock").textContent,
    ).toContain("recurring series");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
    expect(screen.queryByTestId("event-editor-series")).toBeNull();
  });
});

/* --------------------------------------------------------------- *
 * Rule round-trips (review round 1, finding 1): a stored rule the
 * visual controls cannot express losslessly falls back to the Advanced
 * raw field, an untouched "all" save preserves it, and the rebuilt
 * occurrence set never changes. The builder anchors on the FETCHED
 * master, not the occurrence projection.
 * --------------------------------------------------------------- */

const AMSTERDAM = "Europe/Amsterdam";

function seriesEditor(
  master: Event,
  onSeriesSave: (value: unknown) => void,
  projection: Event = master,
): { user: ReturnType<typeof userEvent.setup> } {
  const user = userEvent.setup();
  render(
    <EventEditor
      request={{ mode: "edit", event: projection }}
      calendars={EDITOR_CALENDARS}
      eventTypes={BUILTIN_EVENT_TYPES}
      onCancel={vi.fn()}
      onSave={vi.fn()}
      onSeriesSave={onSeriesSave as never}
      seriesMaster={master}
    />,
  );
  return { user };
}

describe("rule round-trips with the fetched master anchor", () => {
  test("a weekly rule carrying BYMONTH falls back to Advanced; an untouched save sends no rule", async () => {
    const master = mkEvent({
      id: "e-master",
      title: "Mondays of March",
      rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=3;COUNT=5",
      recurrence_id: null,
      starts_at: "2026-03-09T09:00:00Z",
      ends_at: "2026-03-09T10:00:00Z",
      timezone: "UTC",
    });
    const onSeriesSave = vi.fn();
    const { user } = seriesEditor(master, onSeriesSave);
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    // A seeded simple mode would have dropped BYMONTH; Advanced holds it
    // verbatim — and the UNTOUCHED save sends no rule at all, so the
    // server keeps the original byte-for-byte (round 2).
    await user.click(screen.getByTestId("event-editor-series-save"));
    expect(onSeriesSave).toHaveBeenCalledTimes(1);
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    expect("rrule" in value).toBe(false);
    // The rule preview shows the untouched raw rule.
    expect(screen.queryByTestId("event-editor-rec-interval")).toBeNull();
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=WEEKLY;BYDAY=MO;BYMONTH=3;COUNT=5",
    );
  });

  test("MONTHLY BYDAY on a foreign weekday keeps the raw field and the stored rule", async () => {
    const master = mkEvent({
      id: "e-master",
      title: "First Tuesdays (anchored on a Monday)",
      rrule: "FREQ=MONTHLY;BYDAY=1TU;COUNT=5",
      recurrence_id: null,
      starts_at: "2026-03-09T09:00:00Z", // Monday anchor, Tuesdays selected
      ends_at: "2026-03-09T10:00:00Z",
      timezone: "UTC",
    });
    const onSeriesSave = vi.fn();
    const { user } = seriesEditor(master, onSeriesSave);
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    // Untouched: no rule in the payload; the raw field stays verbatim.
    expect("rrule" in value).toBe(false);
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=MONTHLY;BYDAY=1TU;COUNT=5",
    );
  });

  test("a split head's UTC cutoff stays raw and the untouched save preserves its boundary", async () => {
    const master = mkEvent({
      id: "e-head",
      title: "Old series",
      rrule: "FREQ=WEEKLY;UNTIL=20260323T075959Z;BYDAY=MO",
      recurrence_id: null,
      starts_at: "2026-03-09T09:00:00+01:00",
      ends_at: "2026-03-09T10:00:00+01:00",
      timezone: AMSTERDAM,
    });
    const onSeriesSave = vi.fn();
    const { user } = seriesEditor(master, onSeriesSave);
    // The untouched title-only save sends NO rule — the stored cutoff
    // still excludes the Mar 23 instance.
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    expect("rrule" in value).toBe(false);
    // The still-stored rule expands to exactly the original set.
    const saved = expandEvent(
      {
        ...master,
        rrule: value.rrule ?? "FREQ=WEEKLY;UNTIL=20260323T075959Z;BYDAY=MO",
      },
      "2026-01-01T00:00:00Z",
      "2026-07-01T00:00:00Z",
    ).map((row) => row.starts_at);
    expect(saved).toEqual([
      "2026-03-09T09:00:00+01:00",
      "2026-03-16T09:00:00+01:00",
    ]);
    expect(saved.some((at) => at.startsWith("2026-03-23"))).toBe(false);
  });

  test("the builder re-seeds on the fetched master, never the projection's day", async () => {
    const master = mkEvent({
      id: "e-master",
      title: "Monthly on the 10th",
      rrule: "FREQ=MONTHLY;BYMONTHDAY=10;COUNT=5",
      recurrence_id: null,
      starts_at: "2026-03-10T09:00:00Z",
      ends_at: "2026-03-10T10:00:00Z",
      timezone: "UTC",
    });
    // A projection of a LATER instance: anchoring on it would rebuild the
    // rule around the 17th; the master's own day must drive the builder.
    const projection = mkEvent({
      ...master,
      starts_at: "2026-03-17T09:00:00Z",
      ends_at: "2026-03-17T10:00:00Z",
      recurrence_id: "2026-03-17T09:00:00Z",
    });
    const { user } = seriesEditor(master, vi.fn(), projection);
    await user.click(screen.getByTestId("series-scope-all"));
    // The seeded lossless draft is visible: simple monthly on the master's
    // day, with the master's own COUNT carried through untouched.
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=MONTHLY;BYMONTHDAY=10;COUNT=5",
    );
  });

  test("an untouched all save omits rrule so the stored rule is preserved exactly", async () => {
    const master = mkEvent({
      id: "e-master",
      title: "Weekly (implicit)",
      rrule: "FREQ=WEEKLY",
      recurrence_id: null,
      starts_at: "2026-03-10T09:00:00Z", // Tuesday
      ends_at: "2026-03-10T10:00:00Z",
      timezone: "UTC",
    });
    const onSeriesSave = vi.fn();
    const { user } = seriesEditor(master, onSeriesSave);
    // The lossless seed still maps the implicit rule onto its anchor's
    // weekday for the VISUAL — but an untouched save must send no rule at
    // all: the server keeps `FREQ=WEEKLY` byte-for-byte.
    expect(
      (screen.getByTestId("event-editor-rec-freq") as HTMLButtonElement).value,
    ).toBe("WEEKLY");
    expect(
      screen.getByTestId("event-editor-rec-wd-TU").getAttribute("aria-pressed"),
    ).toBe("true");
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    expect("rrule" in value).toBe(false);
  });

  test("a touched all save still builds the edited rule", async () => {
    const master = mkEvent({
      id: "e-master",
      title: "Weekly (implicit)",
      rrule: "FREQ=WEEKLY",
      recurrence_id: null,
      starts_at: "2026-03-10T09:00:00Z", // Tuesday
      ends_at: "2026-03-10T10:00:00Z",
      timezone: "UTC",
    });
    const onSeriesSave = vi.fn();
    const { user } = seriesEditor(master, onSeriesSave);
    // A deliberate edit (the interval) rebuilds the rule from the master's
    // anchor — the set is implicit ≡ explicit for the new interval.
    fireEvent.change(screen.getByTestId("event-editor-rec-interval"), {
      target: { value: "2" },
    });
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    expect(value.rrule).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU");
  });

  test("a failed master fetch keeps the rule raw-original and untouched", async () => {
    const user = userEvent.setup();
    const master = mkEvent({
      id: "e-year",
      title: "Yearly kick-off",
      rrule: "FREQ=YEARLY;COUNT=3",
      rdates: ["2026-02-17T09:00:00Z"],
      recurrence_id: null,
      starts_at: "2026-01-10T09:00:00Z",
      ends_at: "2026-01-10T10:00:00Z",
      timezone: "UTC",
    });
    // The February scheduled addition's projection, with the master fetch
    // rejected (TaskBoard leaves no row behind): the projection's February
    // date must never seed a BYMONTH=2 rewrite of a January series.
    const projection = mkEvent({
      ...master,
      starts_at: "2026-02-17T09:00:00Z",
      ends_at: "2026-02-17T10:00:00Z",
      recurrence_id: "2026-02-17T09:00:00Z",
    });
    const onSeriesSave = vi.fn();
    render(
      <EventEditor
        request={{ mode: "edit", event: projection }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={onSeriesSave}
        seriesMasterLoad="failed"
      />,
    );
    await user.click(screen.getByTestId("series-scope-all"));
    // The degraded rule area: honest note, no visual reconstruction, the
    // raw field holds the ORIGINAL rule verbatim.
    expect(screen.getByTestId("event-editor-rec-unresolved")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-rec-freq")).toBeNull();
    const raw = screen.getByTestId("event-editor-rec-raw") as HTMLInputElement;
    expect(raw.value).toBe("FREQ=YEARLY;COUNT=3");
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=YEARLY;COUNT=3",
    );
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as { rrule?: string };
    // The title-only save sends no rule: the stored schedule is preserved.
    expect("rrule" in value).toBe(false);
  });

  test("an in-flight master fetch blocks the all-scope save with an honest note", async () => {
    const user = userEvent.setup();
    const projection = mkEvent({
      id: "e-proj",
      title: "Yearly kick-off",
      rrule: "FREQ=YEARLY;COUNT=3",
      rdates: ["2026-02-17T09:00:00Z"],
      starts_at: "2026-02-17T09:00:00Z",
      ends_at: "2026-02-17T10:00:00Z",
      recurrence_id: "2026-02-17T09:00:00Z",
      timezone: "UTC",
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: projection }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={vi.fn()}
        onSeriesSave={vi.fn()}
        seriesMasterLoad="loading"
      />,
    );
    await user.click(screen.getByTestId("series-scope-all"));
    expect(screen.getByTestId("event-editor-rec-loading")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-rec-freq")).toBeNull();
    const seriesSave = screen.getByTestId(
      "event-editor-series-save",
    ) as HTMLButtonElement;
    expect(seriesSave.disabled).toBe(true);
    expect(seriesSave.title).toContain("Loading the series");
  });
});

/* --------------------------------------------------------------- *
 * Constraint validation (review round 1, finding 4): unusable
 * interval/COUNT/UNTIL values block the save with their own inline
 * message instead of dropping the constraint and building an
 * unlimited series.
 * --------------------------------------------------------------- */

describe("draft constraint validation", () => {
  test("a cleared, zero, negative or fractional COUNT blocks the save", async () => {
    const user = userEvent.setup();
    renderNew();
    await user.type(screen.getByTestId("event-editor-title"), "Standup");
    await chooseCalendarOption(user, "event-editor-rec-freq", /Daily/);
    await user.click(screen.getByTestId("event-editor-rec-end-count"));
    for (const value of ["", "0", "-2", "2.5"]) {
      fireEvent.change(screen.getByTestId("event-editor-rec-count"), {
        target: { value },
      });
      expect(
        (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(
        screen.getByTestId("event-editor-rrule-error").textContent,
      ).toContain("whole number");
      expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe("—");
    }
    // A valid value clears the error and flows into the built rule.
    fireEvent.change(screen.getByTestId("event-editor-rec-count"), {
      target: { value: "3" },
    });
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=DAILY;COUNT=3",
    );
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  test("missing or unusable UNTIL dates and bad intervals block the save", async () => {
    const user = userEvent.setup();
    renderNew();
    await user.type(screen.getByTestId("event-editor-title"), "Standup");
    await chooseCalendarOption(user, "event-editor-rec-freq", /Daily/);
    await user.click(screen.getByTestId("event-editor-rec-end-until"));
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByTestId("event-editor-rrule-error").textContent,
    ).toContain("Choose the date");
    await user.click(screen.getByTestId("event-editor-rec-end-count"));
    await user.click(screen.getByTestId("event-editor-rec-end-never"));
    for (const interval of ["0", "-1", "1.5"]) {
      fireEvent.change(screen.getByTestId("event-editor-rec-interval"), {
        target: { value: interval },
      });
      expect(
        (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
      ).toBe(true);
      expect(
        screen.getByTestId("event-editor-rrule-error").textContent,
      ).toContain("whole number");
    }
    fireEvent.change(screen.getByTestId("event-editor-rec-interval"), {
      target: { value: "2" },
    });
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByTestId("event-editor-rec-rule").textContent).toBe(
      "FREQ=DAILY;INTERVAL=2",
    );
  });
});

/* --------------------------------------------------------------- *
 * "All"-scope kind lock (review round 1, finding 8): when the
 * projection's times do not ride, its day kind does not either — the
 * all-day toggle locks with the same reason, and the save payload
 * carries no all_day at all.
 * --------------------------------------------------------------- */

describe("the all-scope kind lock", () => {
  test("both kind directions keep the all-day toggle locked on projections", async () => {
    const onSeriesSave = vi.fn();
    const allDay = mkEvent({
      id: "e-allday",
      title: "Quiet day",
      all_day: true,
      starts_at: "2026-03-11",
      ends_at: "2026-03-11",
      rrule: "FREQ=DAILY;COUNT=5",
      recurrence_id: "2026-03-11",
    });
    const { user: first } = seriesEditor(allDay, onSeriesSave);
    await first.click(screen.getByTestId("series-scope-all"));
    expect(
      (screen.getByTestId("event-editor-all-day") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(screen.getByTestId("event-editor-all-day").title).toContain(
      "Times stay with each occurrence",
    );
    cleanup();
    const timed = mkEvent({
      id: "e-timed",
      title: "Meeting",
      all_day: false,
      starts_at: "2026-03-11T09:00:00Z",
      ends_at: "2026-03-11T10:00:00Z",
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      recurrence_id: "2026-03-11T09:00:00Z",
    });
    const { user: second } = seriesEditor(timed, onSeriesSave);
    await second.click(screen.getByTestId("series-scope-all"));
    expect(
      (screen.getByTestId("event-editor-all-day") as HTMLInputElement).disabled,
    ).toBe(true);
  });

  test("an all-scope save from a projection sends neither times nor all_day", async () => {
    const onSeriesSave = vi.fn();
    const projection = mkEvent({
      id: "e-proj",
      title: "Meeting",
      all_day: false,
      starts_at: "2026-03-11T09:00:00Z",
      ends_at: "2026-03-11T10:00:00Z",
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      recurrence_id: "2026-03-11T09:00:00Z",
    });
    const { user } = seriesEditor(projection, onSeriesSave);
    await user.click(screen.getByTestId("series-scope-all"));
    await user.type(screen.getByTestId("event-editor-location"), "Zaal");
    await user.click(screen.getByTestId("event-editor-series-save"));
    const value = onSeriesSave.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(value)).not.toContain("all_day");
    expect(Object.keys(value)).not.toContain("starts_at");
    expect(Object.keys(value)).not.toContain("ends_at");
    // While a master row (its own stored times) does send them.
    cleanup();
    const masterRow = mkEvent({
      id: "e-master",
      title: "Meeting series",
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      recurrence_id: null,
    });
    const onMasterSave = vi.fn();
    const { user: third } = seriesEditor(masterRow, onMasterSave);
    await third.click(screen.getByTestId("event-editor-series-save"));
    const masterValue = onMasterSave.mock.calls[0][0] as Record<
      string,
      unknown
    >;
    expect(masterValue.all_day).toBe(false);
    expect(typeof masterValue.starts_at).toBe("string");
  });
});

test.each([false, true])(
  "preserves untouched fall-back timestamps (series %s)",
  (series) => {
    const starts_at = "2026-11-01T01:30:12.345-05:00";
    const ends_at = "2026-11-01T02:30:54.321-05:00";
    const event = mkEvent({
      id: "fold",
      title: "Original",
      starts_at,
      ends_at,
      timezone: "America/New_York",
      ...(series ? { rrule: "FREQ=WEEKLY", recurrence_id: starts_at } : {}),
    });
    const save = vi.fn();
    render(
      <EventEditor
        request={{ mode: "edit", event }}
        calendars={EDITOR_CALENDARS}
        eventTypes={BUILTIN_EVENT_TYPES}
        onCancel={vi.fn()}
        onSave={save}
        onSeriesSave={save}
      />,
    );
    fireEvent.change(screen.getByTestId("event-editor-title"), {
      target: { value: "Renamed" },
    });
    const button = screen.getByTestId(
      series ? "event-editor-series-save" : "event-editor-save",
    );
    fireEvent.click(button);
    expect(save.mock.calls[0][0]).toMatchObject({
      title: "Renamed",
      starts_at,
      ends_at,
    });
    const changed = "2026-11-02T14:30";
    fireEvent.change(screen.getByTestId("event-editor-end"), {
      target: { value: changed },
    });
    fireEvent.click(button);
    expect(save.mock.calls[1][0]).toMatchObject({
      starts_at,
      ends_at: new Date(changed).toISOString(),
    });
  },
);
