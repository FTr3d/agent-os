import { parse } from "yaml";
import type {
  CredentialSummary,
  HermesImportApplyRequest,
  HermesImportApplyResult,
  HermesImportPreview,
  HermesRouteImportItem,
  ReasoningEffort,
} from "../../shared/types.js";
import { ApiError } from "../core/store.js";
import type { Credentials } from "../agents/credentials.js";
import type { Routes } from "../agents/routes.js";
import type { McpConnections } from "../agents/mcp-connections.js";

const EFFORTS: readonly ReasoningEffort[] = ["low", "medium", "high"];
const MAX_NAME = 100;
const MAX_DESCRIPTION = 4000;
const MAX_MODEL = 200;

/**
 * A parsed Hermes config, reduced to the shapes the import maps:
 *   delegation.backends.model_map.options[]  → routes
 *   model.{default,provider,base_url}        → the default route
 *   fallback_providers[] (per option and top-level) → ordered fallbacks
 *   mcp_servers URL entries                  → connections
 *   mcp_servers stdio entries                → skipped, never spawned
 */
type ParsedOption = {
  name: string;
  description: string;
  provider: string;
  model: string;
  baseUrl: string;
  reasoningEffort?: ReasoningEffort;
  fallbackProviders: string[];
};
type ParsedConnection = {
  name: string;
  transport: "http" | "sse";
  url: string;
  token: string | null;
};
type ParsedConfig = {
  options: ParsedOption[];
  defaultRoute: ParsedOption | null;
  connections: ParsedConnection[];
  skipped: { name: string; reason: string; command: string }[];
  warnings: string[];
};

/** Fixed parser messages: a bad file never echoes its own bytes. */
export const INVALID_HERMES_CONFIG =
  "The config file is not a valid Hermes config.yaml";

const str = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";
const effortOf = (value: unknown): ReasoningEffort | undefined =>
  EFFORTS.includes(value as ReasoningEffort)
    ? (value as ReasoningEffort)
    : undefined;
const commandText = (value: unknown): string =>
  Array.isArray(value)
    ? value.map((part) => String(part)).join(" ")
    : typeof value === "string"
      ? value
      : "";
const asRecord = (
  value: unknown,
  label: string,
  warnings: string[],
): Record<string, unknown> | null => {
  if (value === undefined) return null;
  if (value !== null && typeof value === "object" && !Array.isArray(value))
    return value as Record<string, unknown>;
  warnings.push(`${label} is not a mapping; ignored`);
  return null;
};

/**
 * Hermes config.yaml import (agent-wiring plan, T6). Parse to a preview
 * document merged against the current route table by exact name — nothing is
 * written until an apply names its ticked items. Providers without a
 * credential get a placeholder credential marked "needs key";
 * `model.{default,provider,base_url}` becomes the default route with the
 * top-level `fallback_providers` as its ordered fallbacks;
 * `mcp_servers` URL entries become connections (a token is sealed into the
 * credential store and never echoed); stdio servers are listed as skipped
 * because they run on their own machine — this module never spawns anything.
 */
export class HermesImporter {
  constructor(
    private routes: Routes,
    private credentials: Credentials,
    private connections: McpConnections,
  ) {}

