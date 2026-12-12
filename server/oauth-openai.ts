/**
 * T8 — OpenAI plan credential: "Sign in with ChatGPT" over OAuth 2.0 (RFC
 * 6749) authorization code + PKCE (S256), self-serve registration, for the
 * A+C instance shape: one instance may hold several people's connected
 * accounts (each a labelled OpenAI OAuth credential row) and people may run
 * their own instance, so the OAuth "client" is the app's own and registers
 * itself during the first sign-in.
 *
 * RUNBOOK — where the redirect URI comes from
 * -------------------------------------------
 * The authorize request needs an exact redirect URI. It is derived ONLY from
 * configuration, never from the request's Host header (a forged Host would
 * send authorization codes to an attacker):
 *
 *   1. AGENT_OS_PUBLIC_URL, when set — the instance's public origin, e.g.
 *      AGENT_OS_PUBLIC_URL=https://dev.agent.kamara.studio
 *   2. otherwise the FIRST entry of AGENT_OS_ALLOWED_ORIGINS.
 *   3. when neither is set, connecting a ChatGPT account is refused (typed
 *      `oauth-origin-unconfigured`) instead of guessing.
 *
 * The resulting redirect URI is `<origin>/oauth/openai/callback`. Operator
 * checklist, in order:
 *   - set the public origin env (see step above) and restart the instance;
 *   - open the app, sign in, go to Providers → "Connect ChatGPT plan…",
 *     enter a label naming whose account it is (mandatory on a shared
 *     instance), and press Connect — the browser lands on OpenAI's consent
 *     page;
 *   - name the app when OpenAI asks, keep "use your ChatGPT plan" enabled,
 *     and consent; OpenAI redirects back and the labelled credential row
 *     appears under Providers.
 *
 * Protocol facts (OpenAI Sign in with ChatGPT docs, verified 2026-12):
 *   - authorize https://auth.openai.com/api/accounts/authorize, token
 *     https://auth.openai.com/api/accounts/oauth/token, resource
 *     https://api.openai.com/v1, no client secret (PKCE only).
 *   - `client_id=dynamic_agent_client` is the first-time registration
 *     ENTRYPOINT, never stored and never used to exchange: the consent page
 *     asks the person to name the app, and the callback returns the ISSUED
 *     client id (`client_id=<ISSUED>`), which is sealed into the credential
 *     bundle and used for the exchange and every refresh. `agent_name_hint`
 *     names the app on the consent page; `ext_agent_host_id` is a stable
 *     per-instance identifier the app mints once and persists.
 *   - plan-usage scopes: `offline_access resource.invoke
 *     chatgpt.tokens.use.direct`. Identity scopes (openid/profile/email)
 *     are intentionally NOT requested: on an A+C instance the account's
 *     identity is the credential's label, chosen by the person connecting it.
 *   - access token ~1 h; refresh token ~30 days and ROTATED on each refresh —
 *     the rotated bundle is persisted atomically or the account dies quietly.
 *   - the person can DECLINE plan usage on the consent page; a token
 *     response whose granted scopes lack `chatgpt.tokens.use.direct`
 *     creates no credential (identity sign-in alone does not authorize
 *     plan usage).
 *   - per-connection usage counts against the person's ChatGPT plan with a
 *     per-app weekly cap; a capped call (429) surfaces as the existing typed
 *     `provider-rate-limited` so the T4 fallback fires.
 *
 * Security posture (kept deliberately narrow):
 *   - every pending flow carries a random single-use `state`, a PKCE
 *     verifier, a label, and a handoff-cookie binding; two people signing in
 *     at once cannot swap flows.
 *   - the app's session cookie is SameSite=Strict, so it cannot ride the
 *     redirect back from OpenAI. The handoff cookie is SameSite=Lax on the
 *     /oauth path, issued while the person is still on this origin, and is
 *     required by the callback instead.
 *   - no token is ever logged, returned, redirected, or echoed: errors carry
 *     typed codes only, and upstream bodies are redacted server-side.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Credentials } from "./credentials.js";
import { upstreamError, redactSecrets } from "./drivers.js";
import { withLock } from "./locks.js";
import { ApiError, type Store } from "./store.js";

export const OPENAI_AUTHORIZE_URL =
  "https://auth.openai.com/api/accounts/authorize";
export const OPENAI_TOKEN_URL =
  "https://auth.openai.com/api/accounts/oauth/token";
export const OPENAI_PLAN_RESOURCE = "https://api.openai.com/v1";
export const OPENAI_PLAN_SCOPES =
  "offline_access resource.invoke chatgpt.tokens.use.direct";
/** The granted-scope value that actually authorizes plan usage. */
export const OPENAI_PLAN_SCOPE_TOKEN = "chatgpt.tokens.use.direct";
/** Self-serve registration entrypoint — never stored, never used to exchange. */
export const OPENAI_REGISTRATION_CLIENT_ID = "dynamic_agent_client";
/** Shown on OpenAI's "name the app" consent page; constant across installs. */
const AGENT_NAME_HINT = "Agent OS";
export const OAUTH_CALLBACK_PATH = "/oauth/openai/callback";

