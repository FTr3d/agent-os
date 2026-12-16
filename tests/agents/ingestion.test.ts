import { afterEach, beforeEach, expect, test } from "vitest";
import { seedReviewedPolicySync } from "../helpers/policy-fixture";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Server } from "node:http";
import { createApp } from "../../domain/app.js";
import {
  normalizeHermes,
  normalizeCodex,
} from "../../domain/ingest/normalize.js";
import { extractDigest } from "../../domain/ingest/extract.js";
import { linkFor, shortestUnique } from "../../domain/workspace/links.js";
import { Policy } from "../../domain/core/policy.js";
import { Store } from "../../domain/core/store.js";
import { Proposals } from "../../domain/agents/proposals.js";
import { WriteGate } from "../../domain/core/gate.js";
import type { IngestSession } from "../../shared/types.js";

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "agent-os-ingest-"));
});
afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const at = "2026-12-07T10:00:00.000Z";

function hermesSession(messages: Record<string, unknown>[]): IngestSession {
  return normalizeHermes(
    "hermes-local",
    {
      id: "abc",
      title: "Fix the importer",
      model: "m",
      last_activity_at: at,
      message_count: messages.length,
    },
    messages,
  );
}

test("Hermes normalisation derives turns, never reports finished as succeeded, and tolerates missing status", () => {
  const session = hermesSession([
    { id: "m1", role: "user", content: "Do the thing", timestamp: at },
    {
      id: "m2",
      role: "assistant",
      content: "Decision: use path-qualified links.\n- [ ] Check Obsidian",
      timestamp: at,
      complete_status: "ok",
    },
  ]);
  expect(session.id).toBe("hermes-local:abc");
  expect(session.turns).toHaveLength(1);
  expect(session.turns[0].status).toBe("completed");
  expect(session.turns[0].items.map((i) => i.kind)).toEqual([
    "user_message",
    "assistant_message",
  ]);

  const noOutput = hermesSession([
    { id: "m3", role: "user", content: "hello", timestamp: at },
  ]);
  expect(noOutput.turns[0].status).toBe("unknown");

  const quota = hermesSession([
    { id: "m4", role: "user", content: "hello", timestamp: at },
    {
      id: "m5",
      role: "assistant",
      content: "",
      timestamp: at,
      complete_status: "error",
      metadata: JSON.stringify({
        status: "error",
        error: "daily quota reached",
      }),
    },
  ]);
  expect(quota.turns[0].status).toBe("usage_limited");
  expect(quota.turns[0].error).toContain("quota");

  // Real hosted schema: no status column, but `failed_turn` display_kind.
  const failed = hermesSession([
    { id: "m6", role: "user", content: "run", timestamp: at },
    {
      id: "m7",
      role: "assistant",
      content: "",
      display_kind: "failed_turn",
      timestamp: at,
    },
  ]);
  expect(failed.turns[0].status).toBe("failed");
  expect(failed.turns[0].error).toContain("failed");

  const stopped = normalizeHermes(
    "hermes-local",
    {
      id: "abc",
      title: "Tokens",
      input_tokens: 1000,
      output_tokens: 250,
      started_at: at,
    },
    [
      { id: "m8", role: "user", content: "hi", timestamp: at },
      {
        id: "m9",
        role: "assistant",
        content: "hello",
        finish_reason: "stop",
        timestamp: at,
      },
    ],
  );
  expect(stopped.turns[0].status).toBe("completed");
  expect(stopped.tokens).toBe(1250);
});

test("Codex normalisation uses turn status and tolerates unknown item types", () => {
  const session = normalizeCodex(
    {
      id: "t1",
      title: "Patch the app",
      updated_at_ms: Date.parse(at),
      tokens_used: 42,
    },
    [
      {
        id: "turn-1",
        status: "interrupted",
        error_json: '{"message":"stopped"}',
      },
    ],
    [
      {
        id: "i1",
        thread_id: "t1",
        turn_id: "turn-1",
        item_type: "user_message",
        item_json: JSON.stringify({ role: "user", text: "Fix it" }),
        created_at: at,
      },
      {
        id: "i2",
        thread_id: "t1",
        turn_id: "turn-1",
        item_type: "brand_new_item",
        item_json: JSON.stringify({ secret: true }),
        created_at: at,
      },
      {
        id: "i3",
        thread_id: "t1",
        turn_id: "turn-1",
        item_type: "function_call",
        item_json: JSON.stringify({
          name: "apply_patch",
          arguments: '{"path":"Daily/2026-12-07.md"}',
        }),
        created_at: at,
      },
    ],
  );
  expect(session.turns[0].status).toBe("interrupted");
  expect(session.turns[0].error).toBe("stopped");
  expect(session.turns[0].items.map((i) => i.kind)).toEqual([
    "user_message",
    "unknown",
    "tool_call",
  ]);
  expect(session.turns[0].items[2].filePath).toBe("Daily/2026-12-07.md");
  expect(session.tokens).toBe(42);
});

