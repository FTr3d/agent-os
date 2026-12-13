import { randomUUID } from "node:crypto";
import type {
  Calendar,
  CalendarKind,
  CalendarSettings,
  Event,
  EventStatus,
  Task,
} from "../shared/types.js";
import { ApiError, required, Store } from "./store.js";

/** The spec's calendar kinds. "deadline" is a system kind, never created here. */
export const CALENDAR_KINDS: CalendarKind[] = [
  "local",
  "imported",
  "deadline",
];
/** ICS vocabulary; locally created events default to "confirmed". */
export const EVENT_STATUSES: EventStatus[] = [
  "tentative",
  "confirmed",
  "cancelled",
];
/** Spec default mapping: the due date ends the row, a 30-minute block. */
const DEFAULT_SETTINGS: CalendarSettings = {
  deadlinePosition: "end",
  deadlineMinutes: 30,
};
const DEFAULT_COLOR = "#6b7280";
/**
 * Fields the remote feed owns. Writes to these against an imported calendar's
 * event are refused with 409; the local link fields (`task_id`, `note_path`)
 * stay writable. `allowRemote` (the ICS re-import seam, Task 6) lifts exactly
 * this restriction — no HTTP route passes it.
 */
export const REMOTE_EVENT_FIELDS = [
  "uid",
  "title",
  "description",
  "location",
  "starts_at",
  "ends_at",
  "all_day",
  "timezone",
  "rrule",
  "exdates",
  "rdates",
  "recurrence_id",
  "status",
  "type",
  "source",
  "etag",
] as const;

const stamp = () => new Date().toISOString();

const hexColor = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.trim()))
    throw new ApiError(400, `${name} must be a #rrggbb hex colour`);
  return value.trim();
};

const instant = (value: unknown, name: string): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    Number.isNaN(Date.parse(value))
  )
    throw new ApiError(400, `${name} must be a parseable date or datetime`);
  return value;
};

const optionalText = (value: unknown, name: string): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ApiError(400, `${name} must be text`);
  return value.trim() ? value : null;
};

const textArray = (value: unknown, name: string): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
    throw new ApiError(400, `${name} must be a list of strings`);
  return value;
};

const rule = (value: unknown): string | null => {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new ApiError(400, "rrule must be text");
  return value;
};

const statusOf = (value: unknown): EventStatus => {
  if (value === undefined || value === null) return "confirmed";
  if (
    typeof value !== "string" ||
    !EVENT_STATUSES.includes(value as EventStatus)
  )
    throw new ApiError(
      400,
      `status must be one of ${EVENT_STATUSES.join(", ")}`,
    );
  return value as EventStatus;
};

/** `Intl` zone probe; an environment without ICU data falls back to a text check. */
const zonesSupported = (() => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: "UTC" });
    return true;
  } catch {
    return false;
  }
})();

const timeZone = (value: unknown): string => {
  const tz = typeof value === "string" && value.trim() ? value.trim() : "UTC";
  if (zonesSupported) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      throw new ApiError(
        400,
        `timezone must be an IANA zone name, received ${tz}`,
      );
    }
  }
  return tz;
};

const eventSettings = (
  value: unknown,
  base: CalendarSettings,
): CalendarSettings => {
  if (value === undefined || value === null) return { ...base };
  if (typeof value !== "object" || Array.isArray(value))
    throw new ApiError(400, "settings must be an object");
  const body = value as Record<string, unknown>;
  const position =
    body.deadlinePosition === undefined
      ? base.deadlinePosition
      : body.deadlinePosition;
  if (position !== "end" && position !== "start")
    throw new ApiError(400, "deadlinePosition must be end or start");
  const minutes =
    body.deadlineMinutes === undefined
      ? base.deadlineMinutes
      : body.deadlineMinutes;
  if (minutes !== 15 && minutes !== 30 && minutes !== 60)
    throw new ApiError(400, "deadlineMinutes must be 15, 30 or 60");
  return { deadlinePosition: position, deadlineMinutes: minutes };
};

