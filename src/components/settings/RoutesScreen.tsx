import { useCallback, useEffect, useState } from "react";

import type {
  CredentialSummary,
  ReasoningEffort,
  Route,
  RouteCreateRequest,
} from "../../../shared/types";
import { api, ApiError } from "../../client/api";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import "./providers.css";

const EFFORTS: ReasoningEffort[] = ["low", "medium", "high"];

type Draft = {
  editingId: string | null;
  name: string;
  description: string;
  credentialId: string;
  model: string;
  baseUrl: string;
  reasoning: ReasoningEffort | "";
  fallbackRouteIds: string[];
};

function draftFor(route: Route | null, credentialId: string): Draft {
  return route
    ? {
        editingId: route.id,
        name: route.name,
        description: route.description,
        credentialId: route.credentialId,
        model: route.model,
        baseUrl: route.baseUrl ?? "",
        reasoning: route.params?.reasoning_effort ?? "",
        fallbackRouteIds: [...route.fallbackRouteIds],
      }
    : {
        editingId: null,
        name: "",
        description: "",
        credentialId,
        model: "",
        baseUrl: "",
        reasoning: "",
        fallbackRouteIds: [],
      };
}

/** Field-level old→new pairs for the edit dialog's diff summary. */
function diffDraft(
  current: Route,
  draft: Draft,
  credentials: CredentialSummary[],
  namesById: Map<string, string>,
): { field: string; from: string; to: string }[] {
  const label = (id: string) =>
    namesById.get(id) ??
    credentials.find((entry) => entry.id === id)?.label ??
    id;
  const changes: { field: string; from: string; to: string }[] = [];
  const push = (field: string, from: unknown, to: unknown) => {
    if (String(from) !== String(to))
      changes.push({ field, from: String(from), to: String(to) });
  };
  push("name", current.name, draft.name.trim());
  push("description", current.description, draft.description.trim());
  push("credential", label(current.credentialId), label(draft.credentialId));
  push("model", current.model, draft.model.trim());
  push("endpoint", current.baseUrl ?? "", draft.baseUrl.trim());
  push(
    "reasoning_effort",
    current.params?.reasoning_effort ?? "(provider default)",
    draft.reasoning || "(provider default)",
  );
  const fromNames = current.fallbackRouteIds.map(label);
  const toNames = draft.fallbackRouteIds.map(label);
  if (JSON.stringify(fromNames) !== JSON.stringify(toNames)) {
    changes.push({
      field: "fallback order",
      from: fromNames.join(" → ") || "(none)",
      to: toNames.join(" → ") || "(none)",
    });
  }
  return changes;
}

/**
 * Settings -> Routes (agent-wiring plan, T7): the route table's screen.
 * Create and edit routes with a field-level diff before saving, and order
 * fallbacks; a route's description is the routing signal an agent reads.
 */
