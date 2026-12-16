/**
 * Vault sidecars are per workspace (spec §1: workspaces represent the vault).
 *
 * Several registered workspaces can share one data root, so a pin stack or a
 * rename record keyed by workspace-relative path alone would leak across
 * vaults: two `notes/a.md` would share one pin set and one redirect table.
 * Trash already carries a `workspaceId`; pins and move records must be scoped
 * the same way.
 */
import { afterEach, beforeEach, expect, test } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

let root: string;
let vault: string;
let second: string;
let server: Server;
let base: string;

const SECOND = "w-second";

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-sidecars-"));
  seedReviewedPolicySync(root);
  vault = join(root, "vault");
  second = join(root, "second");
  await mkdir(join(vault, "notes"), { recursive: true });
  await mkdir(join(second, "notes"), { recursive: true });
  await mkdir(join(root, "state"), { recursive: true });
  await writeFile(join(vault, "notes", "a.md"), "# A canonical\n");
  await writeFile(join(vault, "notes", "b.md"), "# B canonical\n");
  // The second vault has its own a.md and no b.md: a rename a→b is local to it.
  await writeFile(join(second, "notes", "a.md"), "# A second\n");
  await writeFile(
    join(root, "state", "workspaces.json"),
    JSON.stringify(
      {
        version: 1,
        workspaces: [
          {
            id: SECOND,
            name: "Second",
            root: second,
            excludes: [],
            dailyPattern: "Daily/YYYY-MM-DD.md",
          },
        ],
      },
      null,
      2,
    ) + "\n",
  );
  server = createApp(root, { workspaceRoot: vault }).listen(0, "127.0.0.1");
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

const pinnedPath = (path: string, workspace?: string) =>
  "/note/pinned?path=" +
  encodeURIComponent(path) +
  (workspace ? "&workspace=" + encodeURIComponent(workspace) : "");

test("a pin set in one workspace never answers for another", async () => {
  const set = await call("/note/pinned", {
    method: "PUT",
    body: { path: "notes/a.md", keys: ["status", "owner"], workspace: SECOND },
  });
  expect(set.status).toBe(200);
  expect(set.data).toEqual(["status", "owner"]);

  // Same relative path, different vault: no pins, not the other vault's pins.
  expect((await call(pinnedPath("notes/a.md"))).data).toEqual([]);
  expect((await call(pinnedPath("notes/a.md", SECOND))).data).toEqual([
    "status",
    "owner",
  ]);

  // The canonical side writes its own set; neither can see the other's.
  await call("/note/pinned", {
    method: "PUT",
    body: { path: "notes/a.md", keys: ["tags"] },
  });
  expect((await call(pinnedPath("notes/a.md"))).data).toEqual(["tags"]);
  expect((await call(pinnedPath("notes/a.md", SECOND))).data).toEqual([
    "status",
    "owner",
  ]);
});

test("a rename record in one workspace never redirects another workspace's path", async () => {
  // Second vault: notes/a.md → notes/b.md.
  const source = await call(
    "/file?path=" + encodeURIComponent("notes/a.md") + "&workspace=" + SECOND,
  );
  expect(source.status).toBe(200);
  const renamed = await call("/rename", {
    method: "POST",
    body: {
      path: "notes/a.md",
      to: "notes/b.md",
      revision: (source.data as { revision: string }).revision,
      workspace: SECOND,
    },
  });
  expect(renamed.status).toBe(200);

  // The second vault's old URL follows its own rename, as designed.
  const secondOld = await call(
    "/file?path=" + encodeURIComponent("notes/a.md") + "&workspace=" + SECOND,
  );
  expect(secondOld.status).toBe(307);
  expect(secondOld.location).toBe(
    "/api/file?path=" +
      encodeURIComponent("notes/b.md") +
      "&workspace=" +
      SECOND,
  );

  // Canonical vault: its notes/a.md is gone and notes/b.md is a DIFFERENT
  // note. The second vault's redirect must not deliver that note's bytes.
  const canonicalA = await call(
    "/file?path=" + encodeURIComponent("notes/a.md"),
  );
  const trashed = await call("/trash", {
    method: "POST",
    body: {
      path: "notes/a.md",
      revision: (canonicalA.data as { revision: string }).revision,
    },
  });
  expect(trashed.status).toBe(201);

  const vanished = await call("/file?path=" + encodeURIComponent("notes/a.md"));
  expect(vanished.status).toBe(404);
  expect(vanished.location).toBeNull();
});
