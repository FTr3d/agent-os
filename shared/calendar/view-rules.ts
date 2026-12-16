/**
 * Saved-view field rules and the per-field version diff (calendar-surface
 * plan, Task 4).
 *
 * Browser-safe: no node imports, no server imports. `makeViewRules` binds
 * every throwing validator to the caller's error raiser — the server raises
 * `ApiError`s (domain/calendar surface pattern), the demo double raises its
 * own identical-shape failures — so the HTTP route and `src/client/demo-views.ts`
 * enforce the same contract and cannot drift. The two rules below stay with
 * the field truth they guard:
 *
 * - a View's `config` is one object the client may patch partially: any
 *   provided field replaces the stored one, and an ABSENT field keeps the
 *   stored value — including the id lists, where an explicit empty array is
 *   the documented way to clear a filter and an absent key preserves it.
 * - `diffViewFields` is the one diff the version-history UI and both test
 *   suites (server + demo) read: raw values are compared (so a literal
 *   "(empty)" string or a comma inside one type id is never formatted into
 *   equality with a different value), and only changed values are formatted
 *   for display.
 */
import type { Raise } from "./due-date.js";
import type {
  ViewConfig,
  ViewHours,
  ViewLayout,
  ViewVersion,
} from "../types.js";

export type { Raise };

export const VIEW_LAYOUTS: ViewLayout[] = ["month", "week", "day", "agenda"];
export const VIEW_DENSITIES = ["comfortable", "compact"] as const;

/**
 * Plan default for a fresh view: the renderer's 07:00–22:00 working window,
 * no filters — every calendar, every type, no search, all events.
 */
export const DEFAULT_VIEW_CONFIG: ViewConfig = {
  calendars: [],
  types: [],
  search: "",
  hours: { start: 7, end: 22 },
  linkedOnly: false,
  density: "comfortable",
};

export function makeViewRules(raise: Raise) {
  const requiredText = (value: unknown, name: string): string => {
    if (typeof value !== "string" || !value.trim())
      raise(400, `${name} is required`);
    return value;
  };
  const text = (value: unknown, name: string): string => {
    if (typeof value !== "string") raise(400, `${name} must be text`);
    return value;
  };
  const layout = (value: unknown): ViewLayout => {
    if (
      typeof value !== "string" ||
      !VIEW_LAYOUTS.includes(value as ViewLayout)
    )
      raise(400, `layout must be one of ${VIEW_LAYOUTS.join(", ")}`);
    return value as ViewLayout;
  };
  const defaultLayout = (value: unknown): ViewLayout =>
    value === undefined || value === null ? "month" : layout(value);
  /**
   * Opaque string id lists (calendars, types). Absent keeps the base list —
   * an explicit empty array is how a caller clears the filter; anything not
   * an array of strings is refused.
   */
  const idList = (value: unknown, base: string[], name: string): string[] => {
    if (value === undefined || value === null) return [...base];
    if (!Array.isArray(value) || value.some((v) => typeof v !== "string"))
      raise(400, `${name} must be a list of string ids`);
    return value;
  };
  const boundary = (value: unknown, label: string): number => {
    if (typeof value !== "number" || !Number.isInteger(value))
      raise(400, `hours.${label} must be a whole hour between 0 and 24`);
    if (value < 0 || value > 24)
      raise(400, `hours.${label} must be between 0 and 24`);
    return value;
  };
  const hours = (value: unknown, base: ViewHours): ViewHours => {
    if (value === undefined || value === null) return { ...base };
    if (typeof value !== "object" || Array.isArray(value))
      raise(400, "hours must be an object");
    const body = value as Record<string, unknown>;
    const start =
      body.start === undefined ? base.start : boundary(body.start, "start");
    const end = body.end === undefined ? base.end : boundary(body.end, "end");
    if (start >= end) raise(400, "hours.start must be earlier than hours.end");
    return { start, end };
  };
  const density = (
    value: unknown,
    base: ViewConfig["density"],
  ): ViewConfig["density"] => {
    if (value === undefined || value === null) return base;
    if (
      typeof value !== "string" ||
      !VIEW_DENSITIES.includes(value as ViewConfig["density"])
    )
      raise(400, `density must be one of ${VIEW_DENSITIES.join(", ")}`);
    return value as ViewConfig["density"];
  };
  const searchOf = (value: unknown, base: string): string =>
    value === undefined || value === null ? base : text(value, "config.search");
  const linkedOnlyOf = (value: unknown, base: boolean): boolean => {
    if (value === undefined || value === null) return base;
    if (typeof value !== "boolean")
      raise(400, "config.linkedOnly must be a boolean");
    return value;
  };
  /** Whole-config merge: provided fields replace, absent fields keep `base`. */
  const config = (value: unknown, base: ViewConfig): ViewConfig => {
    if (value === undefined || value === null) return { ...base };
    if (typeof value !== "object" || Array.isArray(value))
      raise(400, "config must be an object");
    const body = value as Record<string, unknown>;
    const next: ViewConfig = {
      calendars: idList(body.calendars, base.calendars, "config.calendars"),
      types: idList(body.types, base.types, "config.types"),
      search: searchOf(body.search, base.search),
      hours: hours(body.hours, base.hours),
      linkedOnly: linkedOnlyOf(body.linkedOnly, base.linkedOnly),
      density: density(body.density, base.density),
    };
    return next;
  };
  return {
    requiredText,
    text,
    layout,
    defaultLayout,
    idList,
    hours,
    density,
    config,
  };
}