/** Pending flows live this long; a callback past TTL is refused, not extended. */
export const FLOW_TTL_MS = 10 * 60 * 1000;
/** Refresh when less than this remains on the access token (plan facts: ~1 h). */
export const REFRESH_MARGIN_MS = 5 * 60 * 1000;

const HANDOFF_COOKIE = "agent_os_oauth_flow";
const HANDOFF_COOKIE_MAX_AGE = Math.ceil(FLOW_TTL_MS / 1000);
/** Mirrors credentials.ts; an OAuth bundle is small, labels are the identity. */
const MAX_LABEL = 100;

/**
 * Sealed token bundle for one connected account. `clientId` is the ISSUED id
 * from the registration callback (never "dynamic_agent_client"); `expiresAt`
 * is an absolute ISO timestamp; refresh rotates `refresh` on every use.
 */
export type OpenAiPlanBundle = {
  access: string;
  refresh: string;
  expiresAt: string;
  clientId: string;
};

type PendingFlow = {
  state: string;
  verifier: string;
  /** Handoff cookie value; binds the callback to the browser that started. */
  handoff: string;
  label: string;
  redirectUri: string;
  createdAt: string;
};

type FlowFile = Record<string, PendingFlow>;

/** Typed refusal that still lands the person on the app, never a JSON page. */
export type OAuthOutcome = {
  /** Refusal code, or "" when the connect succeeded. */
  code: string;
  location: string;
};

export type OpenAiPlanStart = {
  authorizeUrl: string;
  /** Set-Cookie header for the handoff binding; see the runbook comment. */
  setCookie: string;
};

const b64url = (buffer: Buffer): string => buffer.toString("base64url");

const pkceChallenge = (verifier: string): string =>
  b64url(createHash("sha256").update(verifier).digest());

/**
 * Public origin for OAuth redirects: AGENT_OS_PUBLIC_URL, else the first
 * AGENT_OS_ALLOWED_ORIGINS entry, else null (connecting is refused). Absolute
 * http(s) only; any path is dropped (the app serves at the origin root).
 */
export function configuredPublicOrigin(env: NodeJS.ProcessEnv): string | null {
  const candidates = [
    (env.AGENT_OS_PUBLIC_URL ?? "").trim(),
    (env.AGENT_OS_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)[0] ?? "",
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
        continue;
      return parsed.origin;
    } catch {
      continue;
    }
  }
  return null;
}

/** Reads the handoff cookie a browser presents to the callback. */
export function handoffFromCookieHeader(
  header: string | undefined,
): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === HANDOFF_COOKIE) return rest.join("=");
  }
  return null;
}

/**
 * The OpenAI plan OAuth flow: start + callback (browser-facing), plus the
 * refresh single-flight the driver path uses to spend a plan credential.
 * Flow state lives in `state/oauth-flows.json` under the shared lock
 * registry, so concurrent starts and callbacks never interleave
 * read-modify-write.
 */