const typeOf = (value: unknown): string => {
  if (value === undefined || value === null) return "meeting";
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, "type must be text");
  return value.trim();
};

const sourceOf = (value: unknown): string => {
  if (value === undefined || value === null) return "local";
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, "source must be text");
  return value;
};

/** Feed rows compare structurally: a same-value write is never a refusal. */
const sameRemote = (provided: unknown, current: unknown): boolean =>
  provided === current ||
  (Array.isArray(provided) &&
    Array.isArray(current) &&
    provided.length === current.length &&
    provided.every((v, i) => v === current[i]));

export class Calendars {
  constructor(private store: Store) {}
  list(): Promise<Calendar[]> {
    return this.store.json<Calendar[]>("calendars", []);
  }
  async get(id: string): Promise<Calendar | null> {
    return (await this.list()).find((calendar) => calendar.id === id) ?? null;
  }
  async require(id: string): Promise<Calendar> {
    const calendar = await this.get(id);
    if (!calendar) throw new ApiError(404, "Calendar not found");
    return calendar;
  }
  async create(body: Record<string, unknown>): Promise<Calendar> {
    const name = required(body.name, "name");
    const kind = this.kind(body.kind === undefined ? "local" : body.kind);
    // The Deadlines calendar is system-seeded later in the plan; it is never
    // created through this surface (spec: toggleable, never importable).
    if (kind === "deadline")
      throw new ApiError(
        400,
        "The Deadlines calendar is a system calendar and cannot be created",
      );
    const calendar: Calendar = {
      id: randomUUID(),
      name,
      color:
        body.color === undefined || body.color === null
          ? DEFAULT_COLOR
          : hexColor(body.color, "color"),
      kind,
      // An imported feed is read-only by definition; a local calendar may be
      // marked read-only explicitly.
      read_only: kind === "imported" ? true : body.read_only === true,
      settings: eventSettings(body.settings, DEFAULT_SETTINGS),
    };
    await this.store.putJson("calendars", [...(await this.list()), calendar]);
    return calendar;
  }
  async update(id: string, body: Record<string, unknown>): Promise<Calendar> {
    const calendar = await this.require(id);
    // kind and read_only follow the calendar's origin and are never patchable.
    const next: Calendar = {
      ...calendar,
      name: body.name === undefined ? calendar.name : required(body.name, "name"),
      color:
        body.color === undefined ? calendar.color : hexColor(body.color, "color"),
      settings: eventSettings(body.settings, calendar.settings),
    };
    await this.store.putJson(
      "calendars",
      (await this.list()).map((entry) => (entry.id === id ? next : entry)),
    );
    return next;
  }
  async remove(id: string): Promise<{ id: string }> {
    const calendar = await this.require(id);
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar cannot be removed",
        "deadline-readonly",
      );
    // Cascade: rows of a removed calendar never linger in the events store.
    const events = await this.store.json<Event[]>("events", []);
    await this.store.putJson(
      "events",
      events.filter((event) => event.calendar_id !== id),
    );
    await this.store.putJson(
      "calendars",
      (await this.list()).filter((entry) => entry.id !== id),
    );
    return { id };
  }
  private kind(value: unknown): CalendarKind {
    if (
      typeof value !== "string" ||
      !CALENDAR_KINDS.includes(value as CalendarKind)
    )
      throw new ApiError(400, "kind must be local, imported or deadline");
    return value as CalendarKind;
  }
}

export class Events {
  constructor(
    private store: Store,
    private calendars: Calendars,
  ) {}

