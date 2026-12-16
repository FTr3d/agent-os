// @vitest-environment jsdom
/**
 * Import UI (calendar plan Task 6). The panel offers a name, an .ics file
 * picker or a feed URL with provider help, renders the feed's outcome (or
 * failure) inline, and lists imported calendars with their RO badge. The
 * event editor opens feed-owned rows read-only with its own explanation,
 * and the TaskBoard wires the "Import a calendar" CTA to the panel while a
 * bundle refresh picks up the snapshot.
 */
import React from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../../src/client/api";
import { EventEditor } from "../../src/components/calendar/EventEditor";
import { ImportCalendar } from "../../src/components/calendar/ImportCalendar";
import { TaskBoard } from "../../src/components/kanban/TaskBoard";
import type { Calendar, Event } from "../../shared/types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/* ------------------------------- fixtures ------------------------------- */

const LOCAL: Calendar = {
  id: "c-local",
  name: "Work",
  color: "#6aa6ff",
  kind: "local",
  revision: 1,
  read_only: false,
  settings: { deadlinePosition: "end", deadlineMinutes: 30 },
};

const IMPORTED: Calendar = {
  id: "c-feed",
  name: "Offsite feed",
  color: "#6b7280",
  kind: "imported",
  revision: 1,
  read_only: true,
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
    calendar_id: LOCAL.id,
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

const IMPORT_RESULT = {
  calendar: IMPORTED,
  imported: 2,
  updated: 1,
  skipped: 0,
};

/* --------------------------- ImportCalendar ------------------------------ */

describe("ImportCalendar", () => {
  test("renders name, file picker, URL field, provider help and the RO list", () => {
    render(
      <ImportCalendar
        calendars={[LOCAL, IMPORTED]}
        onCancel={vi.fn()}
        onImport={vi.fn()}
      />,
    );
    expect(screen.getByTestId("import-name")).toBeTruthy();
    expect(screen.getByTestId("import-file")).toBeTruthy();
    expect(screen.getByTestId("import-url")).toBeTruthy();
    const help = screen.getByTestId("import-help");
    expect(help.textContent).toContain("Google Calendar");
    expect(help.textContent).toContain("Outlook");
    expect(help.textContent).toContain("iCloud");
    // Every read-only calendar shows with its RO badge; local ones do not.
    const feedRow = screen.getByTestId("imported-calendar-c-feed");
    expect(feedRow.textContent).toContain("Offsite feed");
    expect(feedRow.textContent).toContain("RO");
    expect(screen.queryByTestId("imported-calendar-c-local")).toBeNull();
  });

  test("an empty RO list says so instead of posing as imported feeds", () => {
    render(
      <ImportCalendar calendars={[]} onCancel={vi.fn()} onImport={vi.fn()} />,
    );
    expect(screen.getByTestId("imported-none")).toBeTruthy();
  });

  test("submitting a URL hands {name, url} over and shows the outcome", async () => {
    const user = userEvent.setup();
    const onImport = vi.fn().mockResolvedValue(IMPORT_RESULT);
    render(
      <ImportCalendar calendars={[]} onCancel={vi.fn()} onImport={onImport} />,
    );
    await user.type(screen.getByTestId("import-name"), "Team feed");
    await user.type(
      screen.getByTestId("import-url"),
      "https://example.com/team.ics",
    );
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0][0]).toEqual({
      name: "Team feed",
      url: "https://example.com/team.ics",
    });
    const result = screen.getByTestId("import-result");
    expect(result.textContent).toContain("Imported 2");
    expect(result.textContent).toContain("updated 1");
    expect(result.textContent).toContain("skipped 0");
  });

  test("a picked file submits its text content and suggests the name", async () => {
    const user = userEvent.setup();
    const onImport = vi.fn().mockResolvedValue(IMPORT_RESULT);
    render(
      <ImportCalendar calendars={[]} onCancel={vi.fn()} onImport={onImport} />,
    );
    const file = new File(
      ["BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"],
      "team-hours.ics",
      { type: "text/calendar" },
    );
    fireEvent.change(screen.getByTestId("import-file"), {
      target: { files: [file] },
    });
    // The name placeholder adopts the file name while the field stays free.
    expect(
      (screen.getByTestId("import-name") as HTMLInputElement).placeholder,
    ).toBe("team-hours");
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0][0]).toEqual({
      name: "team-hours",
      content: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n",
    });
  });

  test("a failed import surfaces the error and keeps the panel usable", async () => {
    const user = userEvent.setup();
    const onImport = vi
      .fn()
      .mockRejectedValue(
        new Error("The file is not a valid iCalendar (ICS) feed"),
      );
    render(
      <ImportCalendar calendars={[]} onCancel={vi.fn()} onImport={onImport} />,
    );
    await user.type(
      screen.getByTestId("import-url"),
      "https://example.com/broken.ics",
    );
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("import-error").textContent).toContain(
        "not a valid iCalendar",
      ),
    );
    expect(screen.queryByTestId("import-result")).toBeNull();
    // The panel did not lock up: the submit control is live again.
    expect(
      (screen.getByTestId("import-submit") as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  test("submit stays disabled without a file or URL; cancel hands back", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <ImportCalendar calendars={[]} onCancel={onCancel} onImport={vi.fn()} />,
    );
    expect(
      (screen.getByTestId("import-submit") as HTMLButtonElement).disabled,
    ).toBe(true);
    await user.click(screen.getByTestId("import-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test("a failed file read surfaces an error and unlocks the panel", async () => {
    const user = userEvent.setup();
    const onImport = vi.fn();
    render(
      <ImportCalendar calendars={[]} onCancel={vi.fn()} onImport={onImport} />,
    );
    const file = new File(["BEGIN:VCALENDAR"], "broken.ics", {
      type: "text/calendar",
    });
    fireEvent.change(screen.getByTestId("import-file"), {
      target: { files: [file] },
    });
    // The FileReader itself fails (device gone, unreadable bytes): the
    // panel must show the alert and release busy, never lock up.
    const readSpy = vi
      .spyOn(FileReader.prototype, "readAsText")
      .mockImplementation(function (this: FileReader) {
        queueMicrotask(() => {
          this.dispatchEvent(new Event("error"));
        });
      });
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("import-error").textContent).toContain(
        "could not be read",
      ),
    );
    expect(onImport).not.toHaveBeenCalled();
    // Retry is live again and Cancel still works.
    expect(
      (screen.getByTestId("import-submit") as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (screen.getByTestId("import-cancel") as HTMLButtonElement).disabled,
    ).toBe(false);
    readSpy.mockRestore();
  });
});

