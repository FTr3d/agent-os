import { useCallback, useEffect, useState } from "react";

import type {
  CredentialModelList,
  CredentialProvider,
  CredentialSummary,
  Route,
} from "../../shared/types";
import { api, ApiError } from "../api";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import "./providers.css";

const PROVIDERS: { id: CredentialProvider; label: string }[] = [
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "google", label: "Google" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "ollama-cloud", label: "Ollama Cloud" },
  { id: "nous", label: "Nous" },
  { id: "custom", label: "Custom endpoint" },
];

/**
 * Settings -> Providers (agent-wiring plan, T7): the credential store's
 * screen. Add, rotate and revoke credentials; every row shows set/unset and
 * the last-four marker only — no endpoint returns a secret. The cached model
 * list (T9) is served per credential with a refresh; typing an unlisted model
 * stays possible everywhere (the picker is an aid, not a gate).
 */
export function ProvidersPanel({ onClose }: { onClose?: () => void }) {
  const [credentials, setCredentials] = useState<CredentialSummary[] | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [actionError, setActionError] = useState("");

  const [provider, setProvider] = useState<CredentialProvider>("openrouter");
  const [label, setLabel] = useState("");
  const [secret, setSecret] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [saving, setSaving] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [models, setModels] = useState<CredentialModelList | null>(null);
  const [rotateId, setRotateId] = useState<string | null>(null);
  const [rotateValue, setRotateValue] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<CredentialSummary | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [list, routeList] = await Promise.all([
        api.credentials(),
        api.routes().catch(() => [] as Route[]),
      ]);
      setCredentials(list);
      setRoutes(routeList);
      setLoadError("");
    } catch (error) {
      setCredentials(null);
      setLoadError(
        error instanceof ApiError
          ? error.message
          : "Providers are unavailable.",
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let live = true;
    setModels(null);
    if (!selectedId) return;
    api
      .credentialModels(selectedId)
      .then((list) => {
        if (live) setModels(list);
      })
      .catch(() => {
        // A missing list never blocks the screen; the picker stays free-text.
        if (live) setModels(null);
      });
    return () => {
      live = false;
    };
  }, [selectedId]);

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

  const selected = credentials?.find((entry) => entry.id === selectedId) ?? null;

  return (
    <div className="providers-panel" role="region" aria-label="Providers">
      <div className="wiring-header">
        <h2>Providers</h2>
        {onClose && (
          <Button variant="outline" onClick={onClose} aria-label="Close panel">
            Close
          </Button>
        )}
      </div>
      {loadError && <p className="wiring-error">{loadError}</p>}
      {message && <p className="wiring-note">{message}</p>}
      {actionError && <p className="wiring-error">{actionError}</p>}

      <section
        className="wiring-section"
        aria-labelledby="providers-list-heading"
      >
        <h3 id="providers-list-heading">Credentials</h3>
        {credentials === null && !loadError && <p>Loading credentials…</p>}
        {credentials !== null && credentials.length === 0 && (
          <p className="wiring-note">No credentials yet.</p>
        )}
        <ul className="wiring-list" aria-label="Credentials">
          {(credentials ?? []).map((credential) => (
            <li key={credential.id} className="wiring-row">
              <button
                type="button"
                className="wiring-row-main"
                onClick={() => setSelectedId(credential.id === selectedId ? null : credential.id)}
                aria-label={`Credential ${credential.label}`}
              >
                <Badge variant={credential.set ? "default" : "outline"}>
                  {credential.set ? `set ·····${credential.last4}` : "needs key"}
                </Badge>
                <span className="wiring-name">{credential.label}</span>
                <span className="wiring-meta">
                  {credential.provider} · {credential.kind}
                  {credential.lastUsedAt
                    ? ` · used ${credential.lastUsedAt.slice(0, 10)}`
                    : " · never used"}
                </span>
              </button>
              <div className="wiring-row-actions">
                <Button
                  variant="outline"
                  aria-label={`Rotate ${credential.label}`}
                  onClick={() => {
                    setRotateId(rotateId === credential.id ? null : credential.id);
                    setRotateValue("");
                  }}
                >
                  Rotate
                </Button>
                <Button
                  variant="outline"
                  aria-label={`Revoke ${credential.label}`}
                  onClick={() => setRevokeTarget(credential)}
                >
                  Revoke
                </Button>
              </div>
              {rotateId === credential.id && (
                <form
                  className="wiring-inline-form"
                  aria-label={`Rotate credential ${credential.label}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (!rotateValue.trim()) return;
                    const id = credential.id;
                    void run(async () => {
                      await api.updateCredential(id, { secret: rotateValue });
                      setRotateId(null);
                      setRotateValue("");
                    }, "Credential rotated.");
                  }}
                >
                  <Label htmlFor={`rotate-${credential.id}`}>New secret</Label>
                  <Input
                    id={`rotate-${credential.id}`}
                    type="password"
                    autoComplete="off"
                    value={rotateValue}
                    onChange={(event) => setRotateValue(event.target.value)}
                  />
                  <Button type="submit">Save secret</Button>
                </form>
              )}
              {revokeTarget?.id === credential.id && (
                <form
                  className="wiring-inline-form"
                  aria-label={`Confirm revoke ${credential.label}`}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const id = credential.id;
                    void run(async () => {
                      await api.deleteCredential(id);
                      if (selectedId === id) setSelectedId(null);
                      setRevokeTarget(null);
                    }, "Credential revoked.");
                  }}
                >
                  <span>
                    Revoke <strong>{credential.label}</strong>? Routes pointing
                    at it must be edited or removed first.
                  </span>
                  <Button variant="destructive" type="submit">
                    Revoke permanently
                  </Button>
                  <Button
                    variant="outline"
                    type="button"
                    onClick={() => setRevokeTarget(null)}
                  >
                    Keep
                  </Button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </section>

      {selected && (
        <section className="wiring-section" aria-labelledby="providers-models-heading">
          <h3 id="providers-models-heading">Model list — {selected.label}</h3>
          {models === null && <p>Loading model list…</p>}
          {models && (
            <>
              {!models.supportsListing && (
                <p className="wiring-note">
                  This provider offers no model listing the app can fetch; the
                  picker stays free-text. {models.error}
                </p>
              )}
              {models.supportsListing && models.models.length === 0 && !models.error && (
                <p className="wiring-note">No cached listing yet.</p>
              )}
              {models.error && <p className="wiring-error">{models.error}</p>}
              {models.models.length > 0 && (
                <ul className="wiring-list" aria-label="Cached models">
                  {models.models.map((model) => (
                    <li key={model} className="wiring-model">
                      {model}
                    </li>
                  ))}
                </ul>
              )}
              <Button
                variant="outline"
                aria-label="Refresh model list"
                onClick={() =>
                  void run(async () => {
                    setModels(await api.refreshCredentialModels(selected.id));
                  }, "Model list refreshed.")
                }
              >
                Refresh model list
              </Button>
            </>
          )}
        </section>
      )}

      <section className="wiring-section" aria-labelledby="providers-add-heading">
        <h3 id="providers-add-heading">Add a credential</h3>
        <form
          className="wiring-form"
          aria-label="Add credential"
          onSubmit={(event) => {
            event.preventDefault();
            if (saving) return;
            setSaving(true);
            void run(async () => {
              await api.createCredential({
                provider,
                kind: "api_key",
                label: label.trim(),
                secret: secret.trim(),
                ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
              });
              setLabel("");
              setSecret("");
              setBaseUrl("");
            }, "Credential added.").finally(() => setSaving(false));
          }}
        >
          <div className="wiring-field">
            <Label htmlFor="credential-provider">Provider</Label>
            <Select
              value={provider}
              onValueChange={(value) => setProvider(value as CredentialProvider)}
            >
              <SelectTrigger type="button" id="credential-provider" aria-label="Provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROVIDERS.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="wiring-field">
            <Label htmlFor="credential-label">Label</Label>
            <Input
              id="credential-label"
              value={label}
              placeholder="Personal"
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <div className="wiring-field">
            <Label htmlFor="credential-secret">Secret</Label>
            <Input
              id="credential-secret"
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
            />
          </div>
          <div className="wiring-field">
            <Label htmlFor="credential-base-url">Endpoint (optional)</Label>
            <Input
              id="credential-base-url"
              value={baseUrl}
              placeholder="https://llm.example.com/v1"
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </div>
          <p className="wiring-note">
            The secret is encrypted at rest and never shown again — only a
            last-four marker rides every response.
          </p>
          <Button type="submit" disabled={!label.trim() || !secret.trim() || saving}>
            Add credential
          </Button>
        </form>
      </section>

      {routes.length > 0 && (
        <p className="wiring-note">
          {routes.length} route{routes.length === 1 ? "" : "s"} use these
          credentials on the Routes screen; deleting a credential still
          referenced by a route is refused.
        </p>
      )}
    </div>
  );
}

export default ProvidersPanel;
