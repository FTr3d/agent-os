import { promises as fs } from "node:fs";
import { join } from "node:path";
import { DEFAULT_LINKS, type LinkSettings } from "../../shared/notes/links.js";

/**
 * Re-exported so existing `domain/links.js` imports stay valid: the pure
 * link/backlink/rewrite machinery now lives in `shared/notes/links.ts` (client-safe,
 * no node imports) so the demo adapter bundles the very same implementation
 * instead of a drifting port. Only the vault-settings file reads are
 * server-only.
 */
export * from "../../shared/notes/links.js";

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
