import { randomUUID } from "node:crypto";
import type {
  AgentConfig,
  AgentDriver,
  AgentToolId,
  ReasoningEffort,
} from "../shared/types.js";
import { ApiError, required, Store } from "./store.js";

const DRIVERS: readonly AgentDriver[] = [
  "openai-compatible",
  "hermes-cloud",
  "hermes-local",
];
const TOOL_IDS: readonly AgentToolId[] = ["note_search", "note_read", "date"];

/**
 * Read–modify–write chains keyed by backing-store root. Store.atomic keeps
 * each JSON write whole, but only this serializes the whole read-modify-write
 * sequence, so overlapping mutations cannot drop acknowledged changes —
 * across Agents instances sharing one data dir, not just within one.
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

export class Agents {
  constructor(private store: Store) {}
  list(): Promise<AgentConfig[]> {
    return this.store.json<AgentConfig[]>("agents", []);
  }
  async get(id: string): Promise<AgentConfig | undefined> {
    return (await this.list()).find((agent) => agent.id === id);
  }
  async create(
    input: Omit<AgentConfig, "id" | "createdAt" | "updatedAt">,
  ): Promise<AgentConfig> {
    return withLock(this.store.root, async () => {
      const now = new Date().toISOString();
      const agent: AgentConfig = {
        id: randomUUID(),
        ...validate(input),
        createdAt: now,
        updatedAt: now,
      };
      await this.store.putJson("agents", [...(await this.list()), agent]);
      return agent;
    });
  }
  async update(
    id: string,
    patch: Partial<Omit<AgentConfig, "id" | "createdAt">>,
  ): Promise<AgentConfig> {
    return withLock(this.store.root, async () => {
      const agents = await this.list();
      const current = agents.find((agent) => agent.id === id);
      if (!current) throw new ApiError(404, "Agent not found");
      // id/createdAt/updatedAt are never patchable; timestamps are owned here.
      const next: AgentConfig = {
        ...current,
        ...validate({
          name: patch.name ?? current.name,
          driver: patch.driver ?? current.driver,
          model: patch.model ?? current.model,
          baseUrl: patch.baseUrl ?? current.baseUrl,
          systemPrompt: patch.systemPrompt ?? current.systemPrompt,
          playbook: patch.playbook ?? current.playbook,
          tools: patch.tools ?? current.tools,
          reasoning: patch.reasoning ?? current.reasoning,
        }),
        updatedAt: new Date().toISOString(),
      };
      await this.store.putJson(
        "agents",
        agents.map((agent) => (agent.id === id ? next : agent)),
      );
      return next;
    });
  }
  async remove(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const agents = await this.list();
      if (!agents.some((agent) => agent.id === id))
        throw new ApiError(404, "Agent not found");
      await this.store.putJson(
        "agents",
        agents.filter((agent) => agent.id !== id),
      );
    });
  }
}

/** Shared create/update validation; every failure is a 400 ApiError. */
const isReasoning = (value: unknown): value is ReasoningEffort =>
  value === "low" || value === "medium" || value === "high";

const validate = (
  input: Omit<AgentConfig, "id" | "createdAt" | "updatedAt">,
): Omit<AgentConfig, "id" | "createdAt" | "updatedAt"> => {
  if (!DRIVERS.includes(input.driver))
    throw new ApiError(
      400,
      "driver must be openai-compatible, hermes-cloud, or hermes-local",
    );
  if (!Array.isArray(input.tools) || input.tools.some((t) => !TOOL_IDS.includes(t)))
    throw new ApiError(400, "tools must be note_search, note_read, or date");
  return {
    name: required(input.name, "name"),
    driver: input.driver,
    model: typeof input.model === "string" ? input.model : "",
    // baseUrl is only meaningful for openai-compatible; hermes drivers carry "".
    baseUrl:
      input.driver === "openai-compatible"
        ? required(input.baseUrl, "baseUrl")
        : "",
    systemPrompt:
      typeof input.systemPrompt === "string" ? input.systemPrompt : "",
    playbook: typeof input.playbook === "string" ? input.playbook : "",
    tools: [...new Set(input.tools)],
    // Absent means "provider default": the key is never written as a guess.
    ...(isReasoning(input.reasoning) ? { reasoning: input.reasoning } : {}),
  };
};
