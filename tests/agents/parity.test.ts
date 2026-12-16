import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGENT_TOOLS } from "../../domain/agents/agent-tools.js";
import { PARITY, type ParityRow } from "../../shared/agents/parity.js";
import type { AgentToolId } from "../../shared/types.js";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });

const AGENT_IMPORT = /from\s+["'][^"']*\bserver\//;

type MutatingRow = Extract<ParityRow, { kind: "write" | "proposal" }>;

const isMutating = (row: ParityRow): row is MutatingRow =>
  row.kind === "write" || row.kind === "proposal";

const IDS = Object.keys(PARITY) as AgentToolId[];

const toolFor = (id: AgentToolId) => {
  const tool = AGENT_TOOLS.find((candidate) => candidate.id === id);
  if (!tool) throw new Error(`${id} keeps a PARITY row but is not registered`);
  return tool;
};

/**
 * Every parameter a mutating tool carries is write-shaped by definition, plus
 * the names the hand path uses (`revision` is the HTTP field `PUT /api/file`
 * checks). `path` is excluded: a read names its target too.
 */
const writeShapedParameters = (): Set<string> => {
  const names = new Set(["content", "revision", "baseRevision"]);
  for (const tool of AGENT_TOOLS)
    if (isMutating(PARITY[tool.id]))
      for (const name of Object.keys(tool.parameters))
        if (name !== "path") names.add(name);
  return names;
};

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
      expect(PARITY[id].kind, `${id} must be classified as a read`).toBe(
        "read",
      );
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

  it("classifies exactly two tools as mutations, and pins each kind", () => {
    // The kind is compile-enforced per id; this pins which kind each existing
    // tool got, so a read cannot be reclassified into a mutation (or a
    // mutation into a read) without a reviewer seeing it.
    const mutating = IDS.filter((id) => isMutating(PARITY[id])).sort();
    expect(mutating).toEqual(["note_propose", "note_write"]);
    expect(PARITY.note_write).toMatchObject({
      kind: "write",
      revision: "baseRevision required",
    });
    expect(PARITY.note_propose).toMatchObject({
      kind: "proposal",
      revision: "baseRevision optional, binds current",
    });
    // The environment fact is exempt; the non-calendar reads say so too.
    expect(PARITY.date).toMatchObject({
      kind: "environment",
      mutation: "none — environment fact, exempt",
    });
    for (const id of ["note_search", "note_read"] as AgentToolId[])
      expect(PARITY[id].kind, id).toBe("read");
  });

  it("every mutating tool advertises the baseRevision its row names", () => {
    // The row states the contract; this pins the advertised tool schema to it,
    // mirroring the calendar parameter-shape pin above. The `required` flag
    // stays off even for a write: omission is how a *new* note is created.
    for (const id of IDS) {
      const row = PARITY[id];
      if (!isMutating(row)) continue;
      const parameter = toolFor(id).parameters.baseRevision;
      expect(parameter, `${id}.baseRevision`).toBeDefined();
      expect(parameter?.required, `${id}.baseRevision required flag`).not.toBe(
        true,
      );
      expect(parameter?.description, `${id}.baseRevision description`).toMatch(
        row.revision === "baseRevision required"
          ? /Required to edit/
          : /[Oo]ptional/,
      );
    }
  });

  it("every read and environment tool advertises no write-shaped parameter", () => {
    const writeShaped = writeShapedParameters();
    const reads = IDS.filter((id) => !isMutating(PARITY[id]));
    expect(reads.length).toBe(6);
    for (const id of reads) {
      for (const name of Object.keys(toolFor(id).parameters))
        expect(
          writeShaped.has(name),
          `${id} must not carry write-shaped ${name}`,
        ).toBe(false);
    }
  });

  it("a tool carrying a write-shaped parameter is classified as a mutation", () => {
    // The other direction: a tool whose schema writes cannot hide behind a
    // read row, so the PARITY prose can never understate what the agent does.
    const writeShaped = writeShapedParameters();
    for (const tool of AGENT_TOOLS) {
      const advertised = Object.keys(tool.parameters).some((name) =>
        writeShaped.has(name),
      );
      expect(advertised, `${tool.id} classification`).toBe(
        isMutating(PARITY[tool.id]),
      );
    }
  });
});
