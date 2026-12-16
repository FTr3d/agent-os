import { afterEach, beforeEach, expect, test } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Sessions } from "../../domain/agents/sessions.js";
import { ApiError, Store } from "../../domain/core/store.js";
import type {
  AgentConfig,
  ChatMessage,
  ChatSession,
  ChatSessionTrashItem,
  TrashItem,
} from "../../shared/types.js";

const SCRATCH = process.env.TMPDIR ?? tmpdir();

let dataRoot: string;
let store: Store;

beforeEach(async () => {
  await fs.mkdir(SCRATCH, { recursive: true });
  dataRoot = await fs.mkdtemp(join(SCRATCH, "agent-os-sessions-"));
  store = new Store(dataRoot);
  await store.init();
});

afterEach(async () => {
  await fs.rm(dataRoot, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const agent = (over: Partial<AgentConfig> = {}): AgentConfig => ({
  id: "agent-1",
  name: "Researcher",
  driver: "hermes-local",
  model: "kimi-k2",
  baseUrl: "",
  systemPrompt: "You research the notes vault.",
  playbook: "1. Search. 2. Read. 3. Summarize.",
  tools: ["note_search", "note_read"],
  createdAt: "2026-12-08T00:00:00.000Z",
  updatedAt: "2026-12-08T00:00:00.000Z",
  ...over,
});

const message = (
  over: Partial<Omit<ChatMessage, "id" | "createdAt">> = {},
): Omit<ChatMessage, "id" | "createdAt"> => ({
  role: "user",
  content: "What notes mention the vault?",
  model: null,
  toolEvents: [],
  clientTurnId: "turn-1",
  ...over,
});

test("create → append → list is most recently active first", async () => {
  const sessions = new Sessions(store);
  const first = await sessions.create(agent());
  const [user, assistant] = await sessions.appendMessages(first.id, [
    message(),
    message({
      role: "assistant",
      content: "Projects/Alpha.md mentions the vault.",
      model: "kimi-k2",
      toolEvents: [
        {
          tool: "note_search",
          input: { query: "vault" },
          sources: [{ path: "Projects/Alpha.md", label: "Alpha" }],
          summary: "Searched notes for 'vault'",
        },
      ],
      clientTurnId: null,
    }),
  ]);
  // createdAt is a wall-clock ISO string; give the clock room to advance.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await sessions.create(
    agent({ id: "agent-2", name: "Archivist", driver: "hermes-cloud" }),
  );
  expect(first).toMatchObject({
    agentId: "agent-1",
    agentName: "Researcher",
    driver: "hermes-local",
    title: "",
    providerThreadId: null,
  });
  expect(first.id).toEqual(expect.any(String));
  expect(first.createdAt).toBe(first.updatedAt);
  // The driver/name fields are drift snapshots of the creating agent config.
  expect(second).toMatchObject({
    agentId: "agent-2",
    agentName: "Archivist",
    driver: "hermes-cloud",
    title: "",
    providerThreadId: null,
  });

  expect(user).toMatchObject({
    role: "user",
    content: "What notes mention the vault?",
    model: null,
    toolEvents: [],
    clientTurnId: "turn-1",
  });
  expect(user.id).toEqual(expect.any(String));
  expect(user.createdAt).toEqual(expect.any(String));
  expect(assistant).toMatchObject({ role: "assistant", model: "kimi-k2" });

  // Most recently active first (updatedAt desc).
  expect((await sessions.list()).map((s) => s.id)).toEqual([
    second.id,
    first.id,
  ]);
  // Messages persist per session in the chat_messages store.
  const stored = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(stored[first.id]).toEqual([user, assistant]);
  expect(stored[second.id]).toBeUndefined();
});

test("list orders by updatedAt, not createdAt", async () => {
  const sessions = new Sessions(store);
  const older = await sessions.create(agent());
  // createdAt is a wall-clock ISO string; give the clock room to advance.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const newer = await sessions.create(
    agent({ id: "agent-2", name: "Archivist" }),
  );
  expect((await sessions.list()).map((s) => s.id)).toEqual([
    newer.id,
    older.id,
  ]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  // Activity on the older-created session makes it lead the list.
  await sessions.touch(older.id);
  expect((await sessions.list()).map((s) => s.id)).toEqual([
    older.id,
    newer.id,
  ]);
});

test("remove writes a trash item and drops messages", async () => {
  const sessions = new Sessions(store);
  const created = await sessions.create(agent());
  const [user, assistant] = await sessions.appendMessages(created.id, [
    message(),
    message({
      role: "assistant",
      content: "Projects/Alpha.md mentions the vault.",
      model: "kimi-k2",
      clientTurnId: null,
    }),
  ]);
  await sessions.remove(created.id);

  // The session and its transcript are dropped from their stores...
  expect(await sessions.get(created.id)).toBeUndefined();
  expect(await sessions.list()).toEqual([]);
  const messages = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(messages[created.id]).toBeUndefined();

  // ...and moved into the existing trash flow as a chat-session item.
  const trash = await store.json<TrashItem[]>("trash", []);
  expect(trash).toHaveLength(1);
  const item = trash[0] as ChatSessionTrashItem;
  expect(item.kind).toBe("chat-session");
  expect(item.id).toEqual(expect.any(String));
  expect(item.deletedAt).toEqual(expect.any(String));
  expect(item.path).toEqual(expect.any(String));
  const payload = JSON.parse(item.content) as {
    session: ChatSession;
    messages: ChatMessage[];
  };
  expect(payload.session.id).toBe(created.id);
  expect(payload.session.agentName).toBe("Researcher");
  expect(payload.messages).toEqual([user, assistant]);
});

test("touch bumps updatedAt", async () => {
  const sessions = new Sessions(store);
  const created = await sessions.create(agent());
  await new Promise((resolve) => setTimeout(resolve, 5));
  const touched = await sessions.touch(created.id);
  expect(touched.updatedAt).not.toBe(created.updatedAt);
  expect(touched.createdAt).toBe(created.createdAt);
  expect((await sessions.get(created.id))?.updatedAt).toBe(touched.updatedAt);
});

test("unknown ids throw ApiError 404", async () => {
  const sessions = new Sessions(store);
  const calls: (() => Promise<unknown>)[] = [
    () => sessions.appendMessages("missing-id", [message()]),
    () => sessions.rename("missing-id", "Ghost"),
    () => sessions.setProviderThread("missing-id", "thread-1"),
    () => sessions.touch("missing-id"),
    () => sessions.remove("missing-id"),
  ];
  for (const call of calls) {
    const failure = await call().then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(404);
  }
  expect(await sessions.get("missing-id")).toBeUndefined();
});

test("rename and setProviderThread persist across re-instantiation", async () => {
  const created = await new Sessions(store).create(agent());
  await new Promise((resolve) => setTimeout(resolve, 5));
  const renamed = await new Sessions(store).rename(
    created.id,
    "Vault research",
  );
  expect(renamed.title).toBe("Vault research");
  expect(renamed.updatedAt).not.toBe(created.updatedAt);
  expect(renamed.createdAt).toBe(created.createdAt);

  const withThread = await new Sessions(store).setProviderThread(
    created.id,
    "thread-42",
  );
  expect(withThread.providerThreadId).toBe("thread-42");
  const revived = await new Sessions(new Store(dataRoot)).get(created.id);
  expect(revived).toEqual(withThread);

  const cleared = await new Sessions(store).setProviderThread(created.id, null);
  expect(cleared.providerThreadId).toBeNull();
});

test("appendMessages stamps ids and createdAt onto every message", async () => {
  const sessions = new Sessions(store);
  const created = await sessions.create(agent());
  const appended = await sessions.appendMessages(created.id, [
    message({ clientTurnId: "turn-a" }),
    message({ role: "assistant", content: "Answer", clientTurnId: null }),
  ]);
  expect(appended).toHaveLength(2);
  expect(new Set(appended.map((m) => m.id)).size).toBe(2);
  for (const m of appended) {
    expect(m.id).toEqual(expect.any(String));
    expect(m.createdAt).toEqual(expect.any(String));
    // Store-owned fields never echo caller input back unchanged.
    expect(m.id).not.toBe(m.clientTurnId);
  }
  const again = await sessions.appendMessages(created.id, [
    message({ clientTurnId: "turn-b" }),
  ]);
  expect(again[0].id).not.toBe(appended[0].id);
  const stored = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(stored[created.id]).toEqual([...appended, ...again]);
});

test("concurrent creates all persist", async () => {
  const sessions = new Sessions(store);
  const created = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      sessions.create(agent({ id: `agent-${i}`, name: `Agent ${i}` })),
    ),
  );
  expect(new Set(created.map((s) => s.id)).size).toBe(10);
  const listed = await sessions.list();
  expect(listed).toHaveLength(10);
  expect(new Set(listed.map((s) => s.id))).toEqual(
    new Set(created.map((s) => s.id)),
  );
});