  /**
   * Range filtering keeps every event overlapping [from, to] — the view asks
   * for what it can see. Instants compare numerically, so date-only all-day
   * rows and offset datetimes measure the same timeline.
   */
  async list(options: Record<string, unknown> = {}): Promise<Event[]> {
    let events = await this.store.json<Event[]>("events", []);
    if (typeof options.calendar === "string")
      events = events.filter((event) => event.calendar_id === options.calendar);
    if (typeof options.type === "string")
      events = events.filter((event) => event.type === options.type);
    if (typeof options.q === "string" && options.q.trim()) {
      const q = options.q.toLowerCase();
      events = events.filter(
        (event) =>
          event.title.toLowerCase().includes(q) ||
          event.description.toLowerCase().includes(q) ||
          event.location.toLowerCase().includes(q),
      );
    }
    const from = this.bound(options.from, "from");
    const to = this.bound(options.to, "to");
    if (from !== null || to !== null)
      events = events.filter((event) => {
        const start = Date.parse(event.starts_at);
        const end = Date.parse(event.ends_at);
        if (Number.isNaN(start) || Number.isNaN(end)) return false;
        if (from !== null && end < from) return false;
        if (to !== null && start > to) return false;
        return true;
      });
    return events.sort(
      (a, b) =>
        Date.parse(a.starts_at) - Date.parse(b.starts_at) ||
        a.title.localeCompare(b.title),
    );
  }
  async get(id: string): Promise<Event> {
    const event = (await this.store.json<Event[]>("events", [])).find(
      (entry) => entry.id === id,
    );
    if (!event) throw new ApiError(404, "Event not found");
    return event;
  }
  async create(body: Record<string, unknown>): Promise<Event> {
    const calendar = await this.calendars.require(
      required(body.calendar_id, "calendar_id"),
    );
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar accepts no manual events",
        "deadline-readonly",
      );
    if (calendar.read_only)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    const startsAt = instant(body.starts_at, "starts_at");
    const endsAt = instant(body.ends_at, "ends_at");
    if (Date.parse(endsAt) < Date.parse(startsAt))
      throw new ApiError(400, "ends_at must not start before starts_at");
    const taskId = await this.assertTask(body.task_id);
    const now = stamp();
    const event: Event = {
      id: randomUUID(),
      calendar_id: calendar.id,
      uid: optionalText(body.uid, "uid") ?? randomUUID(),
      title: required(body.title, "title"),
      description: typeof body.description === "string" ? body.description : "",
      location: typeof body.location === "string" ? body.location : "",
      starts_at: startsAt,
      ends_at: endsAt,
      all_day: body.all_day === true,
      timezone: timeZone(body.timezone),
      rrule: rule(body.rrule),
      exdates: textArray(body.exdates, "exdates"),
      rdates: textArray(body.rdates, "rdates"),
      recurrence_id: optionalText(body.recurrence_id, "recurrence_id"),
      status: statusOf(body.status),
      type: typeOf(body.type),
      source: sourceOf(body.source),
      etag: optionalText(body.etag, "etag"),
      revision: 1,
      task_id: taskId,
      note_path: optionalText(body.note_path, "note_path"),
      created_at: now,
      updated_at: now,
    };
    await this.store.putJson("events", [
      ...(await this.store.json<Event[]>("events", [])),
      event,
    ]);
    return event;
  }
  /**
   * Revision-checked patch. Imported calendars reject remote-field writes
   * with 409 (same-value writes pass: a client resending the row it holds is
   * not a feed write-back); `options.allowRemote` is the feed re-import seam
   * (Task 6) and is reachable only from the server side.
   */
  async update(
    id: string,
    body: Record<string, unknown>,
    options: { allowRemote?: boolean } = {},
  ): Promise<Event> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    const calendar = await this.calendars.require(event.calendar_id);
    const imported = calendar.kind === "imported";
    if (imported && !options.allowRemote)
      for (const field of REMOTE_EVENT_FIELDS)
        if (field in body && !sameRemote(body[field], event[field]))
          throw new ApiError(
            409,
            "Remote fields of an imported event are read-only",
            "imported-readonly",
          );
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "The Deadlines calendar accepts no manual events",
        "deadline-readonly",
      );
    // An imported calendar's writes are governed by the remote-field rule
    // above (same-value/local-field writes pass); only its own kind is exempt
    // from the blanket read-only gate.
    if (calendar.read_only && !imported)
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    if (event.revision !== body.revision)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    const next: Event = {
      ...event,
      revision: event.revision + 1,
      updated_at: stamp(),
    };
    if (body.title !== undefined) next.title = required(body.title, "title");
    if (body.description !== undefined) {
      if (typeof body.description !== "string")
        throw new ApiError(400, "description must be text");
      next.description = body.description;
    }
    if (body.location !== undefined) {
      if (typeof body.location !== "string")
        throw new ApiError(400, "location must be text");
      next.location = body.location;
    }
    if (body.all_day !== undefined) {
      if (typeof body.all_day !== "boolean")
        throw new ApiError(400, "all_day must be a boolean");
      next.all_day = body.all_day;
    }
    if (body.timezone !== undefined) next.timezone = timeZone(body.timezone);
    if (body.rrule !== undefined) next.rrule = rule(body.rrule);
    if (body.exdates !== undefined)
      next.exdates = textArray(body.exdates, "exdates");
    if (body.rdates !== undefined)
      next.rdates = textArray(body.rdates, "rdates");
    if (body.recurrence_id !== undefined)
      next.recurrence_id = optionalText(body.recurrence_id, "recurrence_id");
    if (body.status !== undefined) next.status = statusOf(body.status);
    if (body.type !== undefined) next.type = typeOf(body.type);
    if (body.task_id !== undefined) next.task_id = await this.assertTask(body.task_id);
    if (body.note_path !== undefined)
      next.note_path = optionalText(body.note_path, "note_path");
    if (body.starts_at !== undefined)
      next.starts_at = instant(body.starts_at, "starts_at");
    if (body.ends_at !== undefined)
      next.ends_at = instant(body.ends_at, "ends_at");
    if (Date.parse(next.ends_at) < Date.parse(next.starts_at))
      throw new ApiError(400, "ends_at must not start before starts_at");
    if (options.allowRemote) {
      if (body.uid !== undefined) next.uid = required(body.uid, "uid");
      if (body.source !== undefined) next.source = sourceOf(body.source);
      if (body.etag !== undefined) next.etag = optionalText(body.etag, "etag");
    }
    await this.store.putJson(
      "events",
      events.map((entry) => (entry.id === id ? next : entry)),
    );
    return next;
  }
  async remove(id: string, expected: unknown): Promise<{ id: string }> {
    const events = await this.store.json<Event[]>("events", []);
    const event = events.find((entry) => entry.id === id);
    if (!event) throw new ApiError(404, "Event not found");
    const calendar = await this.calendars.require(event.calendar_id);
    if (calendar.kind === "deadline")
      throw new ApiError(
        409,
        "Deadline rows clear through the task's due date",
        "deadline-readonly",
      );
    // An imported row may be deleted (the feed refresh re-creates it); a
    // read-only local calendar refuses every manual removal.
    if (calendar.read_only && calendar.kind !== "imported")
      throw new ApiError(
        409,
        "This calendar is read-only",
        "calendar-readonly",
      );
    if (event.revision !== expected)
      throw new ApiError(
        409,
        "Event changed. Reload before retrying.",
        "event-changed",
      );
    await this.store.putJson(
      "events",
      events.filter((entry) => entry.id !== id),
    );
    return { id };
  }
  private bound(value: unknown, name: string): number | null {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || Number.isNaN(Date.parse(value)))
      throw new ApiError(400, `${name} must be a parseable date or datetime`);
    return Date.parse(value);
  }
  private async assertTask(value: unknown): Promise<string | null> {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string") throw new ApiError(400, "task_id must be text");
    const tasks = await this.store.json<Task[]>("tasks", []);
    if (!tasks.some((task) => task.id === value))
      throw new ApiError(400, "task_id does not match an existing task");
    return value;
  }
}
