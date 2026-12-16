/**
 * Autosave checkpoints (spec §3: undo is file-level via `recovery.mutate`).
 *
 * A save writes a `pre:` and a `post:` checkpoint. Both were unconditional, so
 * one 600 ms typing pause produced a commit pair and a long session produced
 * hundreds of commits describing the same handful of edits. The pre checkpoint
 * is only a state that already exists: when the workspace has not moved since
 * the latest snapshot, that snapshot IS the pre state. The post checkpoint is
 * the real change and must still be captured and restorable.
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
  root = await mkdtemp(join(tmpdir(), "agent-os-autosave-"));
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
    data: text ? (JSON.parse(text) as unknown) : null,
  };
}

test("ten autosaves write ten checkpoints, not a commit pair each", async () => {
  const created = await call("/files", {
    method: "POST",
    body: { path: "notes/live.md", content: "v0\n" },
  });
  expect(created.status).toBe(201);
  let revision = (created.data as { revision: string }).revision;

  for (let index = 1; index <= 10; index += 1) {
    const saved = await call("/file", {
      method: "PUT",
      body: { path: "notes/live.md", revision, content: `v${index}\n` },
    });
    expect(saved.status).toBe(200);
    revision = (saved.data as { revision: string }).revision;
  }

  const snapshots = (await call("/workspaces/x-canonical/snapshots")).data as {
    id: string;
    cause: string;
  }[];
  const saves = snapshots.filter(
    (snapshot) =>
      snapshot.cause === "file:save" || snapshot.cause === "pre:file:save",
  );
  // One checkpoint per save. A pre/post pair for all ten would be twenty.
  expect(saves.length).toBe(10);

  // The real changes are still restorable: the k-th newest save holds v10-k.
  const newestFirst = snapshots.filter(
    (snapshot) => snapshot.cause === "file:save",
  );
  expect(newestFirst).toHaveLength(10);
  const fourth = newestFirst[6];
  const bytes = await (
    await fetch(
      `${base}/api/workspaces/x-canonical/snapshots/${fourth.id}/file?path=` +
        encodeURIComponent("notes/live.md"),
    )
  ).text();
  expect(bytes).toBe("v4\n");
});