/* ----------------------------- EventEditor ------------------------------ */

describe("EventEditor read-only lock", () => {
  test("an imported event opens read-only with the explanation, no save", () => {
    const feedEvent = mkEvent({
      id: "feed-1",
      title: "Feed row",
      calendar_id: IMPORTED.id,
    });
    render(
      <EventEditor
        request={{ mode: "edit", event: feedEvent }}
        calendars={[LOCAL, IMPORTED]}
        eventTypes={[]}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(
      screen.getByTestId("event-editor-readonly-lock").textContent,
    ).toContain("imported (read-only) calendar");
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).disabled,
    ).toBe(true);
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
    expect(screen.queryByTestId("event-editor-series-lock")).toBeNull();
  });

  test("a local event in the same list stays editable", () => {
    render(
      <EventEditor
        request={{
          mode: "edit",
          event: mkEvent({ id: "local-1", title: "Mine" }),
        }}
        calendars={[LOCAL, IMPORTED]}
        eventTypes={[]}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("event-editor-readonly-lock")).toBeNull();
    expect(screen.getByTestId("event-editor-save")).toBeTruthy();
    expect(
      (screen.getByTestId("event-editor-title") as HTMLInputElement).disabled,
    ).toBe(false);
  });

  test("an explicitly read-only local calendar locks too", () => {
    const locked: Calendar = { ...LOCAL, id: "c-locked", read_only: true };
    render(
      <EventEditor
        request={{
          mode: "edit",
          event: mkEvent({
            id: "locked-1",
            title: "Locked row",
            calendar_id: locked.id,
          }),
        }}
        calendars={[locked]}
        eventTypes={[]}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByTestId("event-editor-readonly-lock")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
  });

  test("a new event only offers writable local calendars (mixed list)", () => {
    render(
      <EventEditor
        request={{ mode: "new", startsAt: "2026-12-14T09:00:00Z" }}
        calendars={[IMPORTED, LOCAL]}
        eventTypes={[]}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    const selector = screen.getByTestId(
      "event-editor-calendar",
    ) as HTMLButtonElement;
    // The imported row is not offered and never the default destination.
    expect(selector.value).toBe(LOCAL.id);
    expect(selector.textContent).not.toContain("Offsite feed");
    expect(
      screen.queryByTestId("event-editor-no-writable-calendar"),
    ).toBeNull();
    expect(screen.getByTestId("event-editor-save")).toBeTruthy();
  });

  test("an import-only setup explains itself and cannot save a new event", () => {
    render(
      <EventEditor
        request={{ mode: "new", startsAt: "2026-12-14T09:00:00Z" }}
        calendars={[IMPORTED]}
        eventTypes={[]}
        onCancel={vi.fn()}
        onSave={vi.fn()}
      />,
    );
    expect(
      screen.getByTestId("event-editor-no-writable-calendar").textContent,
    ).toContain("read-only");
    expect(screen.queryByTestId("event-editor-calendar")).toBeNull();
    // The save affordance is present but disabled — no guaranteed-409 create.
    expect(
      (screen.getByTestId("event-editor-save") as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

/* ------------------------------ TaskBoard ------------------------------- */

describe("TaskBoard import wiring", () => {
  test("the CTA opens the panel; a finished import refreshes the bundle", async () => {
    const user = userEvent.setup();
    const today = "2026-12-15";
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([LOCAL]);
    vi.spyOn(api, "listEvents").mockResolvedValue([]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue([]);
    const importCalendar = vi
      .spyOn(api, "importCalendar")
      .mockResolvedValue({ ...IMPORT_RESULT, calendar: IMPORTED });
    const listCalendars = vi.spyOn(api, "listCalendars");

    render(<TaskBoard view="calendar" />);
    expect(await screen.findByTestId("calendar-view")).toBeTruthy();
    // Task 6 wired the import seam: the CTA is live and the seam hint is
    // gone (create/select were wired in Task 5).
    expect(screen.queryByTestId("calendar-seam-hint")).toBeNull();
    const cta = screen.getByRole("button", { name: "Import a calendar" });
    expect((cta as HTMLButtonElement).disabled).toBe(false);

    await user.click(cta);
    expect(screen.getByTestId("import-calendar")).toBeTruthy();

    await user.type(
      screen.getByTestId("import-url"),
      `https://example.com/${today}.ics`,
    );
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() => expect(importCalendar).toHaveBeenCalledTimes(1));
    expect(importCalendar.mock.calls[0][0]).toEqual({
      name: today,
      url: `https://example.com/${today}.ics`,
    });
    // The outcome is visible and the bundle refresh was requested.
    await waitFor(() =>
      expect(screen.getByTestId("import-result").textContent).toContain(
        "Imported 2",
      ),
    );
    await waitFor(() =>
      expect(listCalendars.mock.calls.length).toBeGreaterThan(1),
    );

    // Closing returns to the plain calendar.
    await user.click(screen.getByTestId("import-cancel"));
    expect(screen.queryByTestId("import-calendar")).toBeNull();
  });

  test("selecting an event from an imported calendar opens the editor locked", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([IMPORTED]);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({ id: "feed-row", title: "Feed row", calendar_id: IMPORTED.id }),
    ]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue([]);
    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    await user.click(screen.getByText("Feed row"));
    const editor = await screen.findByTestId("event-editor");
    expect(editor.getAttribute("aria-label")).toBe("Edit event");
    expect(screen.getByTestId("event-editor-readonly-lock")).toBeTruthy();
    expect(screen.queryByTestId("event-editor-save")).toBeNull();
  });

  test("the toolbar Import action re-imports with events visible, across close and reopen", async () => {
    const user = userEvent.setup();
    vi.spyOn(api, "tasks").mockResolvedValue([]);
    vi.spyOn(api, "listCalendars").mockResolvedValue([IMPORTED]);
    vi.spyOn(api, "listEvents").mockResolvedValue([
      mkEvent({ id: "feed-row", title: "Feed row", calendar_id: IMPORTED.id }),
    ]);
    vi.spyOn(api, "listEventTypes").mockResolvedValue([]);
    const importCalendar = vi
      .spyOn(api, "importCalendar")
      .mockResolvedValue({ ...IMPORT_RESULT, calendar: IMPORTED });

    render(<TaskBoard view="calendar" />);
    await screen.findByTestId("calendar-view");
    // A populated calendar: the toolbar action is the reachable import.
    expect(screen.getByText("Feed row")).toBeTruthy();

    await user.click(screen.getByTestId("calendar-import-toggle"));
    expect(screen.getByTestId("import-calendar")).toBeTruthy();
    await user.type(
      screen.getByTestId("import-url"),
      "https://example.com/team.ics",
    );
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() =>
      expect(screen.getByTestId("import-result").textContent).toContain(
        "Imported 2",
      ),
    );
    await user.click(screen.getByTestId("import-cancel"));
    expect(screen.queryByTestId("import-calendar")).toBeNull();

    // Re-open and re-import while the events stay on the calendar.
    await user.click(screen.getByTestId("calendar-import-toggle"));
    expect(screen.getByTestId("import-calendar")).toBeTruthy();
    await user.type(
      screen.getByTestId("import-url"),
      "https://example.com/again.ics",
    );
    await user.click(screen.getByTestId("import-submit"));
    await waitFor(() => expect(importCalendar.mock.calls).toHaveLength(2));
    expect(importCalendar.mock.calls[1][0]).toEqual({
      name: "again",
      url: "https://example.com/again.ics",
    });
    expect(screen.getByText("Feed row")).toBeTruthy();
  });
});
