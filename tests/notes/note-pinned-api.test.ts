/**
 * Pinned properties, server half (spec §5.5, Q2; plan task 6b).
 *
 * Pinning is UI state: the keys live in the sidecar (`state/pinned.json`,
 * beside the vault), never in the note. These tests assert the two halves of
 * that contract — the sidecar answers them back, and the note's bytes are
 * byte-identical before and after with no `pinned:` key anywhere in the file.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

let root: string;
let server: Server;
let base: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-pinned-"));
  seedReviewedPolicySync(root);
  server = createApp(root).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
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

const NOTE = "---\ntags:\n  - alpha\ncustom-key: v\n---\nBody\n";
const noteFile = () => join(root, "workspace", "Note.md");
const sidecarFile = () => join(root, "state", "pinned.json");

async function createNote(path = "Note.md"): Promise<void> {
  const created = await call("/files", {
    method: "POST",
    body: { path, content: NOTE },
  });
  expect(created.status).toBe(201);
}

test("pins live in the sidecar; the note's bytes are untouched and never gain `pinned:`", async () => {
  await createNote();
  const before = await readFile(noteFile(), "utf8");
  expect(before).toBe(NOTE);

  const saved = await call("/note/pinned", {
    method: "PUT",
    body: { path: "Note.md", keys: ["tags", "custom-key"] },
  });
  expect(saved.status).toBe(200);
  expect(saved.data).toEqual(["tags", "custom-key"]);

  expect(await readFile(noteFile(), "utf8")).toBe(before);
  expect(before.includes("pinned:")).toBe(false);

  const sidecar = JSON.parse(await readFile(sidecarFile(), "utf8")) as Record<
    string,
    string[]
  >;
  expect(sidecar).toEqual({ "Note.md": ["tags", "custom-key"] });

  const read = await call("/note/pinned?path=Note.md");
  expect(read.status).toBe(200);
  expect(read.data).toEqual(["tags", "custom-key"]);
});

test("an unpinned note answers with an empty list, not an error", async () => {
  await createNote();
  const read = await call("/note/pinned?path=Note.md");
  expect(read.status).toBe(200);
  expect(read.data).toEqual([]);
});

test("more than four pins is refused by name and stores nothing", async () => {
  await createNote();
  const refused = await call("/note/pinned", {
    method: "PUT",
    body: { path: "Note.md", keys: ["a", "b", "c", "d", "e"] },
  });
  expect(refused.status).toBe(400);
  expect((refused.data as { error: string }).error).toMatch(
    /at most 4 properties can be pinned/,
  );
  expect((await call("/note/pinned?path=Note.md")).data).toEqual([]);
});

test("duplicate or malformed pins are refused rather than silently rewritten", async () => {
  await createNote();
  for (const keys of [
    ["tags", "tags"],
    ["tags", ""],
    ["tags", "a\nb"],
  ]) {
    const refused = await call("/note/pinned", {
      method: "PUT",
      body: { path: "Note.md", keys },
    });
    expect(refused.status).toBe(400);
    expect((refused.data as { error: string }).error).toMatch(
      /distinct one-line property keys/,
    );
  }
  expect((await call("/note/pinned?path=Note.md")).data).toEqual([]);
});

test("unpinning the last key removes the sidecar entry", async () => {
  await createNote();
  await call("/note/pinned", {
    method: "PUT",
    body: { path: "Note.md", keys: ["tags"] },
  });
  const cleared = await call("/note/pinned", {
    method: "PUT",
    body: { path: "Note.md", keys: [] },
  });
  expect(cleared.status).toBe(200);
  expect(cleared.data).toEqual([]);
  const sidecar = JSON.parse(await readFile(sidecarFile(), "utf8")) as Record<
    string,
    string[]
  >;
  expect(sidecar).toEqual({});
});

test("pins follow a rename and the moved file still has no `pinned:` key", async () => {
  await createNote();
  await call("/note/pinned", {
    method: "PUT",
    body: { path: "Note.md", keys: ["tags"] },
  });
  const note = await call("/file?path=Note.md");
  const revision = (note.data as { revision: string }).revision;
  const renamed = await call("/rename", {
    method: "POST",
    body: { path: "Note.md", to: "Moved.md", revision },
  });
  expect(renamed.status).toBe(200);

  expect((await call("/note/pinned?path=Moved.md")).data).toEqual(["tags"]);
  expect((await call("/note/pinned?path=Note.md")).data).toEqual([]);
  const moved = await readFile(join(root, "workspace", "Moved.md"), "utf8");
  expect(moved).toBe(NOTE);
  expect(moved.includes("pinned:")).toBe(false);
});
