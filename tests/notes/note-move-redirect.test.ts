/**
 * Rename-proof URLs (spec §1, Q17; plan task 6): a rename records old → new in
 * `moved.json` beside the workspace state, and a request for the old `?path=`
 * redirects once to the new one. No `id:` key is ever written into a note.
 *
 * The redirect is an HTTP 307 from the note read routes, issued only when the
 * requested path no longer exists and the recorded target does. `moved.json`
 * is flattened on every rename, so a→b→c answers a in ONE hop; a path that
 * exists again is served directly, never redirected.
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
  root = await mkdtemp(join(tmpdir(), "agent-os-moved-"));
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

type Reply = { status: number; location: string | null; data: unknown };

async function call(
  path: string,
  init: { method?: string; body?: unknown; follow?: boolean } = {},
): Promise<Reply> {
  const response = await fetch(base + "/api" + path, {
    method: init.method ?? "GET",
    headers: { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    redirect: init.follow ? "follow" : "manual",
  });
  const text = await response.text();
  return {
    status: response.status,
    location: response.headers.get("location"),
    data: text ? (JSON.parse(text) as unknown) : null,
  };
}

const movedFile = () => join(root, "state", "moved.json");
const readMoved = async () =>
  JSON.parse(await readFile(movedFile(), "utf8")) as Record<string, string>;

async function create(path: string, content: string) {
  const created = await call("/files", {
    method: "POST",
    body: { path, content },
  });
  expect(created.status).toBe(201);
  return created.data as { revision: string };
}

async function rename(path: string, to: string) {
  const note = await call("/file?path=" + encodeURIComponent(path), {
    follow: true,
  });
  const revision = (note.data as { revision: string }).revision;
  const result = await call("/rename", {
    method: "POST",
    body: { path, to, revision },
  });
  expect(result.status).toBe(200);
}

test("a rename records old → new in moved.json and redirects the old ?path= once", async () => {
  await create("notes/a.md", "# A\n");
  await rename("notes/a.md", "notes/b.md");

  // Beside the workspace state, exactly the one mapping — no ids.
  expect(await readMoved()).toEqual({ "notes/a.md": "notes/b.md" });

  const old = "/file?path=" + encodeURIComponent("notes/a.md");
  const redirect = await call(old);
  expect(redirect.status).toBe(307);
  expect(redirect.location).toBe(
    "/api/file?path=" + encodeURIComponent("notes/b.md"),
  );

  // Following the one redirect lands on the moved note's bytes.
  const followed = await call(old, { follow: true });
  expect(followed.status).toBe(200);
  expect(followed.data).toMatchObject({ path: "notes/b.md", content: "# A\n" });

  // The target itself is a plain 200 — the redirect does not chain.
  const direct = await call("/file?path=" + encodeURIComponent("notes/b.md"));
  expect(direct.status).toBe(200);

  // The metadata read the loader uses first redirects the same way.
  const meta = await call(
    "/note/meta?path=" + encodeURIComponent("notes/a.md"),
  );
  expect(meta.status).toBe(307);
  expect(meta.location).toBe(
    "/api/note/meta?path=" + encodeURIComponent("notes/b.md"),
  );

  // Nothing wrote an id into the note (Q17's other half).
  expect((followed.data as { content: string }).content).not.toMatch(
    /^id\s*:/m,
  );
});

test("chained renames answer the oldest path in one hop", async () => {
  await create("notes/a.md", "# A\n");
  await rename("notes/a.md", "notes/b.md");
  await rename("notes/b.md", "notes/c.md");

  // Both hops flatten onto the final target: a→c and b→c, never a→b→c.
  expect(await readMoved()).toEqual({
    "notes/a.md": "notes/c.md",
    "notes/b.md": "notes/c.md",
  });

  const oldest = await call("/file?path=" + encodeURIComponent("notes/a.md"));
  expect(oldest.status).toBe(307);
  expect(oldest.location).toBe(
    "/api/file?path=" + encodeURIComponent("notes/c.md"),
  );

  const middle = await call("/file?path=" + encodeURIComponent("notes/b.md"));
  expect(middle.status).toBe(307);
  expect(middle.location).toBe(
    "/api/file?path=" + encodeURIComponent("notes/c.md"),
  );

  const landed = await call("/file?path=" + encodeURIComponent("notes/a.md"), {
    follow: true,
  });
  expect(landed.data).toMatchObject({ path: "notes/c.md", content: "# A\n" });
});

test("a redirect for a path that exists again does not fire", async () => {
  await create("notes/a.md", "# A\n");
  await rename("notes/a.md", "notes/b.md");
  // A file restored or created by hand at the old path is served directly.
  await create("notes/a.md", "# A again\n");

  const direct = await call("/file?path=" + encodeURIComponent("notes/a.md"));
  expect(direct.status).toBe(200);
  expect(direct.data).toMatchObject({
    path: "notes/a.md",
    content: "# A again\n",
  });
  // The stale record is kept — existence is the guard, not a cleanup race.
  expect(await readMoved()).toEqual({ "notes/a.md": "notes/b.md" });
});

test("a rename whose target was trashed does not redirect to a missing note", async () => {
  await create("notes/a.md", "# A\n");
  await rename("notes/a.md", "notes/b.md");
  const b = await call("/file?path=" + encodeURIComponent("notes/b.md"), {
    follow: true,
  });
  const revision = (b.data as { revision: string }).revision;
  const trashed = await call("/trash", {
    method: "POST",
    body: { path: "notes/b.md", revision },
  });
  expect(trashed.status).toBe(201);

  const old = await call("/file?path=" + encodeURIComponent("notes/a.md"));
  expect(old.status).toBe(404);
});
