import { randomUUID } from "node:crypto";
import type {
  AgentConfig,
  AgentDriver,
  ChatMessage,
  ChatSession,
  ChatSessionTrashItem,
  TrashItem,
} from "../shared/types.js";
import { isChatSessionTrashItem } from "../shared/types.js";
import { ApiError, required, revision, Store } from "./store.js";

const DRIVERS: readonly AgentDriver[] = [
  "openai-compatible",
  "hermes-cloud",
  "hermes-local",
];
type MessageInput = Omit<ChatMessage, "id" | "createdAt">;

/**
 * Read–modify–write chains keyed by backing-store root (same idiom as
 * server/agents.ts). Store.atomic keeps each JSON write whole, but only this
 * serializes the whole read-modify-write sequence — including remove's trash
 * hand-off — so overlapping mutations cannot drop acknowledged changes, across
 * Sessions instances sharing one data dir, not just within one.
 */
const chains = new Map<string, Promise<unknown>>();
const withLock = <T>(key: string, task: () => Promise<T>): Promise<T> => {
  const previous = chains.get(key) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  chains.set(key, next);
  void next
    .finally(() => {
      if (chains.get(key) === next) chains.delete(key);
    })
    .catch(() => {});
  return next;
};

/**
 * Chat sessions (chat_sessions.json) and transcripts (chat_messages.json),
 * both persisted through the Store JSON pattern. Deletes are never hard: a
 * removed session and its transcript move into the existing trash flow as a
 * `kind: "chat-session"` trash item.
 */
