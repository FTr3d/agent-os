/**
 * Templates (spec §5.4, plan task 6b).
 *
 * A typed create seeds the note from `Templates/<type>.md` at the workspace
 * root with `{{title}}`, `{{date}}` (ISO) and `{{time}}` substituted. A missing
 * template is not an error — the note opens blank but still declares the type.
 * The template's frontmatter is MERGED with the requested type: its other keys
 * survive, its own `type:` is replaced rather than duplicated, and a template
 * whose frontmatter cannot take the type is refused by name with no file
 * written.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import {
  applyTemplateType,
  substituteTemplate,
} from "../../shared/notes/template";

let root: string;
let server: Server;
let base: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-template-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  // Same teardown race other suites hardened against (transient ENOTEMPTY
  // from a straggler write right after close): retry instead of failing.
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 20,
    retryDelay: 50,
  });
});

type Reply = { status: number; data: unknown };

async function call(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Reply> {
  const response = await fetch(base + "/api" + path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

/** Write one template into the canonical workspace root. */
async function template(name: string, body: string): Promise<void> {
  const dir = join(root, "workspace", "Templates");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, name), body);
}

const noteBytes = (path: string) =>
  readFile(join(root, "workspace", path), "utf8");

test("a journal create seeds frontmatter and body from Templates/journal.md", async () => {
  await template(
    "journal.md",
    [
      "---",
      "type: note",
      "tags:",
      "  - daily",
      "---",
      "# {{title}}",
      "",
      "{{date}} {{time}}",
      "",
      "## Notes",
      "",
    ].join("\n"),
  );
  const created = await call("/files", {
    method: "POST",
    body: { path: "Journal/2026-12-13.md", content: "", type: "journal" },
  });
  expect(created.status).toBe(201);
  const content = (created.data as { content: string }).content;
  // The requested type replaced the template's own `type: note` exactly once;
  // the template's other frontmatter keys survived; title/date/time filled in.
  expect(content).toMatch(
    /^---\ntype: journal\ntags:\n {2}- daily\n---\n# 2026-12-13\n\n\d{4}-\d{2}-\d{2} \d{2}:\d{2}\n\n## Notes\n$/,
  );
  expect(content.match(/^type:/gm)).toEqual(["type:"]);
  expect(content.includes("type: note")).toBe(false);
  // The bytes returned are the bytes on disk.
  expect(await noteBytes("Journal/2026-12-13.md")).toBe(content);
});

test("a missing template creates a blank note with the requested type, not an error", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "Journal.md", content: "", type: "journal" },
  });
  expect(created.status).toBe(201);
  expect((created.data as { content: string }).content).toBe(
    "---\ntype: journal\n---\n",
  );
});

test("an out-of-vocabulary type is refused by name and no file is created", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "Essay.md", content: "", type: "essay" },
  });
  expect(created.status).toBe(400);
  expect((created.data as { error: string }).error).toMatch(
    /invalid note type "essay": expected one of source, topic, argument, project, journal/,
  );
  const read = await call("/file?path=Essay.md");
  expect(read.status).toBe(404);
});

test("a template whose frontmatter cannot take the type is refused, nothing written", async () => {
  await template("journal.md", "---\nkey: [unclosed\n---\nBody\n");
  const created = await call("/files", {
    method: "POST",
    body: { path: "Journal.md", content: "", type: "journal" },
  });
  expect(created.status).toBe(400);
  expect((created.data as { error: string }).error).toMatch(
    /template frontmatter is not valid YAML/,
  );
  expect((await call("/file?path=Journal.md")).status).toBe(404);
});

test("a create that supplies its own content keeps it and only gains the type", async () => {
  await template("journal.md", "# template body\n");
  const created = await call("/files", {
    method: "POST",
    body: {
      path: "Note.md",
      content: "---\ntags: [x]\n---\nCaller bytes\n",
      type: "journal",
    },
  });
  expect(created.status).toBe(201);
  expect((created.data as { content: string }).content).toBe(
    "---\ntype: journal\ntags: [x]\n---\nCaller bytes\n",
  );
});

test("an untyped create stays byte-exact (no template lookup, no frontmatter)", async () => {
  await template("journal.md", "# template body\n");
  const created = await call("/files", {
    method: "POST",
    body: { path: "Plain.md", content: "Just bytes\n" },
  });
  expect(created.status).toBe(201);
  expect((created.data as { content: string }).content).toBe("Just bytes\n");
});

test("substitutes title, ISO date and HH:MM from the given clock", () => {
  const now = new Date(2026, 11, 13, 9, 5, 0);
  expect(
    substituteTemplate("{{title}} · {{date}} · {{time}} · {{ title }}", {
      title: "Box 2018",
      type: "journal",
      now,
    }),
  ).toBe("Box 2018 · 2026-12-13 · 09:05 · Box 2018");
});

test("merging a type into a CRLF template keeps CRLF and its other keys", () => {
  const templateText = "---\r\ntags:\r\n  - daily\r\n---\r\n# {{title}}\r\n";
  const seeded = applyTemplateType(
    substituteTemplate(templateText, {
      title: "T",
      type: "journal",
      now: new Date(2026, 0, 2),
    }),
    "journal",
  );
  expect(seeded).toBe(
    "---\r\ntype: journal\r\ntags:\r\n  - daily\r\n---\r\n# T\r\n",
  );
});
