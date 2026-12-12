import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { AGENT_TOOLS } from "../server/agent-tools.js";
import { PARITY } from "../shared/parity.js";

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
    expect(AGENT_TOOLS.map((tool) => tool.id).sort()).toEqual(Object.keys(PARITY).sort());
  });

  it("every row says what the user does and what gets written", () => {
    for (const [id, row] of Object.entries(PARITY)) {
      expect(row.ui.trim(), `${id}.ui`).not.toBe("");
      expect(row.mutation.trim(), `${id}.mutation`).not.toBe("");
    }
  });

  it("the client never imports agent code", () => {
    const sources = walk("src").filter((path) => /\.(ts|tsx)$/.test(path));
    expect(sources.length).toBeGreaterThan(0);
    const offenders = sources.filter((path) => AGENT_IMPORT.test(readFileSync(path, "utf8")));
    expect(offenders).toEqual([]);
  });
});