export class Sessions {
  constructor(private store: Store) {}
  /** Most recently active (updatedAt) first — the chat rail groups by activity. */
  async list(): Promise<ChatSession[]> {
    const sessions = await this.store.json<ChatSession[]>("chat_sessions", []);
    // updatedAt desc, then createdAt desc; equal timestamps keep reverse
    // insertion order so the most recently stored session still leads.
    return sessions
      .map((session, index) => ({ session, index }))
      .sort(
        (a, b) =>
          b.session.updatedAt.localeCompare(a.session.updatedAt) ||
          b.session.createdAt.localeCompare(a.session.createdAt) ||
          b.index - a.index,
      )
      .map((entry) => entry.session);
  }
  async get(id: string): Promise<ChatSession | undefined> {
    return (await this.sessions()).find((session) => session.id === id);
  }
  /** Snapshots agentId/name/driver (drift snapshot) at creation time. */
  async create(agent: AgentConfig): Promise<ChatSession> {
    return withLock(this.store.root, async () => {
      const now = new Date().toISOString();
      const session: ChatSession = {
        id: randomUUID(),
        agentId: required(agent?.id, "agent.id"),
        agentName: required(agent?.name, "agent.name"),
        driver: validDriver(agent?.driver),
        title: "",
        providerThreadId: null,
        createdAt: now,
        updatedAt: now,
      };
      await this.store.putJson("chat_sessions", [
        ...(await this.sessions()),
        session,
      ]);
      return session;
    });
  }
  /**
   * Appends messages, stamping store-owned `id`/`createdAt` on each. Bumps
   * `updatedAt`: a new message is session activity.
   * Trusted store interface: callers validate message and tool-event shapes
   * at the driver boundary; this only enforces the storage contract.
   */
  async appendMessages(
    sessionId: string,
    msgs: MessageInput[],
  ): Promise<ChatMessage[]> {
    return withLock(this.store.root, async () => {
      const session = await this.require(sessionId);
      if (!Array.isArray(msgs))
        throw new ApiError(400, "msgs must be an array of messages");
      for (const m of msgs) {
        if (m.role !== "user" && m.role !== "assistant")
          throw new ApiError(400, "role must be user or assistant");
        if (typeof m.content !== "string")
          throw new ApiError(400, "content must be text");
        if (!Array.isArray(m.toolEvents))
          throw new ApiError(400, "toolEvents must be an array");
      }
      const createdAt = new Date().toISOString();
      const stored: ChatMessage[] = msgs.map((m) => ({
        ...m,
        id: randomUUID(),
        createdAt,
      }));
      const messages = await this.messages();
      await this.store.putJson("chat_messages", {
        ...messages,
        [sessionId]: [...(messages[sessionId] ?? []), ...stored],
      });
      await this.save({ ...session, updatedAt: createdAt });
      return stored;
    });
  }
  async rename(id: string, title: string): Promise<ChatSession> {
    if (typeof title !== "string")
      throw new ApiError(400, "title must be text");
    return withLock(this.store.root, async () => {
      const session = await this.require(id);
      return this.save({
        ...session,
        title,
        updatedAt: new Date().toISOString(),
      });
    });
  }
  async setProviderThread(
    id: string,
    providerThreadId: string | null,
  ): Promise<ChatSession> {
    if (providerThreadId !== null && typeof providerThreadId !== "string")
      throw new ApiError(400, "providerThreadId must be text or null");
    return withLock(this.store.root, async () => {
      const session = await this.require(id);
      return this.save({
        ...session,
        providerThreadId,
        updatedAt: new Date().toISOString(),
      });
    });
  }
  /** Bumps `updatedAt` only; the explicit activity marker for the session. */
  async touch(id: string): Promise<ChatSession> {
    return withLock(this.store.root, async () => {
      const session = await this.require(id);
      return this.save({ ...session, updatedAt: new Date().toISOString() });
    });
  }
  /**
   * Moves the session and its transcript into the existing trash flow, then
   * drops them from their stores. The trash write happens first so a crash in
   * between never loses the transcript.
   */
  async remove(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const session = await this.require(id);
      const messages = await this.messages();
      const content = JSON.stringify(
        { session, messages: messages[id] ?? [] },
        null,
        2,
      );
      const item: ChatSessionTrashItem = {
        kind: "chat-session",
        path: `chat-sessions/${session.id}`,
        content,
        revision: revision(content),
        id: randomUUID(),
        deletedAt: new Date().toISOString(),
      };
      const trash = await this.store.json<TrashItem[]>("trash", []);
      await this.store.putJson("trash", [...trash, item]);
      await this.store.putJson(
        "chat_sessions",
        (await this.sessions()).filter((s) => s.id !== id),
      );
      const { [id]: _dropped, ...rest } = messages;
      await this.store.putJson("chat_messages", rest);
    });
  }
  /**
   * Restores a `kind: "chat-session"` trash record written by `remove` back
   * into the sessions/messages stores — never as a note. Restores the exact
   * session and transcript that were deleted.
   */
  async restoreFromTrash(trashId: string): Promise<ChatSession> {
    return withLock(this.store.root, async () => {
      const items = await this.store.json<TrashItem[]>("trash", []);
      const item = items.find((i) => i.id === required(trashId, "id"));
      if (!item) throw new ApiError(404, "Trash item not found");
      if (!isChatSessionTrashItem(item))
        throw new ApiError(400, "That trash item is not a chat session");
      let payload: unknown;
      try {
        payload = JSON.parse(item.content);
      } catch {
        throw new ApiError(500, "Trash record is not a valid chat session");
      }
      const { session, messages } = (payload ?? {}) as {
        session?: ChatSession;
        messages?: ChatMessage[];
      };
      if (
        !session ||
        typeof session.id !== "string" ||
        !Array.isArray(messages)
      )
        throw new ApiError(500, "Trash record is not a valid chat session");
      const existing = (await this.sessions()).find((s) => s.id === session.id);
      if (existing)
        throw new ApiError(409, "A chat session with this id already exists");
      await this.store.putJson("chat_sessions", [
        ...(await this.sessions()),
        session,
      ]);
      const all = await this.messages();
      await this.store.putJson("chat_messages", {
        ...all,
        [session.id]: messages,
      });
      await this.store.putJson(
        "trash",
        items.filter((i) => i.id !== item.id),
      );
      return session;
    });
  }

  private async sessions(): Promise<ChatSession[]> {
    return this.store.json<ChatSession[]>("chat_sessions", []);
  }
  private async messages(): Promise<Record<string, ChatMessage[]>> {
    return this.store.json<Record<string, ChatMessage[]>>("chat_messages", {});
  }
  private async require(id: string): Promise<ChatSession> {
    const session = (await this.sessions()).find((s) => s.id === id);
    if (!session) throw new ApiError(404, "Session not found");
    return session;
  }
  private async save(next: ChatSession): Promise<ChatSession> {
    await this.store.putJson(
      "chat_sessions",
      (await this.sessions()).map((s) => (s.id === next.id ? next : s)),
    );
    return next;
  }
}

const validDriver = (driver: unknown): AgentDriver => {
  if (!DRIVERS.includes(driver as AgentDriver))
    throw new ApiError(
      400,
      "driver must be openai-compatible, hermes-cloud, or hermes-local",
    );
  return driver as AgentDriver;
};