test("digest summarises tools, keeps decisions and actions, and resolves ambiguous note names", () => {
  const session = hermesSession([
    {
      id: "m1",
      role: "user",
      content: "Update [[Daily note]] and [[Notes/Alpha]]",
      timestamp: at,
    },
    {
      id: "m2",
      role: "assistant",
      content:
        "We decided: path-qualified links.\n- [ ] Verify the setting\nNext: run the probe",
      timestamp: at,
      tool_calls: JSON.stringify([
        {
          function: {
            name: "read_file",
            arguments: '{"path":"Daily note.md"}',
          },
        },
        { function: { name: "read_file", arguments: '{"path":"x.md"}' } },
      ]),
    },
  ]);
  const digest = extractDigest(session, {
    notes: ["Daily/Daily note.md", "Archive/Daily note.md", "Notes/Alpha.md"],
    links: { useMarkdownLinks: false, newLinkFormat: "shortest" },
  });
  expect(digest.summary).toContain("Update");
  expect(digest.decisions).toEqual(["path-qualified links."]);
  expect(digest.actions).toEqual(["Verify the setting", "run the probe"]);
  expect(digest.toolCalls).toBe(2);
  expect(digest.tools[0]).toEqual({ name: "read_file", count: 2 });
  // Two notes share the basename, so the ambiguous mention is skipped rather
  // than pointing at the wrong file.
  expect(digest.noteRefs.map((r) => r.path)).toEqual(["Notes/Alpha.md"]);
  expect(digest.noteRefs[0].link).toBe("[[Alpha]]");
});

test("Obsidian links follow the vault settings and path-qualify duplicate basenames", () => {
  const notes = ["Daily/Alpha.md", "Archive/Alpha.md", "Solo.md"];
  expect(shortestUnique("Daily/Alpha.md", notes)).toBe("Daily/Alpha");
  expect(shortestUnique("Solo.md", notes)).toBe("Solo");
  expect(linkFor("Solo.md", { notes })).toBe("[[Solo]]");
  expect(
    linkFor("Solo.md", {
      notes,
      settings: { useMarkdownLinks: true, newLinkFormat: "shortest" },
    }),
  ).toBe("[Solo](Solo.md)");
});

test("policy defaults to deny, honours the most specific grant, denies conflicts and is revocable", async () => {
  const store = new Store(root);
  await store.init();
  const policy = new Policy(store, "x-canonical");
  const principal = "agent:codex:default";

  expect(
    await policy.effective(principal, "Daily/01.md", "append"),
  ).toMatchObject({
    allowed: false,
  });
  const glob = await policy.create({
    principal,
    scope: { workspaceId: "x-canonical", globs: ["Daily/**"] },
    verbs: ["append", "write"],
  });
  expect(
    await policy.effective(principal, "Daily/01.md", "append"),
  ).toMatchObject({
    allowed: true,
    grantId: glob.id,
  });
  expect(
    await policy.effective(principal, "Daily/01.md", "delete"),
  ).toMatchObject({
    allowed: false,
  });

  const scoped = await policy.create({
    principal,
    scope: {
      workspaceId: "x-canonical",
      sessionId: "codex:t1",
      globs: [],
      notePaths: [],
    },
    verbs: ["append"],
  });
  expect(
    await policy.effective(principal, "Daily/01.md", "append", {
      sessionId: "codex:t1",
    }),
  ).toMatchObject({ allowed: true, grantId: scoped.id });
  expect(
    await policy.effective(principal, "Daily/01.md", "append", {
      sessionId: "codex:t2",
    }),
  ).toMatchObject({ allowed: true, grantId: glob.id });

  const readGrant = await policy.create({
    principal,
    scope: { workspaceId: "x-canonical", globs: ["Daily/**"] },
    verbs: ["read"],
  });
  // Equally specific grants that disagree resolve to deny.
  expect(
    await policy.effective(principal, "Daily/01.md", "append"),
  ).toMatchObject({
    allowed: false,
  });
  await policy.revoke(readGrant.id);
  expect(
    await policy.effective(principal, "Daily/01.md", "append"),
  ).toMatchObject({
    allowed: true,
  });
});