  /** Parse the config defensively; every unknown shape becomes a warning. */
  parseConfig(configText: unknown): ParsedConfig {
    if (typeof configText !== "string" || !configText.trim())
      throw new ApiError(400, INVALID_HERMES_CONFIG, "import-invalid");
    let root: unknown;
    try {
      root = parse(configText);
    } catch {
      throw new ApiError(400, INVALID_HERMES_CONFIG, "import-invalid");
    }
    if (root === null || typeof root !== "object" || Array.isArray(root))
      throw new ApiError(400, INVALID_HERMES_CONFIG, "import-invalid");
    const config = root as Record<string, unknown>;
    const warnings: string[] = [];

    const options: ParsedOption[] = [];
    const delegation = asRecord(config.delegation, "delegation", warnings);
    const backends = delegation
      ? asRecord(delegation.backends, "delegation.backends", warnings)
      : null;
    const modelMap = backends
      ? asRecord(backends.model_map, "delegation.backends.model_map", warnings)
      : null;
    const rawOptions = modelMap?.options;
    if (rawOptions !== undefined && !Array.isArray(rawOptions))
      warnings.push(
        "delegation.backends.model_map.options is not a list; ignored",
      );
    for (const raw of Array.isArray(rawOptions) ? rawOptions : []) {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        warnings.push("a model_map option is not a mapping; ignored");
        continue;
      }
      const option = raw as Record<string, unknown>;
      const name = str(option.name);
      if (!name || name.length > MAX_NAME) {
        warnings.push("a model_map option has no usable name; ignored");
        continue;
      }
      const model = str(option.model);
      const provider = str(option.provider);
      if (!model || model.length > MAX_MODEL || !provider) {
        warnings.push(
          `option "${name}" is missing its provider or model; ignored`,
        );
        continue;
      }
      options.push({
        name,
        description: str(option.description).slice(0, MAX_DESCRIPTION),
        provider,
        model,
        baseUrl: str(option.base_url),
        ...(effortOf(option.reasoning_effort)
          ? { reasoningEffort: effortOf(option.reasoning_effort) }
          : {}),
        fallbackProviders: Array.isArray(option.fallback_providers)
          ? option.fallback_providers.map((entry) => str(entry)).filter(Boolean)
          : [],
      });
    }

    const model = asRecord(config.model, "model", warnings);
    let defaultRoute: ParsedOption | null = null;
    if (model) {
      const name = str(model.default);
      if (name) {
        defaultRoute = {
          name: "default",
          description: "Hermes default model",
          provider: str(model.provider),
          model: name,
          baseUrl: str(model.base_url),
          fallbackProviders: Array.isArray(model.fallback_providers)
            ? model.fallback_providers
                .map((entry) => str(entry))
                .filter(Boolean)
            : [],
        };
      } else {
        warnings.push("model.default is missing; no default route imported");
      }
    }

