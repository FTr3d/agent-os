/* ------------------------------------------------------------------ *
 * ICS import (calendar-surface plan, Task 6)
 *
 * `POST /api/calendars/import` turns an uploaded file or a fetched feed into
 * a read-only snapshot calendar: the calendar is found or created by name
 * among the `imported` rows, feed rows dedupe on UID (+ RECURRENCE-ID for
 * series exceptions), and a re-import refreshes matching rows through the
 * server-side `allowRemote` seam while NEVER deleting rows the feed no
 * longer lists — a partial or cropped parse can only ever add or update.
 *
 * The node side of this module is the fetch (scheme/host guards, manual
 * redirects re-checked at every hop, bounded timeout, 5 MB download cap)
 * and the store orchestration; the parsing itself is the shared, browser-
 * safe `parseICS` in `shared/calendar/ics.ts` so the server and the demo double
 * cannot drift. Credentials in a feed URL are honoured by the fetch and
 * never logged — errors and stored `source` values carry the redacted
 * origin + path only.
 * ------------------------------------------------------------------ */

import { Buffer } from "node:buffer";
import { promises as dnsPromises } from "node:dns";
import type { ClientRequest, IncomingMessage, RequestOptions } from "node:http";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import { ApiError } from "../core/store.js";
import type { Calendars, Events } from "./calendar.js";
import {
  assertFetchableUrl,
  assertImportableRow,
  ICS_MAX_BYTES,
  ICSFormatError,
  ICSUrlError,
  isForbiddenAddress,
  parseICS,
  redactUrl,
} from "../../shared/calendar/ics.js";
import {
  makeCalendarRules,
  type Raise,
} from "../../shared/calendar/calendar-rules.js";
import type {
  Calendar,
  Event,
  ImportCalendarResult,
} from "../../shared/types.js";

/** The plan's surface is the shared parser; the fetch belongs to node. */
export { parseICS, ICS_MAX_BYTES } from "../../shared/calendar/ics.js";

/** Bounded feed download: one hop's deadline and the redirect budget. */
export const ICS_FETCH_TIMEOUT_MS = 15_000;
export const ICS_MAX_REDIRECTS = 5;

const raise: Raise = (status, message, code) => {
  throw new ApiError(status, message, code);
};
const R = makeCalendarRules(raise);

/**
 * The remote fields a re-import may refresh, compared before writing so an
 * unchanged feed answers an empty diff instead of churning revisions.
 */
const REFRESH_FIELDS = [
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
] as const;

const sameValue = (a: unknown, b: unknown): boolean =>
  a === b ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, index) => value === b[index]));

export class IcsImporter {
  constructor(
    private calendars: Calendars,
    private events: Events,
    private options: { fetchImpl?: typeof fetch } = {},
  ) {}

  async import(body: Record<string, unknown>): Promise<ImportCalendarResult> {
    const name = R.requiredText(body.name, "name");
    const hasContent = body.content !== undefined && body.content !== null;
    const hasUrl = body.url !== undefined && body.url !== null;
    if (hasContent === hasUrl)
      throw new ApiError(
        400,
        "Provide exactly one of content (an .ics file) or url (a feed link)",
      );

    let text: string;
    let source: string;
    if (hasContent) {
      if (typeof body.content !== "string")
        throw new ApiError(400, "content must be text");
      if (Buffer.byteLength(body.content, "utf8") > ICS_MAX_BYTES)
        throw new ApiError(
          413,
          "The calendar file is larger than 5 MB",
          "ics-too-large",
        );
      text = body.content;
      source = "ics";
    } else {
      if (typeof body.url !== "string")
        throw new ApiError(400, "url must be text");
      text = await this.fetchFeed(body.url);
      source = redactUrl(assertFetchableUrl(body.url));
    }

    let feed: ReturnType<typeof parseICS>;
    try {
      feed = parseICS(text);
    } catch (error) {
      if (error instanceof ICSFormatError)
        throw new ApiError(400, error.message, "ics-malformed");
      throw error;
    }

    // Re-importing the same feed name refreshes that calendar; a local
    // calendar with the same name is never adopted (names dedupe only
    // among the imported kind).
    const existing = (await this.calendars.list()).find(
      (entry) => entry.kind === "imported" && entry.name === name,
    );
    const calendar: Calendar =
      existing ?? (await this.calendars.create({ name, kind: "imported" }));

    const byKey = new Map<string, Event>();
    for (const row of await this.events.list()) {
      if (row.calendar_id !== calendar.id) continue;
      byKey.set(`${row.uid}\u0000${row.recurrence_id ?? ""}`, row);
    }

    let imported = 0;
    let updated = 0;
    let skipped = feed.skipped;
    for (const row of feed.events) {
      // UID is the dedupe key; a series exception (same UID, its own
      // RECURRENCE-ID) is a row of its own filed under the master. Rows
      // created earlier IN THIS import register under their key too, so a
      // feed repeating a UID updates its own first row instead of doubling.
      const key = `${row.uid}\u0000${row.recurrence_id ?? ""}`;
      const current = byKey.get(key);
      try {
        // The same normalized-row gates Events.create/update apply, run up
        // front so a refused row never touches prior state (review fix 8).
        assertImportableRow(row, R);
        if (current) {
          const changes: Record<string, unknown> = {};
          for (const field of REFRESH_FIELDS)
            if (!sameValue(row[field], current[field]))
              changes[field] = row[field];
          if (Object.keys(changes).length === 0) continue;
          const next = await this.events.update(
            current.id,
            { ...changes, revision: current.revision },
            { allowRemote: true },
          );
          byKey.set(key, next);
          updated += 1;
        } else {
          const created = await this.events.create(
            {
              calendar_id: calendar.id,
              uid: row.uid,
              title: row.title,
              description: row.description,
              location: row.location,
              starts_at: row.starts_at,
              ends_at: row.ends_at,
              all_day: row.all_day,
              timezone: row.timezone,
              rrule: row.rrule,
              exdates: row.exdates,
              rdates: row.rdates,
              recurrence_id: row.recurrence_id,
              status: row.status,
              type: "meeting",
              source,
            },
            { allowRemote: true },
          );
          byKey.set(key, created);
          imported += 1;
        }
      } catch {
        // One unreadable or refused row never sinks the import: it counts
        // as skipped and the rest of the feed lands.
        skipped += 1;
      }
    }
    return { calendar, imported, updated, skipped };
  }

