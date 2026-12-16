import { useCallback, useEffect, useState } from "react";

import type {
  CredentialModelList,
  CredentialProvider,
  CredentialSummary,
  Route,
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

const PROVIDERS: { id: CredentialProvider; label: string }[] = [
  { id: "openai", label: "OpenAI" },
  { id: "anthropic", label: "Anthropic" },
  { id: "google", label: "Google" },
  { id: "openrouter", label: "OpenRouter" },
  { id: "ollama-cloud", label: "Ollama Cloud" },
  { id: "nous", label: "Nous" },
  { id: "custom", label: "Custom endpoint" },
];

/** The one-time result flag the server's OAuth callback redirects home with.
 * "open" exists so an operator can deep-link straight to this panel. */
export type OpenAiPlanFlag = {
  result: "connected" | "error" | "open";
  code: string;
};

/**
 * Reads (and lets callers clear) the `?oauthOpenAI=` flag the OpenAI
 * callback redirect lands on. The flag never carries tokens — a connect
 * result is a typed code the panel turns into plain language.
 */
export function readOpenAiPlanFlag(): OpenAiPlanFlag | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("oauthOpenAI");
  if (value !== "connected" && value !== "error" && value !== "open")
    return null;
  return { result: value, code: params.get("code") ?? "" };
}

export function clearOpenAiPlanFlag(): void {
  if (typeof window === "undefined") return;
  window.history.replaceState({}, "", window.location.pathname);
}

/** Typed refusal → one plain sentence; codes only, never details or tokens. */
function openAiPlanRefusalText(flagCode: string): string {
  switch (flagCode) {
    case "oauth-consent-declined":
      return "You declined on OpenAI's page — nothing was changed. Connect again when you are ready.";
    case "oauth-plan-scope-denied":
      return "OpenAI finished without \u201cuse your ChatGPT plan\u201d turned on, so this sign-in was not saved. Press Connect again and keep plan usage enabled on their page.";
    case "oauth-label-taken":
      return "A credential with that label already exists. Pick a different label and connect again.";
    case "oauth-state-unknown":
    case "oauth-state-expired":
    case "oauth-callback-handoff":
    case "oauth-callback-incomplete":
      return "That sign-in was too old, was already used, or came from a different browser. Start again from this screen.";
    case "oauth-origin-unconfigured":
      return "This instance has no public address configured for OAuth (AGENT_OS_PUBLIC_URL or AGENT_OS_ALLOWED_ORIGINS), so sign-in cannot return here.";
    default:
      return (
        "OpenAI could not complete the sign-in (" +
        flagCode +
        "). Start again from this screen — if it repeats, check the internet connection and the instance's configured public origin."
      );
  }
}

/**
 * Settings -> Providers (agent-wiring plan, T7): the credential store's
 * screen. Add, rotate and revoke credentials; every row shows set/unset and
 * the last-four marker only — no endpoint returns a secret. The cached model
 * list (T9) is served per credential with a refresh; typing an unlisted model
 * stays possible everywhere (the picker is an aid, not a gate).
 */
export function ProvidersPanel({ onClose }: { onClose?: () => void }) {
  const [credentials, setCredentials] = useState<CredentialSummary[] | null>(
    null,
  );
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
  const [revokeTarget, setRevokeTarget] = useState<CredentialSummary | null>(
    null,
  );

  // T8 — Connect with ChatGPT: the callback redirect lands on the app with
  // a result flag; this panel turns it into one plain sentence and clears
  // it so refreshes and re-opens read clean.
  const [planNote, setPlanNote] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const [planLabel, setPlanLabel] = useState("");
  const [connecting, setConnecting] = useState(false);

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
    const flag = readOpenAiPlanFlag();
    if (!flag) return;
    if (flag.result === "connected")
      setPlanNote({
        text: "ChatGPT account connected. It is listed below — point a route at it on the Routes screen.",
        error: false,
      });
    else if (flag.result === "error")
      setPlanNote({ text: openAiPlanRefusalText(flag.code), error: true });
    clearOpenAiPlanFlag();
  }, []);

  async function connectChatGpt() {
    const label = planLabel.trim();
    if (!label || connecting) return;
    setActionError("");
    setMessage("");
    setConnecting(true);
    try {
      const started = await api.startOpenAiPlan(label);
      // The browser leaves for OpenAI's consent page; the server keeps the
      // flow state and the handoff binding for this browser only.
      window.location.assign(started.authorizeUrl);
    } catch (error) {
      setConnecting(false);
      setActionError(
        error instanceof ApiError
          ? error.message
          : "Connecting failed — try again.",
      );
    }
  }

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

  const selected =
    credentials?.find((entry) => entry.id === selectedId) ?? null;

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
                onClick={() =>
                  setSelectedId(
                    credential.id === selectedId ? null : credential.id,
                  )
                }
                aria-label={`Credential ${credential.label}`}
              >
                <Badge variant={credential.set ? "default" : "outline"}>
                  {/* OAuth bundles show no last-four: live tokens stay hidden. */}
                  {credential.set
                    ? credential.last4
                      ? `set ·····${credential.last4}`
                      : "set"
                    : "needs key"}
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
                    setRotateId(
                      rotateId === credential.id ? null : credential.id,
                    );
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
        <section
          className="wiring-section"
          aria-labelledby="providers-models-heading"
        >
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
              {models.supportsListing &&
                models.models.length === 0 &&
                !models.error && (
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

      <section
        className="wiring-section"
        aria-labelledby="providers-chatgpt-heading"
      >
        <h3 id="providers-chatgpt-heading">Connect ChatGPT plan…</h3>
        {planNote && (
          <p className={planNote.error ? "wiring-error" : "wiring-note"}>
            {planNote.text}
          </p>
        )}
        <p className="wiring-note">
          Use a ChatGPT Plus, Pro or Team subscription instead of an API key.
          You name the account with a label below, OpenAI asks you once to name
          the app and confirm — then the account appears as a credential under
          this label. OpenAI never shows the app any password or key.
        </p>
        <form
          className="wiring-form"
          aria-label="Connect ChatGPT plan"
          onSubmit={(event) => {
            event.preventDefault();
            void connectChatGpt();
          }}
        >
          <div className="wiring-field">
            <Label htmlFor="chatgpt-plan-label">
              Label — whose ChatGPT account is this?
            </Label>
            <Input
              id="chatgpt-plan-label"
              value={planLabel}
              placeholder='e.g. "Work ChatGPT"'
              onChange={(event) => setPlanLabel(event.target.value)}
            />
          </div>
          <p className="wiring-note">
            The label matters on a shared instance: it is the only name that
            says whose subscription a credential is.
          </p>
          <Button type="submit" disabled={!planLabel.trim() || connecting}>
            {connecting ? "Leaving for OpenAI…" : "Connect ChatGPT plan"}
          </Button>
        </form>
      </section>

      <section
        className="wiring-section"
        aria-labelledby="providers-add-heading"
      >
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
              onValueChange={(value) =>
                setProvider(value as CredentialProvider)
              }
            >
              <SelectTrigger
                type="button"
                id="credential-provider"
                aria-label="Provider"
              >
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
          <Button
            type="submit"
            disabled={!label.trim() || !secret.trim() || saving}
          >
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