    const connections: ParsedConnection[] = [];
    const skipped: ParsedConfig["skipped"] = [];
    const rawServers = asRecord(config.mcp_servers, "mcp_servers", warnings);
    for (const [name, raw] of Object.entries(rawServers ?? {})) {
      if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
        skipped.push({ name, reason: "runs on your machine", command: "" });
        continue;
      }
      const server = raw as Record<string, unknown>;
      // stdio shape: a command, or an explicit stdio type, is a server that
      // lives on its own machine — reported as skipped, never spawned.
      const type = str(server.type);
      const command = commandText(server.command);
      const url = str(server.url);
      if (type === "stdio" || (!url && command)) {
        skipped.push({
          name,
          reason: "runs on your machine",
          command: command || type || "(no command shown)",
        });
        continue;
      }
      if (!url) {
        warnings.push(`mcp server "${name}" has no url; ignored`);
        continue;
      }
      connections.push({
        name,
        ...(type === "sse"
          ? { transport: "sse" as const }
          : { transport: "http" as const }),
        url,
        token: str(server.token) || str(server.auth_token) || null,
      });
    }

    return { options, defaultRoute, connections, skipped, warnings };
  }

  /** Credential for one imported route's provider (resolved, never created). */
  private async credentialFor(
    provider: string,
  ): Promise<HermesRouteImportItem["credential"]> {
    const existing = (await this.credentials.list()).filter(
      (entry) => entry.provider === provider,
    );
    if (existing.length > 0) {
      const credential = existing[0];
      return {
        id: credential.id,
        label: credential.label,
        needsKey: !credential.set,
      };
    }
    return { label: `${provider} (needs key)`, needsKey: true };
  }

  /**
   * Merges one parsed route against the current table by exact name.
   * `resolveId` maps a fallback name to the id the current table would use;
   * an unresolvable name cannot be compared and keeps the item ticked as an
   * update unless the import is fresh (an add has nothing to diff).
   */
  private async diffRoute(
    imported: ParsedOption,
    existingRouteList: Awaited<ReturnType<Routes["list"]>>,
    resolveId: (name: string) => string | null,
  ): Promise<HermesRouteImportItem> {
    const name = imported.name;
    const item: HermesRouteImportItem = {
      name,
      action: "add",
      ticked: true,
      description:
        imported.description || `Imported route for ${imported.provider}`,
      model: imported.model,
      provider: imported.provider,
      ...(imported.baseUrl ? { baseUrl: imported.baseUrl } : {}),
      ...(imported.reasoningEffort
        ? { reasoningEffort: imported.reasoningEffort }
        : {}),
      fallbackNames: [...imported.fallbackProviders],
      unresolvedFallbacks: [],
      credential: await this.credentialFor(imported.provider),
    };
    const current = existingRouteList.find((route) => route.name === name);
    if (current) {
      const resolvedIds = imported.fallbackProviders.map(resolveId);
      const fullyResolved =
        resolvedIds.length === imported.fallbackProviders.length &&
        resolvedIds.every((id) => id !== null);
      const identical =
        current.description === item.description &&
        current.model === item.model &&
        (current.baseUrl ?? "") === (item.baseUrl ?? "") &&
        (current.params?.reasoning_effort ?? undefined) ===
          (item.reasoningEffort ?? undefined) &&
        (!fullyResolved ||
          JSON.stringify(current.fallbackRouteIds) ===
            JSON.stringify(resolvedIds));
      item.action = identical ? "unchanged" : "update";
      item.ticked = !identical;
    }
    return item;
  }

  async preview(configText: unknown): Promise<HermesImportPreview> {
    const parsed = this.parseConfig(configText);
    const existingRoutes = await this.routes.list();
    const resolveId = (name: string): string | null =>
      existingRoutes.find((route) => route.name === name)?.id ?? null;
    const importNames = new Set<string>([
      ...parsed.options.map((option) => option.name),
      ...(parsed.defaultRoute ? [parsed.defaultRoute.name] : []),
    ]);

    const routes: HermesRouteImportItem[] = [];
    for (const imported of parsed.options) {
      const item = await this.diffRoute(imported, existingRoutes, resolveId);
      item.unresolvedFallbacks = imported.fallbackProviders.filter(
        (fallback) =>
          !importNames.has(fallback) && resolveId(fallback) === null,
      );
      routes.push(item);
    }
    let defaultRouteName: string | null = null;
    if (parsed.defaultRoute) {
      const item = await this.diffRoute(
        parsed.defaultRoute,
        existingRoutes,
        resolveId,
      );
      item.unresolvedFallbacks = parsed.defaultRoute.fallbackProviders.filter(
        (fallback) =>
          !importNames.has(fallback) && resolveId(fallback) === null,
      );
      routes.push(item);
      defaultRouteName = item.name;
    }
    const keptRoutes = existingRoutes
      .filter((route) => !importNames.has(route.name))
      .map((route) => ({ id: route.id, name: route.name }));

    const existingConnections = await this.connections.list();
    const connections = [];
    for (const imported of parsed.connections) {
      const current = existingConnections.find(
        (connection) => connection.name === imported.name,
      );
      const action = !current
        ? ("add" as const)
        : current.transport === imported.transport &&
            current.url === imported.url
          ? ("unchanged" as const)
          : ("update" as const);
      connections.push({
        name: imported.name,
        transport: imported.transport,
        url: imported.url,
        hasToken: imported.token !== null,
        action,
        ticked: action !== "unchanged",
      });
    }
    const importedConnectionNames = new Set(
      connections.map((item) => item.name),
    );
    const keptConnections = existingConnections
      .filter((connection) => !importedConnectionNames.has(connection.name))
      .map((connection) => ({ id: connection.id, name: connection.name }));

    return {
      routes,
      keptRoutes,
      connections,
      keptConnections,
      skipped: parsed.skipped,
      defaultRouteName,
      warnings: parsed.warnings,
    };
  }

  async apply(
    request: HermesImportApplyRequest,
  ): Promise<HermesImportApplyResult> {
    const parsed = this.parseConfig(request?.config);
    const preview = await this.preview(request?.config);
    const wantedRoutes =
      request?.apply?.routes === undefined
        ? preview.routes.filter((item) => item.ticked)
        : preview.routes
            .filter((item) => item.ticked)
            .filter((item) => request?.apply?.routes?.includes(item.name));
    const wantedConnections =
      request?.apply?.connections === undefined
        ? preview.connections.filter((item) => item.ticked)
        : preview.connections
            .filter((item) => item.ticked)
            .filter((item) => request?.apply?.connections?.includes(item.name));

    const appliedRoutes: HermesImportApplyResult["appliedRoutes"] = [];
    const placeholderCredentials: HermesImportApplyResult["placeholderCredentials"] =
      [];
    // First pass: create/update every wanted route WITHOUT fallbacks so each
    // referenced name resolves to an id by the wiring pass.
    for (const item of wantedRoutes) {
      const credential = await this.ensureCredential(item.provider);
      if (credential.created)
        placeholderCredentials.push({
          id: credential.id,
          provider: item.provider,
          label: credential.label,
        });
      const existing = (await this.routes.list()).find(
        (route) => route.name === item.name,
      );
      const fields = {
        name: item.name,
        description: item.description,
        credentialId: credential.id,
        model: item.model,
        ...(item.baseUrl !== undefined ? { baseUrl: item.baseUrl } : {}),
        params: item.reasoningEffort
          ? { reasoning_effort: item.reasoningEffort }
          : {},
      };
      if (existing) {
        await this.routes.update(existing.id, {
          ...fields,
          fallbackRouteIds: [],
        });
        appliedRoutes.push({
          id: existing.id,
          name: item.name,
          action: "update",
        });
      } else {
        const created = await this.routes.create({
          ...fields,
          fallbackRouteIds: [],
        });
        appliedRoutes.push({ id: created.id, name: item.name, action: "add" });
      }
    }
    // Second pass: wire fallbacks in config order. A name resolves to a route
    // created moments earlier in this apply, or to any current route.
    for (const item of wantedRoutes) {
      const currentRoutes = await this.routes.list();
      const route = currentRoutes.find((r) => r.name === item.name);
      if (!route) continue;
      const fallbackIds: string[] = [];
      for (const name of item.fallbackNames) {
        const id = currentRoutes.find((r) => r.name === name)?.id;
        if (id && id !== route.id) fallbackIds.push(id);
      }
      if (
        JSON.stringify(route.fallbackRouteIds) !== JSON.stringify(fallbackIds)
      )
        await this.routes.update(route.id, { fallbackRouteIds: fallbackIds });
    }

    const appliedConnections: HermesImportApplyResult["appliedConnections"] =
      [];
    for (const item of wantedConnections) {
      const existing = await this.connections.byName(item.name);
      const imported = parsed.connections.find(
        (connection) => connection.name === item.name,
      );
      if (!imported) continue;
      const secretRef = imported.token
        ? await this.ensureMcpToken(item.name, imported.token)
        : null;
      if (existing) {
        const next = await this.connections.update(existing.id, {
          url: imported.url,
          transport: imported.transport,
          ...(secretRef !== null ? { secretRef } : {}),
        });
        appliedConnections.push({
          id: next.id,
          name: next.name,
          action: "update",
        });
      } else {
        const created = await this.connections.create({
          name: item.name,
          transport: imported.transport,
          url: imported.url,
          secretRef,
          enabled: true,
        });
        appliedConnections.push({
          id: created.id,
          name: created.name,
          action: "add",
        });
      }
    }

    return {
      appliedRoutes,
      appliedConnections,
      placeholderCredentials,
      skipped: preview.skipped,
      warnings: preview.warnings,
    };
  }

  /** Existing-or-placeholder credential for an imported route's provider. */
  private async ensureCredential(
    provider: string,
  ): Promise<{ id: string; label: string; created: boolean }> {
    const existing = (await this.credentials.list()).find(
      (entry) => entry.provider === provider,
    );
    if (existing)
      return { id: existing.id, label: existing.label, created: false };
    const label = `${provider} (needs key)`;
    const created = await this.credentials.placeholder(
      provider as never,
      label,
    );
    return { id: created.id, label: created.label, created: true };
  }

  /** The mcp token becomes a sealed credential; it never rides the row. */
  private async ensureMcpToken(
    serverName: string,
    token: string,
  ): Promise<string> {
    const label = `${serverName} (mcp)`;
    const existing = (await this.credentials.list()).find(
      (entry) => entry.provider === "custom" && entry.label === label,
    );
    if (existing && existing.set) return existing.id;
    if (existing) {
      await this.credentials.update(existing.id, { secret: token });
      return existing.id;
    }
    const created = await this.credentials.create({
      provider: "custom",
      kind: "api_key",
      label,
      secret: token,
    });
    return created.id;
  }
}