  /**
   * Fetch a feed body with the brief's guards: http(s) only, no loopback,
   * private or link-local targets, a per-hop timeout, redirects followed
   * manually so every hop is re-validated, and a hard 5 MB read cap.
   * Failures answer named errors; messages carry the redacted URL only.
   */
  private async fetchFeed(raw: string): Promise<string> {
    let current: URL;
    try {
      current = assertFetchableUrl(raw);
    } catch (error) {
      if (error instanceof ICSUrlError)
        throw new ApiError(400, error.message, "ics-url-not-allowed");
      throw error;
    }
    const injected = this.options.fetchImpl;
    const doFetch: (url: URL, signal: AbortSignal) => Promise<Response> =
      injected
        ? (url, signal) =>
            injected(url, {
              redirect: "manual",
              headers: { Accept: "text/calendar, text/plain, */*" },
              signal,
            })
        : nativeFetch;
    for (let hop = 0; ; hop += 1) {
      let response: Response;
      try {
        response = await doFetch(
          current,
          AbortSignal.timeout(ICS_FETCH_TIMEOUT_MS),
        );
      } catch (error) {
        if (error instanceof ICSUrlError)
          throw new ApiError(400, error.message, "ics-url-not-allowed");
        throw new ApiError(
          502,
          `The feed at ${redactUrl(current)} could not be fetched`,
          "ics-fetch-failed",
        );
      }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (location === null)
          throw new ApiError(
            502,
            `The feed at ${redactUrl(current)} redirected without a target`,
            "ics-fetch-failed",
          );
        if (hop >= ICS_MAX_REDIRECTS)
          throw new ApiError(
            502,
            "The feed redirected too many times",
            "ics-fetch-failed",
          );
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          throw new ApiError(
            502,
            "The feed redirected to an invalid address",
            "ics-fetch-failed",
          );
        }
        try {
          assertFetchableUrl(next);
        } catch (error) {
          if (error instanceof ICSUrlError)
            throw new ApiError(400, error.message, "ics-url-not-allowed");
          throw error;
        }
        current = next;
        continue;
      }
      if (!response.ok)
        throw new ApiError(
          502,
          `The feed at ${redactUrl(current)} answered ${response.status}`,
          "ics-fetch-failed",
        );
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > ICS_MAX_BYTES)
        throw new ApiError(
          413,
          "The calendar feed is larger than 5 MB",
          "ics-too-large",
        );
      return await this.readCapped(current, response);
    }
  }

  /** Stream the body with the byte cap enforced chunk by chunk. */
  private async readCapped(url: URL, response: Response): Promise<string> {
    const body = response.body;
    if (body === null)
      throw new ApiError(
        502,
        `The feed at ${redactUrl(url)} sent no content`,
        "ics-fetch-failed",
      );
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > ICS_MAX_BYTES)
          throw new ApiError(
            413,
            "The calendar feed is larger than 5 MB",
            "ics-too-large",
          );
        chunks.push(value);
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError(
        502,
        `The feed at ${redactUrl(url)} could not be read`,
        "ics-fetch-failed",
      );
    } finally {
      try {
        await reader.cancel();
      } catch {
        // The body is already consumed or aborted; nothing to release.
      }
    }
    return Buffer.concat(chunks).toString("utf8");
  }
}

/** One DNS-resolved address the connector may bind to. */
type ResolvedAddress = { address: string; family: 4 | 6 };