export class OpenAiPlanOAuth {
  /** Single-flight per credential id: concurrent refreshes share one POST. */
  private refreshing = new Map<string, Promise<string>>();

  constructor(
    private store: Store,
    private credentials: Credentials,
    private deps: {
      env: NodeJS.ProcessEnv;
      fetchImpl?: typeof fetch;
    },
  ) {}

  private fetch(): typeof fetch {
    return this.deps.fetchImpl ?? fetch;
  }

  /* ------------------------------------------------------------ *
   * 1-4. Start + callback: registration, exchange, credential row *
   * ------------------------------------------------------------ */

  /**
   * Begins one connect: refuses unlabelled requests (a shared instance never
   * has an anonymous account), refuses a provider+label that already exists,
   * and stores a fresh single-use flow. The authorize URL self-registers the
   * app on first use and carries the plan-usage scopes with PKCE S256.
   */
  async start(input: { label?: unknown }): Promise<OpenAiPlanStart> {
    const label = typeof input?.label === "string" ? input.label.trim() : "";
    if (!label)
      throw new ApiError(
        400,
        'A label is required: name the account you are connecting, for example "Work ChatGPT"',
        "oauth-label-required",
      );
    if (label.length > MAX_LABEL)
      throw new ApiError(400, "label is too long", "label-too-long");
    const origin = this.publicOrigin();
    const flow: PendingFlow = {
      state: b64url(randomBytes(32)),
      verifier: b64url(randomBytes(48)),
      handoff: b64url(randomBytes(32)),
      label,
      redirectUri: `${origin}${OAUTH_CALLBACK_PATH}`,
      createdAt: new Date().toISOString(),
    };
    await withLock(this.store.root, async () => {
      // Advisory pre-check (the callback create re-checks under its own
      // lock): failing before the person leaves for OpenAI beats failing
      // when they come back.
      const known = await this.credentials.list();
      if (known.some((row) => row.provider === "openai" && row.label === label))
        throw new ApiError(
          409,
          "A credential with that provider and label already exists",
        );
      const flows = await this.flows();
      await this.store.putJson("oauth-flows", {
        ...this.purgeExpired(flows),
        [flow.state]: flow,
      });
    });
    return {
      authorizeUrl: await this.authorizeUrl(flow),
      setCookie: this.handoffCookie(flow.handoff),
    };
  }

