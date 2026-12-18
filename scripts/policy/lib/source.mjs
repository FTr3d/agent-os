/** Source-tree scanning and import parsing shared by the policy gates. */
import { readdirSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-server",
  "coverage",
]);

export const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => !SKIP.has(entry.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? walk(path) : [path];
    });

/**
 * Every module specifier a file imports, re-exports or dynamically imports.
 * Statement bodies stop at a quote or a semicolon, so one match cannot reach
 * past the end of its import into the next statement.
 */
export function moduleSpecifiers(source) {
  const specifiers = [];
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[^;"']*?\sfrom\s*)?["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.push(match[1]);
  }
  return specifiers;
}

export const registryImport =
  /^(?:radix-ui(?:\/.*)?|@radix-ui\/.*|@animate-ui\/react(?:\/.*)?|@\/components\/ui(\/.*)?)$/;
