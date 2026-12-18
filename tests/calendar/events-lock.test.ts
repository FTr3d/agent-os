/**
 * Event writes serialize on the store root (review finding: two overlapping
 * PATCHes could read the same `events` snapshot and each publish a copy that
 * erased the other). The store's own JSON write is atomic per file; only the
 * shared lock protects the whole read–check–write chain, so this test straddles
 * a turn boundary inside the read to make the interleaving deterministic.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Calendars, Events } from "../../domain/calendar/calendar.js";
import { Store } from "../../domain/core/store.js";
import type { Event } from "../../shared/types.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-events-lock-"));
});
afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 50,
  });
});

test("overlapping event patches both land instead of last-write-wins", async () => {
  const store = new Store(root);
  await store.init();
  const calendars = new Calendars(store);
  const events = new Events(store, calendars);
  const calendar = await calendars.create({ name: "Work", color: "#34d399" });
  const make = (title: string) =>
    events.create({
      calendar_id: calendar.id,
      title,
      starts_at: "2026-12-14T09:00:00Z",
      ends_at: "2026-12-14T10:00:00Z",
    });
  const first = await make("First");
  const second = await make("Second");

  // Every read of the events file takes one extra macrotask after the bytes
  // are in hand: without the lock both PATCHes hold the same snapshot.
  const straddling = {
    root: store.root,
    json: async (key: string, fallback: unknown) => {
      const rows = await store.json(key, fallback);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return rows;
    },
    putJson: (key: string, value: unknown) => store.putJson(key, value),
  } as unknown as Store;
  const racing = new Events(straddling, calendars);

  const results = await Promise.all([
    racing.update(first.id, {
      revision: first.revision,
      title: "First edited",
    }),
    racing.update(second.id, {
      revision: second.revision,
      title: "Second edited",
    }),
  ]);
  expect(results.map((row) => row.title)).toEqual([
    "First edited",
    "Second edited",
  ]);
  const rows = await store.json<Event[]>("events", []);
  expect(rows.map((row) => row.title).sort()).toEqual([
    "First edited",
    "Second edited",
  ]);
});
