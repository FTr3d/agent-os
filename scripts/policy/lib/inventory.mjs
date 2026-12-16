/** The UI component inventory shared by the `ui-origin` and `ui-audit` gates. */
import { existsSync, readdirSync, readFileSync } from "node:fs";

export const AUDIT = "docs/ui-component-audit.md";
export const UI_DIR = "src/components/ui";
/** The inventory heading separates the machine-read table from the prose. */
export const INVENTORY = "## Component inventory";
/** The closed origin vocabulary from AGENTS.md: two registries, a composition of
 * them, and hand-written code that must state an exemption reason. */
export const ORIGINS = ["animate-ui", "shadcn", "composition", "custom"];

/** A row's cells; a cell must not contain a literal `|` — the table is the format. */
export function cells(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

/**
 * The inventory table under INVENTORY: one row per registry component.
 * Returns null when the heading is absent, so the gate can say what is missing.
 */
export function inventory() {
  if (!existsSync(AUDIT)) return null;
  const lines = readFileSync(AUDIT, "utf8").split("\n");
  const start = lines.findIndex((line) => line.trim() === INVENTORY);
  if (start < 0) return null;
  const rows = [];
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (/^##\s/.test(line)) break;
    if (!line.trim().startsWith("|")) continue;
    const parts = cells(line);
    if (parts.every((part) => /^:?-+:?$/.test(part))) continue;
    if (parts[0] === "Component") continue;
    rows.push({
      component: parts[0],
      origin: parts[1] ?? "",
      detail: parts[2] ?? "",
      reason: parts[3] ?? "",
      line: index + 1,
    });
  }
  return rows;
}

/** Files under src/components/ui/, the set the inventory has to account for. */
export function uiComponentFiles() {
  if (!existsSync(UI_DIR)) return [];
  return readdirSync(UI_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}