  /**
   * Completes one connect. `handoff` is the cookie value the browser
   * presents; a mismatch refuses WITHOUT consuming the state, so the
   * legitimate browser can still finish. A consumed state is unknown to any
   * replay (single-use: deleted under the lock before the exchange), an
   * expired flow is refused, and every refusal lands on the app with a short
   * typed flag — never a token, never an upstream body.
   */
  async callback(
    query: Record<string, unknown>,
    handoff: string | null,
  ): Promise<OAuthOutcome> {
    const value = (name: string): string | undefined => {
      const raw = query[name];
      return typeof raw === "string" && raw !== "" ? raw : undefined;
    };
    const asError = (refusalCode: string): OAuthOutcome => ({
      code: refusalCode,
      location: `/?oauthOpenAI=error&code=${encodeURIComponent(refusalCode)}`,
    });
    // OpenAI redirects here with an error param when the person declines.
    if (value("error") !== undefined)
      return asError(
        value("error") === "access_denied"
          ? "oauth-consent-declined"
          : "oauth-provider-error",
      );
    const state = value("state");
    const code = value("code");
    if (!state || !code) return asError("oauth-callback-incomplete");

    const now = Date.now();
    let flow: PendingFlow | undefined;
    let refusal: string | null = null;
    await withLock(this.store.root, async () => {
      const flows = await this.flows();
      const found = flows[state];
      if (!found) return; // unknown, or already consumed once (single-use)
      const created = Date.parse(found.createdAt);
      if (!Number.isFinite(created) || now - created >= FLOW_TTL_MS) {
        refusal = "oauth-state-expired";
        await this.store.putJson("oauth-flows", this.purgeExpired(flows, now));
        return;
      }
      if (handoff !== found.handoff) {
        // A different browser presenting this state: refuse without burning
        // the flow, so the legitimate browser can still finish.
        refusal = "oauth-callback-handoff";
        return;
      }
      // Consume FIRST (single-use), then exchange: a replayed callback, a
      // duplicate click, or a raced second callback all find nothing.
      const consumed = this.purgeExpired(flows, now);
      delete consumed[state];
      await this.store.putJson("oauth-flows", consumed);
      flow = found;
    });
    if (refusal) return asError(refusal);
    if (!flow) return asError("oauth-state-unknown");

    // `dynamic_agent_client` is the registration entrypoint; only an ISSUED
    // id may exchange. (Reauthorization redirects may omit client_id — this
    // app always starts fresh registrations, so it is required here.)
    const issuedClientId = value("client_id");
    if (!issuedClientId || issuedClientId === OPENAI_REGISTRATION_CLIENT_ID)
      return asError("oauth-client-id-missing");

    // Exchange at the token endpoint: the same redirect_uri and resource as
    // the authorize request, the flow's PKCE verifier. No client secret.
    let payload: Record<string, unknown>;
    try {
      const response = await this.fetch()(OPENAI_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: flow.redirectUri,
          client_id: issuedClientId,
          code_verifier: flow.verifier,
          resource: OPENAI_PLAN_RESOURCE,
        }).toString(),
      });
      if (!response.ok) {
        const status = response.status;
        const text = await response.text().catch(() => "");
        // Status-only typed refusals; the body is redacted into the server
        // log only (never into a redirect, response, or thrown message).
        console.error(
          `[oauth-openai] code exchange refused (${status}): ${redactSecrets(text, [code, flow.verifier])}`,
        );
        if (status === 429) return asError("provider-rate-limited");
        if (status === 401 || status === 403)
          return asError("oauth-exchange-rejected");
        return asError("oauth-exchange-failed");
      }
      payload = (await response.json()) as Record<string, unknown>;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      console.error(
        "[oauth-openai] token endpoint unreachable during code exchange",
      );
      return asError("oauth-exchange-failed");
    }
    if (typeof payload.access_token !== "string" || payload.access_token === "")
      return asError("oauth-exchange-invalid");
    if (
      typeof payload.refresh_token !== "string" ||
      payload.refresh_token === ""
    )
      return asError("oauth-refresh-missing");
    // The person can revoke the plan toggle on the consent page: a granted
    // scope set without chatgpt.tokens.use.direct is not plan usage.
    const granted = grantedScopes(payload);
    if (granted.length > 0 && !granted.includes(OPENAI_PLAN_SCOPE_TOKEN))
      return asError("oauth-plan-scope-denied");
    const seconds =
      typeof payload.expires_in === "number" && payload.expires_in > 0
        ? payload.expires_in
        : 3600;
    const bundle: OpenAiPlanBundle = {
      access: payload.access_token,
      refresh: payload.refresh_token,
      expiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
      clientId: issuedClientId,
    };
    try {
      await this.credentials.create({
        provider: "openai",
        kind: "oauth",
        label: flow.label,
        secret: JSON.stringify(bundle),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        return asError("oauth-label-taken");
      throw error;
    }
    return { code: "", location: "/?oauthOpenAI=connected" };
  }

  /** Set-Cookie that retires the handoff binding once the callback decided. */
  clearHandoffCookie(): string {
    return `${HANDOFF_COOKIE}=; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=0`;
  }

  /* ------------------------------------------------- *
   * 5-6. Refresh: single-flight, rotation, cap mapping *
   * ------------------------------------------------- */

  /**
   * A valid access token for one OpenAI plan credential. Refreshes when less
   * than REFRESH_MARGIN_MS remains; concurrent calls for the same credential
   * share one in-flight refresh, so the rotating refresh token can never
   * double-rotate. Throws typed ApiErrors only — never a token or a body.
   */
  async accessTokenFor(credentialId: string): Promise<string> {
    let task = this.refreshing.get(credentialId);
    if (task) return task;
    const fresh = await this.readBundle(credentialId);
    if (Date.parse(fresh.expiresAt) - Date.now() > REFRESH_MARGIN_MS)
      return this.spend(credentialId, fresh.access);
    task = this.refreshing.get(credentialId); // re-check across the await gap
    if (task) return task;
    task = this.rotate(credentialId);
    this.refreshing.set(credentialId, task);
    void task
      .finally(() => {
        if (this.refreshing.get(credentialId) === task)
          this.refreshing.delete(credentialId);
      })
      .catch(() => {});
    return task;
  }

  private spend = (credentialId: string, access: string): string => {
    void this.credentials.touch(credentialId).catch(() => {});
    return access;
  };

  private async rotate(credentialId: string): Promise<string> {
    // Fresh read: another task may have finished the rotation while a caller
    // awaited the single-flight queue above.
    const bundle = await this.readBundle(credentialId);
    if (Date.parse(bundle.expiresAt) - Date.now() > REFRESH_MARGIN_MS)
      return this.spend(credentialId, bundle.access);
    let payload: Record<string, unknown>;
    try {
      const response = await this.fetch()(OPENAI_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: bundle.refresh,
          client_id: bundle.clientId,
          resource: OPENAI_PLAN_RESOURCE,
        }).toString(),
      });
      if (!response.ok) {
        const text = await response.text().catch(() => "");
        // Shared driver mapper: 429 → typed provider-rate-limited (the T4
        // fallback trigger), 401/403 → driver-authentication-failed, others
        // generic. Redacted body only in the server log — never thrown.
        throw upstreamError(
          response.status,
          OPENAI_TOKEN_URL,
          text,
          [bundle.refresh, bundle.access],
        );
      }
      payload = (await response.json()) as Record<string, unknown>;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      console.error("[oauth-openai] token endpoint unreachable during refresh");
      throw new ApiError(502, "driver request failed", "driver-request-failed");
    }
    if (typeof payload.access_token !== "string" || payload.access_token === "")
      throw new ApiError(502, "driver request failed");
    // Rotation: persist the new refresh token atomically (the old one is
    // useless the moment OpenAI rotates it). When the stored bundle changed
    // under us, keep the stored one — it is newer.
    const nextRefresh =
      typeof payload.refresh_token === "string" && payload.refresh_token !== ""
        ? payload.refresh_token
        : bundle.refresh;
    if (nextRefresh !== bundle.refresh) {
      const seconds =
        typeof payload.expires_in === "number" && payload.expires_in > 0
          ? payload.expires_in
          : 3600;
      const persisted = await this.credentials.rotateBundle(
        credentialId,
        bundle.refresh,
        JSON.stringify({
          access: payload.access_token,
          refresh: nextRefresh,
          expiresAt: new Date(Date.now() + seconds * 1000).toISOString(),
          clientId: bundle.clientId,
        } satisfies OpenAiPlanBundle),
      );
      if (!persisted)
        console.error(
          "[oauth-openai] a newer token bundle was already stored; keeping it",
        );
    }
    return this.spend(credentialId, payload.access_token);
  }

  /* ------------------------------------------------------------ *
   * Internals: state files, host id, URL building, bundle reading *
   * ------------------------------------------------------------ */

  private async flows(): Promise<FlowFile> {
    return this.store.json<FlowFile>("oauth-flows", {});
  }

  /** Drops flows past their TTL; called wherever the file is rewritten. */
  private purgeExpired(flows: FlowFile, now: number = Date.now()): FlowFile {
    const kept: FlowFile = {};
    for (const [stateKey, flow] of Object.entries(flows)) {
      const created = Date.parse(flow.createdAt);
      if (Number.isFinite(created) && now - created < FLOW_TTL_MS)
        kept[stateKey] = flow;
    }
    return kept;
  }

  private publicOrigin(): string {
    const origin = configuredPublicOrigin(this.deps.env);
    if (origin) return origin;
    if ((this.deps.env.AGENT_OS_PUBLIC_URL ?? "").trim())
      throw new ApiError(
        500,
        "AGENT_OS_PUBLIC_URL must be an absolute http(s) URL",
        "oauth-origin-invalid",
      );
    throw new ApiError(
      500,
      "OAuth callbacks need a configured public origin: set AGENT_OS_PUBLIC_URL (or the first entry of AGENT_OS_ALLOWED_ORIGINS)",
      "oauth-origin-unconfigured",
    );
  }

  /** Stable per-instance host id for self-serve registration; minted once. */
  private async hostId(): Promise<string> {
    return withLock(this.store.root, async () => {
      const stored = await this.store.json<{ hostId?: string }>(
        "oauth-host",
        {},
      );
      if (
        typeof stored.hostId === "string" &&
        /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
          stored.hostId,
        )
      )
        return stored.hostId;
      const hostId = `urn:uuid:${randomUUID()}`;
      await this.store.putJson("oauth-host", { hostId });
      return hostId;
    });
  }

  private async authorizeUrl(flow: PendingFlow): Promise<string> {
    const url = new URL(OPENAI_AUTHORIZE_URL);
    url.searchParams.set("client_id", OPENAI_REGISTRATION_CLIENT_ID);
    url.searchParams.set("agent_name_hint", AGENT_NAME_HINT);
    url.searchParams.set("ext_agent_host_id", await this.hostId());
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", flow.redirectUri);
    url.searchParams.set("scope", OPENAI_PLAN_SCOPES);
    url.searchParams.set("resource", OPENAI_PLAN_RESOURCE);
    url.searchParams.set("state", flow.state);
    // Opaque here: this flow performs no identity validation (the credential
    // label carries the identity on a shared instance), so the nonce is only
    // present for servers that expect one.
    url.searchParams.set("nonce", b64url(randomBytes(16)));
    url.searchParams.set("code_challenge", pkceChallenge(flow.verifier));
    url.searchParams.set("code_challenge_method", "S256");
    return url.toString();
  }

  private handoffCookie(value: string): string {
    const secure = this.publicOrigin().startsWith("https:") ? "; Secure" : "";
    return `${HANDOFF_COOKIE}=${value}; Path=/oauth; HttpOnly; SameSite=Lax; Max-Age=${HANDOFF_COOKIE_MAX_AGE}${secure}`;
  }

  /**
   * Opens and validates the sealed bundle for one plan credential. The raw
   * bundle (and any parse fragment of it) never reaches a message.
   */
  private async readBundle(id: string): Promise<OpenAiPlanBundle> {
    const summary = await this.credentials.get(id);
    if (!summary) throw new ApiError(404, "Credential not found");
    if (summary.provider !== "openai" || summary.kind !== "oauth")
      throw new ApiError(
        400,
        "Only OpenAI plan (OAuth) credentials resolve through this helper",
        "oauth-credential-not-plan",
      );
    const raw = await this.credentials.secret(id);
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new ApiError(
        500,
        "Stored OpenAI plan credential is not a valid token bundle",
        "oauth-bundle-invalid",
      );
    }
    const bundle = parsed as Partial<OpenAiPlanBundle> | null;
    const fields = ["access", "refresh", "expiresAt", "clientId"] as const;
    const strings = bundle
      ? fields.every(
          (field) =>
            typeof bundle[field] === "string" && bundle[field] !== "",
        )
      : false;
    if (
      !strings ||
      !Number.isFinite(Date.parse((bundle as OpenAiPlanBundle).expiresAt))
    )
      throw new ApiError(
        500,
        "Stored OpenAI plan credential is not a valid token bundle",
        "oauth-bundle-invalid",
      );
    return parsed as OpenAiPlanBundle;
  }
}

/**
 * OpenAI reports the granted scopes either as `scope` (a space-separated
 * string) or `scopes` (an array); both shapes are read.
 */
function grantedScopes(payload: Record<string, unknown>): string[] {
  const granted: string[] = [];
  if (typeof payload.scope === "string")
    granted.push(...payload.scope.split(/\s+/).filter(Boolean));
  if (Array.isArray(payload.scopes))
    for (const entry of payload.scopes)
      if (typeof entry === "string" && entry !== "") granted.push(entry);
  return [...new Set(granted)];
}