test("proposal apply creates or appends through the gate, records audit, and refuses a stale base", async () => {
  const store = new Store(root);
  await store.init();
  const policy = new Policy(store, "x-canonical");
  const gate = new WriteGate(store, policy);
  const workspace = {
    id: "x-canonical",
    name: "X",
    root,
    excludes: [],
    dailyPattern: "Daily/YYYY-MM-DD.md",
  };
  const proposals = new Proposals(store, policy, gate, workspace, {
    approvalEnabled: true,
  });
  const session = hermesSession([
    { id: "m1", role: "user", content: "Ship it", timestamp: at },
    {
      id: "m2",
      role: "assistant",
      content: "Done",
      timestamp: at,
      complete_status: "ok",
    },
  ]);
  const digest = extractDigest(session, {
    notes: [],
    links: { useMarkdownLinks: false, newLinkFormat: "shortest" },
  });
  const { proposal } = await proposals.create({
    session,
    digest,
    targetPath: "Daily/2026-12-07.md",
  });
  expect(proposal.baseRevision).toBeNull();

  const denied = await proposals.apply(proposal.id);
  expect(denied.outcome).toBe("denied");
  expect((await proposals.get(proposal.id)).denial).toContain("No grant");

  await policy.create({
    principal: proposal.principal,
    scope: { workspaceId: "x-canonical", globs: ["Daily/**"] },
    verbs: ["append", "write"],
  });
  const applied = await proposals.apply(proposal.id);
  expect(applied.outcome).toBe("applied");
  const note = await store.read("Daily/2026-12-07.md");
  expect(note.content).toContain("Ship it");
  expect(note.content).toContain("refs:");
  const audit = await policy.auditLog();
  expect(audit.map((a) => a.outcome)).toContain("denied");
  expect(audit[0]).toMatchObject({ outcome: "allowed", target: note.path });

  // The session now has a newer assistant item; a second proposal must be
  // created for the new cursor, and a stale base must be refused.
  const nextSession = {
    ...session,
    turns: [
      ...session.turns,
      {
        ...session.turns[0],
        items: [
          ...session.turns[0].items,
          {
            ...session.turns[0].items[1],
            id: "hermes-local:abc:m3",
            text: "More",
            timestamp: "2026-12-07T11:00:00.000Z",
          },
        ],
      },
    ],
  };
  const fresh = await proposals.create({
    session: nextSession,
    digest,
    targetPath: "Daily/2026-12-07.md",
  });
  expect(fresh.created).toBe(true);
  expect(fresh.proposal.baseRevision).toBe(note.revision);
  await store.update(note.path, note.revision, "changed outside\n");
  const conflict = await proposals.apply(fresh.proposal.id);
  expect(conflict.outcome).toBe("conflict");
  expect((await proposals.get(fresh.proposal.id)).status).toBe("conflict");
  const rebased = await proposals.rebase(fresh.proposal.id);
  expect(rebased.status).toBe("pending");
  expect(rebased.baseRevision).not.toBe(note.revision);
});

function codexFixture(home: string, items: number) {
  const state = new DatabaseSync(join(home, "state_5.sqlite"));
  state.exec(`create table threads(
    id text primary key, title text, model text, cwd text, git_branch text,
    tokens_used integer, archived integer, updated_at_ms integer,
    created_at text, first_user_message text
  )`);
  state
    .prepare("insert into threads values(?,?,?,?,?,?,?,?,?,?)")
    .run(
      "t1",
      "Patch the app",
      "gpt-5",
      "/home/x",
      "main",
      42,
      0,
      Date.parse(at),
      at,
      "Fix the importer",
    );
  state.close();
  const history = new DatabaseSync(join(home, "thread_history_1.sqlite"));
  history.exec(`create table thread_turns(
    id text primary key, thread_id text, status text, error_json text,
    started_at text, completed_at text, duration_ms integer
  )`);
  history.exec(`create table thread_items(
    id text, thread_id text, turn_id text, item_type text, item_json text, created_at text
  )`);
  history
    .prepare("insert into thread_turns values(?,?,?,?,?,?,?)")
    .run("turn-1", "t1", "completed", null, at, at, 1000);
  const insert = history.prepare(
    "insert into thread_items values(?,?,?,?,?,?)",
  );
  insert.run(
    "i1",
    "t1",
    "turn-1",
    "user_message",
    JSON.stringify({
      role: "user",
      text: "Fix the importer and update [[Alpha]]",
    }),
    at,
  );
  insert.run(
    "i2",
    "t1",
    "turn-1",
    "assistant_message",
    JSON.stringify({
      role: "assistant",
      text: "Decision: read-only adapters.\n- [ ] Run the probe",
    }),
    at,
  );
  insert.run(
    "i3",
    "t1",
    "turn-1",
    "function_call",
    JSON.stringify({
      name: "apply_patch",
      arguments: '{"path":"Daily/2026-12-07.md"}',
    }),
    at,
  );
  for (let i = 0; i < items; i++)
    insert.run(
      `x${i}`,
      "t1",
      "turn-1",
      "unrecognised_type",
      JSON.stringify({ noise: i }),
      at,
    );
  history.close();
}

