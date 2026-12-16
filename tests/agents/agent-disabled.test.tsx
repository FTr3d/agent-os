// @vitest-environment jsdom
/**
 * The agent-disabled run (spec §7.1, Q16).
 *
 * This file boots the real app with AGENT_OS_DISABLE_AGENT_TOOLS=1, so
 * `AGENT_TOOLS` is empty and `runTool` refuses. Everything a person does —
 * create, edit, link, search, rename, restore, and the mentions panel — must
 * still pass. If disabling the agent breaks a flow, that flow was never built.
 *
 * The environment variable is set on the first executable line: every module
 * that reads it is loaded by a dynamic import below, never a static one.
 */
process.env.AGENT_OS_DISABLE_AGENT_TOOLS = "1";

import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  BacklinksResult,
  Note,
  NoteSearchResult,
  RenameResult,
  TrashItem,
} from "../../shared/types";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

/** The server's address, read lazily by the mocked client below. */
const h = vi.hoisted(() => ({ base: "" }));

vi.doMock("../../src/client/api", () => ({
  isDemo: false,
  ApiError: class ApiError extends Error {},
  api: {
    getBacklinks: async (path: string): Promise<BacklinksResult> => {
      const response = await fetch(
        h.base + "/api/backlinks?path=" + encodeURIComponent(path),
      );
      if (!response.ok) throw new Error(`backlinks ${response.status}`);
      return (await response.json()) as BacklinksResult;
    },
  },
}));

const { createApp } = await import("../../domain/app.js");
const { AGENT_TOOLS, runTool } =
  await import("../../domain/agents/agent-tools.js");
const { MentionsPanel } =
  await import("../../src/components/notes/MentionsPanel.js");
type ToolContext = Parameters<typeof runTool>[2];

let root: string;
let vault: string;
let server: Server;
let base: string;

beforeAll(async () => {
  await mkdir(SCRATCH, { recursive: true });
  root = await mkdtemp(join(SCRATCH, "agent-os-agent-disabled-"));
  vault = join(root, "vault");
  await mkdir(join(vault, "Inbox"), { recursive: true });
  seedReviewedPolicySync(join(root, "data"));
  const app = createApp(join(root, "data"), {
    workspaceRoot: vault,
    env: {},
    sources: {
      codexHome: join(root, "missing"),
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  await (app.locals as { ready: Promise<unknown> }).ready;
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  h.base = base;
});

afterAll(async () => {
  cleanup();
  if (server)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  if (root)
    await rm(root, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
});

async function call(path: string, method = "GET", body?: unknown) {
  const response = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data } as {
    status: number;
    data: Record<string, unknown> | null;
  };
}

const read = async (path: string) => readFile(join(vault, path), "utf8");

test("the agent really is unregistered, and a tool call is refused by name", async () => {
  expect(AGENT_TOOLS).toEqual([]);
  const error = await runTool("note_read", { path: "Inbox/anything.md" }, {
    workspaceRoot: vault,
    excludes: [],
    principal: "agent:hermes-local:writer",
    // The refusal happens before this gate is ever consulted; the shape only
    // has to satisfy the type.
    gate: {
      effective: async () => ({ allowed: true }),
    } as unknown as ToolContext["gate"],
  } as ToolContext).then(
    () => null,
    (reason: unknown) => reason as { code?: string; status: number },
  );
  expect(error?.status).toBe(403);
  expect(error?.code).toBe("agent-tools-disabled");
});

test("a person can create a note, and the bytes are on disk", async () => {
  const created = await call("/api/files", "POST", {
    path: "Inbox/alpha.md",
    content: "# Alpha\n\nThe launch budget lives here.\n",
  });
  expect(created.status).toBe(201);
  expect(await read("Inbox/alpha.md")).toBe(
    "# Alpha\n\nThe launch budget lives here.\n",
  );
});

test("a person can edit it through the revision-checked save", async () => {
  const current = await call(
    "/api/file?path=" + encodeURIComponent("Inbox/alpha.md"),
  );
  expect(current.status).toBe(200);
  const note = current.data as unknown as Note;
  const saved = await call("/api/file", "PUT", {
    path: "Inbox/alpha.md",
    revision: note.revision,
    content: "# Alpha\n\nHand-edited without an agent.\n",
  });
  expect(saved.status).toBe(200);
  expect(await read("Inbox/alpha.md")).toBe(
    "# Alpha\n\nHand-edited without an agent.\n",
  );
  const stale = await call("/api/file", "PUT", {
    path: "Inbox/alpha.md",
    revision: note.revision,
    content: "# Clobber\n",
  });
  expect(stale.status).toBe(409);
  expect(await read("Inbox/alpha.md")).toBe(
    "# Alpha\n\nHand-edited without an agent.\n",
  );
});

test("a person can link two notes, and the link is classified", async () => {
  await call("/api/files", "POST", {
    path: "Inbox/linker.md",
    content: "# Linker\n\nSee [[Alpha]] for the budget.\n",
  });
  const backlinks = await call(
    "/api/backlinks?path=" + encodeURIComponent("Inbox/alpha.md"),
  );
  expect(backlinks.status).toBe(200);
  const result = backlinks.data as unknown as BacklinksResult;
  expect(result.linked.map((hit) => hit.source)).toContain("Inbox/linker.md");
});

test("search finds the note by content", async () => {
  const found = await call(
    "/api/search/notes?q=" + encodeURIComponent("hand-edited"),
  );
  expect(found.status).toBe(200);
  const result = found.data as unknown as NoteSearchResult;
  expect(result.hits.map((hit) => hit.path)).toContain("Inbox/alpha.md");
});

test("a person can rename a note and keep its bytes", async () => {
  const created = await call("/api/files", "POST", {
    path: "Inbox/draft.md",
    content: "# Draft\n\nRename me.\n",
  });
  expect(created.status).toBe(201);
  const note = created.data as unknown as Note;
  const renamed = await call("/api/rename", "POST", {
    path: "Inbox/draft.md",
    to: "Inbox/final.md",
    revision: note.revision,
  });
  expect(renamed.status).toBe(200);
  expect((renamed.data as unknown as RenameResult).path).toBe("Inbox/final.md");
  expect(await read("Inbox/final.md")).toBe("# Draft\n\nRename me.\n");
});

test("a person can trash a note and restore it", async () => {
  const created = await call("/api/files", "POST", {
    path: "Inbox/scrap.md",
    content: "# Scrap\n\nBring me back.\n",
  });
  const note = created.data as unknown as Note;
  const trashed = await call("/api/trash", "POST", {
    path: "Inbox/scrap.md",
    revision: note.revision,
  });
  expect(trashed.status).toBe(201);
  const item = trashed.data as unknown as TrashItem;
  expect(typeof item.id).toBe("string");
  expect(
    await read("Inbox/scrap.md").then(
      () => "present",
      () => "gone",
    ),
  ).toBe("gone");
  const restored = await call("/api/restore", "POST", { id: item.id });
  expect(restored.status).toBe(200);
  expect(await read("Inbox/scrap.md")).toBe("# Scrap\n\nBring me back.\n");
});

test("the mentions panel renders the server's classification with the agent disabled", async () => {
  render(<MentionsPanel path="Inbox/alpha.md" onOpenNote={() => {}} />);
  expect(await screen.findByText("Linked mentions")).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByLabelText(/^Open Inbox\/linker\.md/)).toBeTruthy(),
  );
  expect(screen.getByText("Unlinked mentions")).toBeTruthy();
});
