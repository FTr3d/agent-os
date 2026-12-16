/**
 * Saving into a note that moved or vanished (spec §1, Q17; plan task 6).
 *
 * The read path answers a rename with one 307 and a missing note with 404.
 * The write path used to go straight to `store.update`, so an ENOENT surfaced
 * as a bare 404: the client does not treat 404 as a conflict, and the draft sat
 * behind "Unsaved changes" with no Reload/Overwrite. A save must answer like a
 * read: a moved note is a conflict that names the new path, a vanished note is
 * a conflict the existing banner can resolve.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

let root: string;
let server: Server;
let base: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-vanished-"));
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

async function call(
  path: string,
  init: { method?: string; body?: unknown } = {},
) {
  const response = await fetch(base + "/api" + path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  return {
    status: response.status,
    data: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

test("a save into a renamed note is a conflict that names the new path", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "notes/a.md", content: "# A\n" },
  });
  expect(created.status).toBe(201);
  const revision = (created.data as { revision: string }).revision;

  const renamed = await call("/rename", {
    method: "POST",
    body: { path: "notes/a.md", to: "notes/b.md", revision },
  });
  expect(renamed.status).toBe(200);

  const saved = await call("/file", {
    method: "PUT",
    body: { path: "notes/a.md", revision, content: "# A edited\n" },
  });
  expect(saved.status).toBe(409);
  expect(saved.data).toMatchObject({
    code: "conflict",
    path: "notes/a.md",
    movedTo: "notes/b.md",
  });
  expect(String(saved.data?.error)).toContain("notes/b.md");

  // Nothing was written to the moved note.
  const moved = await call("/file?path=" + encodeURIComponent("notes/b.md"));
  expect((moved.data as { content: string }).content).toBe("# A\n");
});

test("a save into a deleted note is a conflict, not a bare 404", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "notes/gone.md", content: "# Gone\n" },
  });
  const revision = (created.data as { revision: string }).revision;
  const trashed = await call("/trash", {
    method: "POST",
    body: { path: "notes/gone.md", revision },
  });
  expect(trashed.status).toBe(201);

  const saved = await call("/file", {
    method: "PUT",
    body: { path: "notes/gone.md", revision, content: "draft\n" },
  });
  expect(saved.status).toBe(409);
  expect(saved.data).toMatchObject({ code: "conflict", path: "notes/gone.md" });
  expect(saved.data?.movedTo).toBeNull();
});

test("a stale revision is still the plain revision conflict it always was", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "notes/live.md", content: "one\n" },
  });
  const revision = (created.data as { revision: string }).revision;
  await call("/file", {
    method: "PUT",
    body: { path: "notes/live.md", revision, content: "two\n" },
  });

  const stale = await call("/file", {
    method: "PUT",
    body: { path: "notes/live.md", revision, content: "three\n" },
  });
  expect(stale.status).toBe(409);
  expect(String(stale.data?.error)).toContain("Reload before retrying");
});
