import { randomUUID } from "node:crypto";
import type {
  ReasoningEffort,
  Route,
  RouteCreateRequest,
} from "../../shared/types.js";
import { ApiError, Store } from "../core/store.js";
import { withLock } from "../workspace/locks.js";
import type { Credentials } from "./credentials.js";

const EFFORTS: readonly ReasoningEffort[] = ["low", "medium", "high"];
const MAX_NAME = 100;
const MAX_DESCRIPTION = 4000;
const MAX_MODEL = 200;

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, `${name} is required`);
  return value.trim();
};

/** Bounded text with a fixed per-field message; never echoes the input. */
const bounded = (
  value: unknown,
  name: string,
  max: number,
  code = `${name}-too-long`,
): string => {
  const out = text(value, name);
  if (out.length > max)
    throw new ApiError(400, `${name} must be at most ${max} characters`, code);
  return out;
};

/** Walks the fallback graph from one route; true when it returns to itself. */
const reaches = (
  from: string,
  target: string,
  edges: (id: string) => string[],
  seen = new Set<string>(),
): boolean => {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return edges(from).some((next) => reaches(next, target, edges, seen));
};

/**
 * Route table. A route names its provider account (credential) and model
 * directly — there is no separate connection entity — and carries the
 * description an agent reads when choosing it.
 */
export class Routes {
  constructor(
    private store: Store,
    private credentials: Credentials,
  ) {}

  list(): Promise<Route[]> {
    return this.store.json<Route[]>("routes", []);
  }

  /** Routes that reference one credential; the delete gate consumes this. */
  async byCredential(credentialId: string): Promise<Route[]> {
    return (await this.list()).filter(
      (route) => route.credentialId === credentialId,
    );
  }

  async get(id: string): Promise<Route | undefined> {
    return (await this.list()).find((route) => route.id === id);
  }

  private async validate(
    input: RouteCreateRequest,
    existing: Route[],
    selfId?: string,
  ): Promise<Omit<Route, "id" | "createdAt" | "updatedAt">> {
    // Name comparison is exact (case-sensitive) by decision: the import merges
    // by exact name, and near-collisions stay visible instead of silently
    // overwriting each other.
    const name = bounded(input?.name, "name", MAX_NAME);
    const description = bounded(
      input?.description,
      "description (the routing signal an agent reads)",
      MAX_DESCRIPTION,
      "description-too-long",
    );
    const model = bounded(input?.model, "model", MAX_MODEL);
    const credentialId = text(input?.credentialId, "credentialId");
    if (!(await this.credentials.get(credentialId)))
      throw new ApiError(
        400,
        "Unknown credential for this route",
        "credential-missing",
      );
    if (existing.some((route) => route.id !== selfId && route.name === name))
      throw new ApiError(
        409,
        "A route with that name already exists",
        "route-name-taken",
      );

    // Optional explicit endpoint; "" (or absent) resolves to the provider's
    // own base at dispatch time.
    const rawBaseUrl = input?.baseUrl;
    let baseUrl = "";
    if (rawBaseUrl !== undefined && rawBaseUrl !== null && rawBaseUrl !== "") {
      baseUrl = text(rawBaseUrl, "baseUrl");
      try {
        const parsed = new URL(baseUrl);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
          throw new Error("bad protocol");
      } catch {
        throw new ApiError(
          400,
          "baseUrl must be an http(s) URL",
          "route-base-url",
        );
      }
    }

    const reasoning = input?.params?.reasoning_effort;
    if (reasoning !== undefined && !EFFORTS.includes(reasoning))
      throw new ApiError(400, `Unknown reasoning_effort: ${String(reasoning)}`);

    const fallbackRouteIds = input?.fallbackRouteIds ?? [];
    if (!Array.isArray(fallbackRouteIds))
      throw new ApiError(400, "fallbackRouteIds must be a list");
    const known = new Set(existing.map((route) => route.id));
    if (selfId) known.add(selfId);
    for (const id of fallbackRouteIds) {
      if (typeof id !== "string" || !known.has(id))
        throw new ApiError(
          400,
          "Fallback route does not exist",
          "fallback-missing",
        );
      if (selfId && id === selfId)
        throw new ApiError(
          400,
          "A route cannot fall back to itself",
          "fallback-self",
        );
    }
    if (new Set(fallbackRouteIds).size !== fallbackRouteIds.length)
      throw new ApiError(
        400,
        "Fallback routes must be unique",
        "fallback-duplicate",
      );

    const edges = (id: string) =>
      id === selfId
        ? fallbackRouteIds
        : (existing.find((r) => r.id === id)?.fallbackRouteIds ?? []);
    if (selfId && fallbackRouteIds.some((id) => reaches(id, selfId, edges)))
      throw new ApiError(400, "Fallback routes form a cycle", "fallback-cycle");

    return {
      name,
      description,
      credentialId,
      model,
      baseUrl,
      params: reasoning ? { reasoning_effort: reasoning } : {},
      fallbackRouteIds,
    };
  }

  async create(input: RouteCreateRequest): Promise<Route> {
    return withLock(this.store.root, async () => {
      const existing = await this.list();
      const now = new Date().toISOString();
      const route: Route = {
        id: randomUUID(),
        ...(await this.validate(input, existing)),
        createdAt: now,
        updatedAt: now,
      };
      await this.store.putJson("routes", [...existing, route]);
      return route;
    });
  }

  async update(id: string, patch: Partial<RouteCreateRequest>): Promise<Route> {
    return withLock(this.store.root, async () => {
      const existing = await this.list();
      const current = existing.find((route) => route.id === id);
      if (!current) throw new ApiError(404, "Route not found");
      const next: Route = {
        ...current,
        ...(await this.validate(
          {
            name: patch.name ?? current.name,
            description: patch.description ?? current.description,
            credentialId: patch.credentialId ?? current.credentialId,
            model: patch.model ?? current.model,
            // patch.baseUrl === undefined keeps the saved endpoint; null clears it.
            baseUrl:
              patch.baseUrl !== undefined
                ? patch.baseUrl
                : (current.baseUrl ?? ""),
            params: patch.params ?? current.params,
            fallbackRouteIds:
              patch.fallbackRouteIds ?? current.fallbackRouteIds,
          },
          existing,
          id,
        )),
        updatedAt: new Date().toISOString(),
      };
      await this.store.putJson(
        "routes",
        existing.map((route) => (route.id === id ? next : route)),
      );
      return next;
    });
  }

  async remove(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const existing = await this.list();
      const next = existing.filter((route) => route.id !== id);
      if (next.length === existing.length)
        throw new ApiError(404, "Route not found");
      // Dangling fallbacks are refused at write time, so removal must repair
      // references or the table would carry ids nothing can resolve.
      const repaired = next.map((route) => ({
        ...route,
        fallbackRouteIds: route.fallbackRouteIds.filter((ref) => ref !== id),
      }));
      await this.store.putJson("routes", repaired);
    });
  }
}