test("HTTP sync ingests a synthetic Codex store, proposes a daily-note update, and applies it only after a grant", async () => {
  const home = join(root, "codex");
  await mkdir(home, { recursive: true });
  codexFixture(home, 250);
  const dataRoot = join(root, "data");
  const workspace = join(root, "vault");
  await mkdir(join(workspace, ".obsidian"), { recursive: true });
  await writeFile(
    join(workspace, ".obsidian", "app.json"),
    JSON.stringify({ newLinkFormat: "shortest", useMarkdownLinks: false }),
  );
  await writeFile(join(workspace, "Alpha.md"), "# Alpha\n");
  await mkdir(join(workspace, "Daily"), { recursive: true });
  await writeFile(join(workspace, "Daily", "2026-12-07.md"), "# Today\n");

  seedReviewedPolicySync(dataRoot);
  const server: Server = createApp(dataRoot, {
    workspaceRoot: workspace,
    env: { AGENT_OS_ENABLE_APPROVAL: "1" },
    sources: {
      codexHome: home,
      hermesHome: join(root, "missing"),
      cloud: null,
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const api = async (path: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + "/api" + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  try {
    expect((await api("/workspace")).data.id).toBe("x-canonical");
    const sources = (await api("/sources")).data;
    expect(sources.find((s: { id: string }) => s.id === "codex").state).toBe(
      "ok",
    );
    expect(
      sources.find((s: { id: string }) => s.id === "hermes-cloud").state,
    ).toBe("unconfigured");

    const synced = await api("/sync", "POST", { source: "codex" });
    expect(synced.status).toBe(200);
    expect(synced.data[0].proposalsCreated).toBe(1);
    expect(synced.data[0].sessionsRead).toBe(1);

    const sessions = (await api("/sessions")).data;
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      id: "codex:t1",
      toolCalls: 1,
      turnCount: 1,
    });

    const proposals = (await api("/proposals")).data;
    expect(proposals).toHaveLength(1);
    expect(proposals[0].targetPath).toBe("Daily/2026-12-07.md");
    expect(proposals[0].content).toContain("[[Alpha]]");
    expect(proposals[0].content).toContain("read-only adapters");

    const denied = await api(`/proposals/${proposals[0].id}/apply`, "POST", {});
    expect(denied.status).toBe(403);
    expect(denied.data.proposal.denial).toContain("No grant");

    const grant = await api("/grants", "POST", {
      principal: proposals[0].principal,
      scope: { workspaceId: "x-canonical", globs: ["Daily/**"] },
      verbs: ["append", "write"],
    });
    expect(grant.status).toBe(201);

    const applied = await api(
      `/proposals/${proposals[0].id}/apply`,
      "POST",
      {},
    );
    expect(applied.status).toBe(200);
    const content = await readFile(
      join(workspace, "Daily", "2026-12-07.md"),
      "utf8",
    );
    expect(content).toContain("# Today");
    expect(content).toContain("Patch the app");
    expect(content).toContain("codex:t1");

    const audit = (await api("/audit")).data;
    expect(audit[0].target).toBe("Daily/2026-12-07.md");
    expect(audit.map((a: { outcome: string }) => a.outcome)).toContain(
      "denied",
    );

    // Re-syncing the unchanged session creates no duplicate proposal.
    const again = await api("/sync", "POST", { source: "codex" });
    expect(again.data[0].proposalsCreated).toBe(0);
    expect((await api("/proposals")).data).toHaveLength(1);
  } finally {
    await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  }
});

test("daily note creation is an ordinary note at the configured pattern", async () => {
  const dataRoot = join(root, "data2");
  const workspace = join(root, "vault2");
  await mkdir(workspace, { recursive: true });
  seedReviewedPolicySync(dataRoot);
  const server: Server = createApp(dataRoot, {
    workspaceRoot: workspace,
    env: {},
    sources: {
      hermesHome: join(root, "missing"),
      codexHome: join(root, "missing"),
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const res = await fetch(base + "/api/daily", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(res.status).toBe(201);
    const note = await res.json();
    expect(note.path).toMatch(/^Daily\/\d{4}-\d{2}-\d{2}\.md$/);
    expect(await readFile(join(workspace, note.path), "utf8")).toContain(
      note.path.split("/").pop()!.replace(".md", ""),
    );
    const second = await fetch(base + "/api/daily", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect((await second.json()).revision).toBe(note.revision);
  } finally {
    await new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r())));
  }
});
