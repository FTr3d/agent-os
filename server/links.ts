import { promises as fs } from "node:fs";
import { join, posix } from "node:path";

export type LinkSettings = {
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
};

export const DEFAULT_LINKS: LinkSettings = {
  useMarkdownLinks: false,
  newLinkFormat: "shortest",
};

/**
 * Read the vault's own Obsidian settings. Unknown or invalid values fall back
 * to the defaults rather than inventing a syntax the vault does not use.
 */
export async function readLinkSettings(root: string): Promise<LinkSettings> {
  return (await readLinkSettingsDetail(root)).settings;
}

export type LinkSettingsResult = {
  settings: LinkSettings;
  source: "obsidian" | "default";
  detail: string;
};

/**
 * Authoritative link settings with provenance. The detail text is bounded and
 * never contains an absolute host path.
 */
export async function readLinkSettingsDetail(
  root: string,
): Promise<LinkSettingsResult> {
  let text: string;
  try {
    text = await fs.readFile(join(root, ".obsidian", "app.json"), "utf8");
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail: missing
        ? "No .obsidian/app.json was found; shortest wikilinks are assumed."
        : "The .obsidian/app.json settings file is unreadable; defaults are assumed.",
    };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail:
        "The .obsidian/app.json settings file is not valid JSON; defaults are assumed.",
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return {
      settings: { ...DEFAULT_LINKS },
      source: "default",
      detail:
        "The .obsidian/app.json settings file has an invalid shape; defaults are assumed.",
    };
  const value = raw as Record<string, unknown>;
  const format =
    value.newLinkFormat === "relative" || value.newLinkFormat === "absolute"
      ? value.newLinkFormat
      : "shortest";
  return {
    settings: {
      useMarkdownLinks: value.useMarkdownLinks === true,
      newLinkFormat: format,
    },
    source: "obsidian",
    detail: "Read from the workspace .obsidian/app.json settings.",
  };
}

const strip = (p: string) => p.replace(/\.md$/i, "");

/**
 * 1,976 duplicate basenames make a bare `[[Note]]` unsafe: when the basename is
 * not unique, fall back to the shortest path suffix that is unique.
 */
export function shortestUnique(target: string, notes: string[]): string {
  const cleaned = strip(target);
  const base = posix.basename(cleaned);
  const sameName = notes
    .filter((n) => posix.basename(strip(n)) === base)
    .map(strip);
  if (sameName.length <= 1) return base;
  const parts = cleaned.split("/");
  for (let take = 2; take <= parts.length; take++) {
    const candidate = parts.slice(-take).join("/");
    const matches = sameName.filter(
      (n) => n === candidate || n.endsWith("/" + candidate),
    );
    if (matches.length === 1) return candidate;
  }
  return cleaned;
}

export function linkFor(
  target: string,
  options: {
    notes: string[];
    settings?: LinkSettings;
    from?: string;
    alias?: string;
  },
): string {
  const settings = options.settings ?? DEFAULT_LINKS;
  const targetPath = strip(target);
  let text: string;
  if (settings.newLinkFormat === "absolute") text = targetPath;
  else if (settings.newLinkFormat === "relative" && options.from)
    text =
      posix.relative(posix.dirname(options.from), targetPath) ||
      posix.basename(targetPath);
  else text = shortestUnique(targetPath, options.notes);
  if (!text) text = posix.basename(targetPath);

  const alias = options.alias;
  if (settings.useMarkdownLinks) {
    const href = /[\s()]/.test(text)
      ? `<${text.replace(/ /g, "%20")}.md>`
      : `${text}.md`;
    return `[${alias ?? posix.basename(text)}](${href})`;
  }
  return alias && alias !== text
    ? `[[${text}|${alias}]]`
    : `[[${text}]]`;
}

/**
 * Non-file objects (sessions, tasks, runs) have no Obsidian identity. They are
 * plain stable ids, never links — a `[[session:…]]` would render as unresolved
 * and pollute the graph.
 */
export function objectRef(kind: "session" | "task" | "run", id: string): string {
  return `${kind}:${id}`;
}

export const OBJECT_REF = /\b(session|task|run):[A-Za-z0-9:_-]+/g;
