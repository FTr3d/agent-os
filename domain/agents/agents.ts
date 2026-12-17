import { randomUUID } from "node:crypto";
import type {
  AgentConfig,
  AgentDriver,
  AgentToolId,
  CredentialSummary,
  ReasoningEffort,
  Route,
} from "../../shared/types.js";
import { ApiError, required, Store } from "../core/store.js";
import { AGENT_TOOL_IDS } from "./agent-tools.js";
import { withLock } from "../workspace/locks.js";
import type { Credentials } from "./credentials.js";
import type { Routes } from "./routes.js";

const DRIVERS: readonly AgentDriver[] = [
  "openai-compatible",
  "hermes-cloud",
  "hermes-local",
];
/** Every id the product knows, so a valid agent survives a disabled run. */
const TOOL_IDS: readonly AgentToolId[] = AGENT_TOOL_IDS;

/**
 * Wiring the agent store needs for routes: lookup to validate a saved
 * `defaultRouteId`, and the credential/route factories the load-time
 * migration uses to give legacy agents a generated route. Structural, so
 * drivers stay unaware of the concrete stores.
 */
export type AgentStoreDeps = {
  routes: Routes;
  credentials: Credentials;
  /** Resolved instance env; the migration reads the legacy driver key from it. */
  env: NodeJS.ProcessEnv;
};