test("concurrent appends to one session all persist", async () => {
  const sessions = new Sessions(store);
  const created = await sessions.create(agent());
  const appended = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      sessions.appendMessages(created.id, [
        message({ content: `m${i}`, clientTurnId: `turn-${i}` }),
      ]),
    ),
  );
  const stored = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(stored[created.id]).toHaveLength(10);
  expect(stored[created.id].map((m) => m.id).sort()).toEqual(
    appended.map((batch) => batch[0].id).sort(),
  );
});

test("concurrent appends across sessions do not overwrite each other", async () => {
  const sessions = new Sessions(store);
  const first = await sessions.create(agent());
  const second = await sessions.create(
    agent({ id: "agent-2", name: "Archivist" }),
  );
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      sessions.appendMessages((i % 2 ? second : first).id, [
        message({ content: `m${i}`, clientTurnId: `turn-${i}` }),
      ]),
    ),
  );
  // The two transcripts share one chat_messages object; neither may clobber
  // the other's writes.
  const stored = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(stored[first.id]).toHaveLength(5);
  expect(stored[second.id]).toHaveLength(5);
});

test("remove never swallows concurrent appends", async () => {
  const sessions = new Sessions(store);
  const created = await sessions.create(agent());
  const [seed] = await sessions.appendMessages(created.id, [
    message({ content: "seed" }),
  ]);
  const removal = sessions.remove(created.id);
  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      sessions.appendMessages(created.id, [
        message({ content: `m${i}`, clientTurnId: `turn-${i}` }),
      ]),
    ),
  );
  await removal;
  const trash = await store.json<TrashItem[]>("trash", []);
  expect(trash).toHaveLength(1);
  const item = trash[0] as ChatSessionTrashItem;
  const payload = JSON.parse(item.content) as {
    session: ChatSession;
    messages: ChatMessage[];
  };
  const trashed = new Set(payload.messages.map((m) => m.id));
  expect(trashed.has(seed.id)).toBe(true);
  // Every acknowledged append is either refused (404 once removed) or kept in
  // the trashed transcript — never silently dropped.
  for (const result of results) {
    if (result.status === "fulfilled") {
      expect(trashed.has(result.value[0].id)).toBe(true);
    } else {
      expect((result.reason as ApiError).status).toBe(404);
    }
  }
  const stored = await store.json<Record<string, ChatMessage[]>>(
    "chat_messages",
    {},
  );
  expect(stored[created.id]).toBeUndefined();
  expect(await sessions.get(created.id)).toBeUndefined();
});