export function RoutesPanel({ onClose }: { onClose?: () => void }) {
  const [routes, setRoutes] = useState<Route[] | null>(null);
  const [credentials, setCredentials] = useState<CredentialSummary[]>([]);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const refresh = useCallback(async () => {
    try {
      const [routeList, credentialList] = await Promise.all([
        api.routes(),
        api.credentials().catch(() => [] as CredentialSummary[]),
      ]);
      setRoutes(routeList);
      setCredentials(credentialList);
      const nextNames = new Map<string, string>();
      for (const route of routeList) nextNames.set(route.id, route.name);
      setNames(nextNames);
      setLoadError("");
    } catch (error) {
      setRoutes(null);
      setLoadError(
        error instanceof ApiError ? error.message : "Routes are unavailable.",
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(action: () => Promise<void>, okMessage: string) {
    setActionError("");
    setMessage("");
    try {
      await action();
      setMessage(okMessage);
      await refresh();
    } catch (error) {
      setActionError(
        error instanceof ApiError ? error.message : "The action failed.",
      );
    }
  }

  const existingDraft = draft
    ? ((routes ?? []).find((route) => route.id === draft.editingId) ?? null)
    : null;
  const changes =
    draft && existingDraft
      ? diffDraft(existingDraft, draft, credentials, names)
      : [];

  return (
    <div className="routes-panel" role="region" aria-label="Routes">
      <div className="wiring-header">
        <h2>Routes</h2>
        {onClose && (
          <Button variant="outline" onClick={onClose} aria-label="Close panel">
            Close
          </Button>
        )}
      </div>
      {loadError && <p className="wiring-error">{loadError}</p>}
      {message && <p className="wiring-note">{message}</p>}
      {actionError && <p className="wiring-error">{actionError}</p>}

      <section className="wiring-section" aria-labelledby="routes-list-heading">
        <h3 id="routes-list-heading">Route table</h3>
        {routes === null && !loadError && <p>Loading routes…</p>}
        {routes !== null && routes.length === 0 && (
          <p className="wiring-note">No routes yet — create one or import.</p>
        )}
        <ul className="wiring-list" aria-label="Routes">
          {(routes ?? []).map((route) => (
            <li key={route.id} className="wiring-row">
              <div className="wiring-row-main">
                <span className="wiring-name">{route.name}</span>
                <Badge>
                  {credentials.find((entry) => entry.id === route.credentialId)
                    ?.label ?? "credential missing"}
                  {!credentials.find((entry) => entry.id === route.credentialId)
                    ?.set &&
                    credentials.find(
                      (entry) => entry.id === route.credentialId,
                    ) && <span> · needs key</span>}
                </Badge>
                {route.baseUrl ? <code>{route.baseUrl}</code> : null}
              </div>
              <p className="wiring-note">{route.description}</p>
              <p className="wiring-note">
                {route.model}
                {route.params?.reasoning_effort
                  ? ` · reasoning ${route.params.reasoning_effort}`
                  : ""}
                {route.fallbackRouteIds.length > 0 &&
                  ` · fallbacks ${route.fallbackRouteIds
                    .map((id) => names.get(id) ?? id.slice(0, 8))
                    .join(" → ")}`}
              </p>
              <div className="wiring-row-actions">
                <Button
                  variant="outline"
                  aria-label={`Edit ${route.name}`}
                  onClick={() => setDraft(draftFor(route, route.credentialId))}
                >
                  Edit
                </Button>
                <Button
                  variant="outline"
                  aria-label={`Delete ${route.name}`}
                  onClick={() =>
                    void run(async () => {
                      await api.deleteRoute(route.id);
                    }, `Route ${route.name} removed.`)
                  }
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <Button
          aria-label="New route"
          onClick={() => setDraft(draftFor(null, credentials[0]?.id ?? ""))}
        >
          New route
        </Button>
      </section>

      {draft && (
        <section
          className="wiring-section"
          aria-labelledby="routes-edit-heading"
        >
          <h3 id="routes-edit-heading">
            {draft.editingId ? `Edit route` : "New route"}
          </h3>
          <form
            className="wiring-form"
            aria-label={
              draft.editingId ? "Edit route form" : "Create route form"
            }
            onSubmit={(event) => {
              event.preventDefault();
              if (saving) return;
              setSaving(true);
              const payload: RouteCreateRequest = {
                name: draft.name.trim(),
                description: draft.description.trim(),
                credentialId: draft.credentialId,
                model: draft.model.trim(),
                ...(draft.editingId || draft.baseUrl.trim()
                  ? { baseUrl: draft.baseUrl.trim() }
                  : {}),
                params: draft.reasoning
                  ? { reasoning_effort: draft.reasoning }
                  : {},
                fallbackRouteIds: draft.fallbackRouteIds,
              };
              void run(
                async () => {
                  if (draft.editingId)
                    await api.updateRoute(draft.editingId, payload);
                  else await api.createRoute(payload);
                  setDraft(null);
                },
                draft.editingId ? "Route saved." : "Route created.",
              ).finally(() => setSaving(false));
            }}
          >
            <div className="wiring-two-col">
              <div className="wiring-field">
                <Label htmlFor="route-name">Name</Label>
                <Input
                  id="route-name"
                  value={draft.name}
                  onChange={(event) =>
                    setDraft({ ...draft, name: event.target.value })
                  }
                />
              </div>
              <div className="wiring-field">
                <Label htmlFor="route-model">Model</Label>
                <Input
                  id="route-model"
                  value={draft.model}
                  placeholder="openrouter/anthropic/claude-sonnet-4.5"
                  onChange={(event) =>
                    setDraft({ ...draft, model: event.target.value })
                  }
                />
              </div>
            </div>
            <div className="wiring-field">
              <Label htmlFor="route-description">
                Description (the routing signal an agent reads)
              </Label>
              <Input
                id="route-description"
                value={draft.description}
                placeholder="Software implementation, refactors, tests"
                onChange={(event) =>
                  setDraft({ ...draft, description: event.target.value })
                }
              />
            </div>
            <div className="wiring-two-col">
              <div className="wiring-field">
                <Label htmlFor="route-credential">Credential</Label>
                <Select
                  value={draft.credentialId || undefined}
                  onValueChange={(value) =>
                    setDraft({ ...draft, credentialId: value })
                  }
                >
                  <SelectTrigger
                    type="button"
                    id="route-credential"
                    aria-label="Credential"
                  >
                    <SelectValue
                      placeholder={
                        credentials.length === 0
                          ? "Add a credential first"
                          : "Choose a credential"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {credentials.map((credential) => (
                      <SelectItem key={credential.id} value={credential.id}>
                        {credential.label}
                        {credential.set ? "" : " (needs key)"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="wiring-field">
                <Label htmlFor="route-reasoning">Reasoning effort</Label>
                <Select
                  value={draft.reasoning || "default"}
                  onValueChange={(value) =>
                    setDraft({
                      ...draft,
                      reasoning:
                        value === "default" ? "" : (value as ReasoningEffort),
                    })
                  }
                >
                  <SelectTrigger
                    type="button"
                    id="route-reasoning"
                    aria-label="Reasoning effort"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">(provider default)</SelectItem>
                    {EFFORTS.map((effort) => (
                      <SelectItem key={effort} value={effort}>
                        {effort}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="wiring-field">
              <Label htmlFor="route-base-url">Endpoint (optional)</Label>
              <Input
                id="route-base-url"
                value={draft.baseUrl}
                placeholder="empty = the provider's own endpoint"
                onChange={(event) =>
                  setDraft({ ...draft, baseUrl: event.target.value })
                }
              />
            </div>
            <div className="wiring-field">
              <Label htmlFor="route-fallback-add">Fallback order</Label>
              <ul className="wiring-fallback-list" aria-label="Fallback order">
                {draft.fallbackRouteIds.map((id, index) => (
                  <li key={`${id}-${index}`} className="wiring-fallback-row">
                    <span>
                      {index + 1}. {names.get(id) ?? id.slice(0, 8)}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Move fallback ${names.get(id) ?? id} up`}
                      disabled={index === 0}
                      onClick={() => {
                        const next = [...draft.fallbackRouteIds];
                        [next[index - 1], next[index]] = [
                          next[index],
                          next[index - 1],
                        ];
                        setDraft({ ...draft, fallbackRouteIds: next });
                      }}
                    >
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Move fallback ${names.get(id) ?? id} down`}
                      disabled={index === draft.fallbackRouteIds.length - 1}
                      onClick={() => {
                        const next = [...draft.fallbackRouteIds];
                        [next[index], next[index + 1]] = [
                          next[index + 1],
                          next[index],
                        ];
                        setDraft({ ...draft, fallbackRouteIds: next });
                      }}
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      aria-label={`Remove fallback ${names.get(id) ?? id}`}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          fallbackRouteIds: draft.fallbackRouteIds.filter(
                            (_, at) => at !== index,
                          ),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </li>
                ))}
                {draft.fallbackRouteIds.length === 0 && (
                  <li className="wiring-note">
                    No fallbacks — the route fails alone.
                  </li>
                )}
              </ul>
              <Select
                value={undefined as never}
                onValueChange={(value) =>
                  setDraft({
                    ...draft,
                    fallbackRouteIds: [
                      ...draft.fallbackRouteIds,
                      ...(draft.fallbackRouteIds.includes(value)
                        ? []
                        : [value]),
                    ],
                  })
                }
              >
                <SelectTrigger
                  type="button"
                  id="route-fallback-add"
                  aria-label="Add fallback route"
                >
                  <SelectValue placeholder="Add a fallback route" />
                </SelectTrigger>
                <SelectContent>
                  {(routes ?? [])
                    .filter((route) => route.id !== draft.editingId)
                    .map((route) => (
                      <SelectItem key={route.id} value={route.id}>
                        {route.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {draft.editingId && (
              <ul className="wiring-diff" aria-label="Changes to apply">
                {changes.length === 0 && (
                  <li className="wiring-note">No changes yet.</li>
                )}
                {changes.map((change) => (
                  <li key={change.field}>
                    <strong>{change.field}:</strong>
                    <span className="wiring-diff-old">{change.from}</span>
                    <span>{change.to}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="wiring-actions-row">
              <Button type="submit" disabled={saving}>
                {draft.editingId ? "Save route" : "Create route"}
              </Button>
              <Button
                variant="outline"
                type="button"
                onClick={() => setDraft(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}

export default RoutesPanel;