/** The address-resolution deadline (bounded, review fix 1). */
const DNS_DEADLINE_MS = 5_000;

/**
 * The lowest-level request/socket boundary the native transport dials
 * through. Production uses node:http/https directly; the connector-boundary
 * tests pin this to a stand-in so the real guard, pinned lookup and
 * redirect orchestration run against a local, deterministic socket.
 */
export type LowLevelRequest = (
  options: RequestOptions,
  callback: (response: IncomingMessage) => void,
) => ClientRequest;

/**
 * Resolve one hop's host and validate EVERY A/AAAA answer against the
 * forbidden ranges. A host with any private/loopback/link-local address is
 * refused as a whole — never a "check one resolution, fetch another" gap:
 * the returned addresses are the ones the connector binds to.
 */
async function resolveGuarded(target: URL) {
  const hostname = target.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  const records = await withDeadline(
    dnsPromises.lookup(hostname, { all: true, verbatim: true }),
    DNS_DEADLINE_MS,
    "The feed's address lookup exceeded its deadline",
  );
  if (!Array.isArray(records) || records.length === 0)
    throw new ICSUrlError("The feed's host has no address to connect to");
  for (const record of records as Array<{ address: string; family: number }>) {
    if (
      isIP(record.address) !== record.family ||
      isForbiddenAddress(record.address)
    )
      throw new ICSUrlError(
        "Calendar feeds must point at a public host, not a private address",
      );
  }
  const addresses: ResolvedAddress[] = records.map(({ address, family }) => ({
    address,
    family: family === 6 ? 6 : 4,
  }));
  return { hostname, addresses };
}

/** Race a promise against a bounded deadline (the lookup itself cannot be aborted). */
function withDeadline<T>(
  promise: Promise<T>,
  ms: number,
  message: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    timer.unref?.();
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * The default feed transport (review fix 1): resolves the hop's host with
 * the guarded lookup and issues the request on node:http(s) with a `lookup`
 * that returns the VALIDATED addresses — the socket can only land on an
 * address the guard approved, while the HTTP Host header and the TLS server
 * name stay the hostname's. The optional `lowLevelRequest` pins the
 * lowest-level socket boundary (connector-boundary tests); the per-hop
 * deadline aborts a hanging connection or body. Errors surface as
 * ICSUrlError (refused target) or plain failures (network), which the
 * caller maps to named API errors.
 */
export async function nativeFetch(
  target: URL,
  signal: AbortSignal,
  lowLevelRequest?: LowLevelRequest,
): Promise<Response> {
  const { hostname, addresses } = await resolveGuarded(
    assertFetchableUrl(target),
  );
  const send =
    lowLevelRequest ??
    (target.protocol === "https:" ? httpsRequest : httpRequest);
  return await new Promise<Response>((resolve, reject) => {
    // Open a fresh socket per hop. A pooled connection would bypass lookup.
    // Keep the validated hostname for TLS and pin DNS to this hop's answers.
    const request = send(
      {
        agent: false,
        hostname,
        port: target.port || undefined,
        path: target.pathname + target.search,
        auth:
          target.username || target.password
            ? `${decodeURIComponent(target.username)}:${decodeURIComponent(target.password)}`
            : undefined,
        method: "GET",
        headers: {
          Host: target.host,
          Accept: "text/calendar, text/plain, */*",
        },
        signal,
        lookup: (_hostname, options, callback) => {
          // Node ≥20 enables automatic family selection, which asks for
          // `all` answers and consumes them as an object list; a scalar
          // answer there rejects every ordinary hostname with
          // ERR_INVALID_IP_ADDRESS (review round 2, N1). Honor the shape
          // the runtime asked for — both are the validated addresses, so
          // the socket cannot land anywhere else.
          if (options.all) {
            callback(
              null,
              addresses.map((entry) => ({
                address: entry.address,
                family: entry.family,
              })),
            );
            return;
          }
          callback(null, addresses[0].address, addresses[0].family);
        },
      },
      (response) => {
        try {
          const status = response.statusCode ?? 502;
          const headers = new Headers();
          for (const [name, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) {
              for (const entry of value) headers.append(name, entry);
            } else if (value !== undefined) {
              headers.append(name, value);
            }
          }
          // 204/205/304 forbid a body in the Response constructor (review
          // round 2, N2): adapt to a null body and dispose the incoming
          // message, or an upstream status could throw past this promise
          // and take the process down.
          if (
            status === 204 ||
            status === 205 ||
            status === 304 ||
            status < 200
          ) {
            response.resume();
            resolve(new Response(null, { status, headers }));
            return;
          }
          resolve(
            new Response(
              Readable.toWeb(response) as ReadableStream<Uint8Array>,
              {
                status,
                headers,
              },
            ),
          );
        } catch (error) {
          response.destroy();
          reject(
            error instanceof ICSUrlError
              ? error
              : new Error("The feed response could not be read"),
          );
        }
      },
    );
    request.on("error", reject);
    request.end();
  });
}
