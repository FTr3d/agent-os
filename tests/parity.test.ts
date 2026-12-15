import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGENT_TOOLS } from "../server/agent-tools.js";
import { PARITY } from "../shared/parity.js";
import type { AgentToolId } from "../shared/types.js";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const AGENT_IMPORT = /from\s+["'][^"']*\bserver\//;

describe("agent/UI parity", () => {
  it("every registered agent tool names a hand path, and no row is stale", () => {
    // The type system already forces a row per AgentToolId; this catches a tool
    // registered without joining the union, and rows left behind after a removal.
    expect(AGENT_TOOLS.map((tool) => tool.id).sort()).toEqual(
      Object.keys(PARITY).sort(),
    );
  });

  it("every row says what the user does and what gets written", () => {
    for (const [id, row] of Object.entries(PARITY)) {
      expect(row.ui.trim(), `${id}.ui`).not.toBe("");
      expect(row.mutation.trim(), `${id}.mutation`).not.toBe("");
    }
  });

  it("each calendar tool names the Calendar view/filter that reads the same API, and writes nothing", () => {
    // The compile gate forces a row; this pins its content: the row names
    // the Calendar view/filter each read uses (calendar-surface plan,
    // Task 11) and the read's identical HTTP API.
    const ids: AgentToolId[] = [
      "calendar.list_events",
      "calendar.get_event",
      "calendar.free_busy",
    ];
    for (const id of ids) {
      expect(PARITY[id].ui, `${id}.ui names the Calendar view`).toMatch(
        /[Cc]alendar/,
      );
      expect(PARITY[id].ui, `${id}.ui names the shared API`).toMatch(
        /GET \/api\/events/,
      );
      expect(PARITY[id].mutation, `${id} must not write`).toBe("none — read");
    }
    // And no calendar tool may carry a write-shaped parameter, so the
    // catalogue cannot grow a calendar mutation through the back door.
    const calendarTools = AGENT_TOOLS.filter((tool) =>
      tool.id.startsWith("calendar."),
    );
    expect(calendarTools.map((tool) => tool.id).sort()).toEqual(ids.sort());
    for (const tool of calendarTools)
      for (const write of ["content", "revision", "baseRevision"])
        expect(
          Object.keys(tool.parameters),
          `${tool.id}.${write}`,
        ).not.toContain(write);
  });

  it("the client never imports agent code", () => {
    const sources = walk("src").filter((path) => /\.(ts|tsx)$/.test(path));
    expect(sources.length).toBeGreaterThan(0);
    const offenders = sources.filter((path) =>
      AGENT_IMPORT.test(readFileSync(path, "utf8")),
    );
    expect(offenders).toEqual([]);
  });
});