/**
 * Shape check for a stored/parsed config row. The demo state loader needs a
 * predicate (it must reject, not raise), so the raising rules and this check
 * share the field vocabulary here — boundaries and ordering included, so a
 * corrupted stored row is refused rather than guessed into a working value.
 */
export function isValidViewConfig(value: unknown): value is ViewConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const config = value as ViewConfig;
  const listOk = (ids: unknown) =>
    Array.isArray(ids) && ids.every((id) => typeof id === "string");
  return (
    listOk(config.calendars) &&
    listOk(config.types) &&
    typeof config.search === "string" &&
    typeof config.hours === "object" &&
    config.hours !== null &&
    Number.isSafeInteger(config.hours.start) &&
    Number.isSafeInteger(config.hours.end) &&
    config.hours.start >= 0 &&
    config.hours.start <= 24 &&
    config.hours.end >= 0 &&
    config.hours.end <= 24 &&
    config.hours.start < config.hours.end &&
    typeof config.linkedOnly === "boolean" &&
    VIEW_DENSITIES.includes(config.density)
  );
}

/** Reader-facing rendering of one stored value; "(empty)" for nothing. */
export function formatViewValue(value: unknown): string {
  if (Array.isArray(value)) return value.length ? value.join(", ") : "(empty)";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "string") return value === "" ? "(empty)" : value;
  return String(value);
}

const pad = (hour: number) => `${hour}`.padStart(2, "0");
/** Working window shown as `09:00–17:00` in diffs and history rows. */
export function formatViewHours(hours: ViewHours): string {
  return `${pad(hours.start)}:00–${pad(hours.end)}:00`;
}

export type ViewFieldChange = { field: string; from: string; to: string };

/** The empty search filter renders as "(empty)"; a literal value stays raw. */
const searchDisplay = (value: unknown): string =>
  value === "" ? "(empty)" : String(value);

/**
 * Per-field diff between two version snapshots (or a snapshot and the live
 * view row, which the store always keeps equal to the newest snapshot).
 * Raw values are compared — never their formatted strings, so `""` versus a
 * literal `"(empty)"` search and `["a, b"]` versus `["a","b"]` both show as
 * changes even when the display strings collide — and only changed fields
 * are listed, in a stable order: name, layout, then the config fields.
 */
export function diffViewFields(
  from: Pick<ViewVersion, "name" | "layout" | "config">,
  to: Pick<ViewVersion, "name" | "layout" | "config">,
): ViewFieldChange[] {
  const rawEqual = (a: unknown, b: unknown): boolean =>
    JSON.stringify(a) === JSON.stringify(b);
  const changes: ViewFieldChange[] = [];
  const consider = (
    field: string,
    fromValue: unknown,
    toValue: unknown,
    display: (value: unknown) => string = formatViewValue,
  ): void => {
    if (rawEqual(fromValue, toValue)) return;
    changes.push({ field, from: display(fromValue), to: display(toValue) });
  };
  consider("name", from.name, to.name, String);
  consider("layout", from.layout, to.layout, String);
  consider("calendars", from.config.calendars, to.config.calendars);
  consider("types", from.config.types, to.config.types);
  consider("search", from.config.search, to.config.search, searchDisplay);
  consider("hours", from.config.hours, to.config.hours, (value) =>
    formatViewHours(value as ViewHours),
  );
  consider("linkedOnly", from.config.linkedOnly, to.config.linkedOnly);
  consider("density", from.config.density, to.config.density, String);
  return changes;
}