export class Agents {
  constructor(
    private store: Store,
    private deps?: AgentStoreDeps,
  ) {}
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
        ...(await this.validate(input)),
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
      // defaultRouteId is merged explicitly so patching undefined keeps the
      // saved route and patching null releases the agent back to legacy.
      const routeId =
        patch.defaultRouteId !== undefined
          ? patch.defaultRouteId
          : (current.defaultRouteId ?? null);
      const { defaultRouteId, ...rest } = await this.validate({
        name: patch.name ?? current.name,
        driver: patch.driver ?? current.driver,
        model: patch.model ?? current.model,
        baseUrl: patch.baseUrl ?? current.baseUrl,
        systemPrompt: patch.systemPrompt ?? current.systemPrompt,
        playbook: patch.playbook ?? current.playbook,
        tools: patch.tools ?? current.tools,
        reasoning: patch.reasoning ?? current.reasoning,
        defaultRouteId: routeId,
      });
      const next: AgentConfig = {
        ...current,
        ...rest,
        ...(defaultRouteId ? { defaultRouteId } : { defaultRouteId: null }),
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

  /* ---------------------------------------------------------------- *
   * defaultRouteId (agent-wiring plan, T3)
   * ---------------------------------------------------------------- */

  /**
   * Load-time repair: every pre-existing openai-compatible agent — the ones
   * that carry driver/model/baseUrl — gains one route named after the agent
   * and is pointed at it, so nothing breaks on load and the agent editor has
   * a route to show. Hermes agents keep their driver fields without a route.
   * Idempotent by `defaultRouteId`; safe to call on every boot.
   */
  async migrateRoutes(): Promise<void> {
    if (!this.deps)
      throw new ApiError(500, "Route table is not wired to the agent store");
    const agents = await this.list();
    for (const agent of agents) {
      if (agent.defaultRouteId || agent.driver !== "openai-compatible")
        continue;
      const candidate = await this.freeOrAdoptableRoute(agent);
      if (typeof candidate !== "string") {
        await this.writeDefaultRoute(agent.id, candidate.id);
        continue;
      }
      const name = candidate;
      const credential = await this.migratedCredential(name);
      const route = await this.deps.routes.create({
        name,
        description: `Default route migrated from agent "${agent.name}" (endpoint ${agent.baseUrl}).`,
        credentialId: credential.id,
        model: agent.model,
        baseUrl: agent.baseUrl,
        params: agent.reasoning ? { reasoning_effort: agent.reasoning } : {},
        fallbackRouteIds: [],
      });
      // A repair, not a save: the merged write skips user-save validation so a
      // migrated agent whose generated credential is still a placeholder
      // (instance key not yet set in the Providers screen) stays loadable.
      // Save validation (below) refuses further edits until that key exists —
      // exactly the plan's "an agent pointed at a placeholder route cannot be
      // saved".
      await this.writeDefaultRoute(agent.id, route.id);
    }
  }

  /**
   * A deterministic name for the generated route: the agent's own name unless
   * taken; an existing agent-mirror route (same model, same endpoint, usable
   * credential) is adopted so reruns after a partial migration are stable
   * instead of spawning duplicate routes.
   */
  private async freeOrAdoptableRoute(
    agent: AgentConfig,
  ): Promise<string | Route> {
    const existing = await this.deps!.routes.list();
    const adoptable = async (route: Route): Promise<boolean> => {
      if (
        route.model !== agent.model ||
        (route.baseUrl ?? "") !== agent.baseUrl
      )
        return false;
      const credential = await this.deps!.credentials.get(route.credentialId);
      return Boolean(credential?.set);
    };
    const tries = [`${agent.name}`, `${agent.name} (agent)`];
    for (let n = 2; n <= 25; n++) tries.push(`${agent.name} (agent ${n})`);
    for (const candidate of tries) {
      const hit = existing.find((route) => route.name === candidate);
      if (!hit) return candidate;
      if (await adoptable(hit)) return hit;
    }
    throw new ApiError(
      409,
      `No free route name for migrated agent "${agent.name}"`,
      "route-name-exhausted",
    );
  }

  /**
   * The generated route's credential. With an instance master secret and a
   * legacy driver key in the env, the key is stored as a real credential so
   * the route can serve turns; otherwise the row is a placeholder and the
   * agent keeps answering on its legacy fields until a key is set.
   */
  private async migratedCredential(label: string): Promise<CredentialSummary> {
    const provider = "custom" as const;
    const secret = (this.deps!.env.OPENAI_API_KEY ?? "").trim() || "";
    if (secret) {
      try {
        return await this.deps!.credentials.create({
          provider,
          kind: "api_key",
          label,
          secret,
        });
      } catch (error) {
        // A rerun collides on provider+label after the credential landed but
        // before the agent was linked: reuse instead of failing.
        const existing = (await this.deps!.credentials.list()).find(
          (entry) => entry.provider === provider && entry.label === label,
        );
        if (existing) return existing;
        throw error;
      }
    }
    return this.deps!.credentials.placeholder(provider, label);
  }

  /** Repair write: links a default route without user-save validation. */
  private async writeDefaultRoute(id: string, routeId: string): Promise<void> {
    await withLock(this.store.root, async () => {
      const agents = await this.list();
      const current = agents.find((agent) => agent.id === id);
      if (!current || current.defaultRouteId === routeId) return;
      const next: AgentConfig = {
        ...current,
        defaultRouteId: routeId,
        updatedAt: new Date().toISOString(),
      };
      await this.store.putJson(
        "agents",
        agents.map((agent) => (agent.id === id ? next : agent)),
      );
    });
  }

  /** Shared create/update validation; every failure is a 400 ApiError. */
  private async validate(
    input: Omit<AgentConfig, "id" | "createdAt" | "updatedAt">,
  ): Promise<Omit<AgentConfig, "id" | "createdAt" | "updatedAt">> {
    if (!DRIVERS.includes(input.driver))
      throw new ApiError(
        400,
        "driver must be openai-compatible, hermes-cloud, or hermes-local",
      );
    if (
      !Array.isArray(input.tools) ||
      input.tools.some((t) => !TOOL_IDS.includes(t))
    )
      throw new ApiError(400, "tools must be note_search, note_read, or date");
    const routeId = input.defaultRouteId;
    if (routeId !== undefined && routeId !== null && routeId !== "")
      await this.validateDefaultRoute(routeId);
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
      defaultRouteId: routeId ?? null,
    };
  }

  /**
   * A saved default route must exist and must not point at a placeholder
   * credential (set:false): an agent can never be saved onto a route that
   * cannot run a turn. Legacy driver fields keep their meaning for the
   * hermes drivers and for the legacy mirror on openai-compatible agents.
   */
  private async validateDefaultRoute(routeId: string): Promise<void> {
    if (!this.deps)
      throw new ApiError(500, "Route table is not wired to the agent store");
    const route = await this.deps.routes.get(routeId);
    if (!route)
      throw new ApiError(
        400,
        "defaultRouteId does not name an existing route",
        "default-route-missing",
      );
    const credential = await this.deps.credentials.get(route.credentialId);
    if (!credential)
      throw new ApiError(
        400,
        "The default route's credential does not exist",
        "default-route-credential-missing",
      );
    if (!credential.set)
      throw new ApiError(
        400,
        "The default route points at a credential with no key set",
        "default-route-placeholder",
      );
  }
}

/** One effort level, validated for save; absent means provider default. */
const isReasoning = (value: unknown): value is ReasoningEffort =>
  value === "low" || value === "medium" || value === "high";
