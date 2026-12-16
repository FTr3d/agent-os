import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type {
  CredentialCreateRequest,
  CredentialKind,
  CredentialModelList,
  CredentialProvider,
  CredentialSummary,
} from "../../shared/types.js";
import { ApiError, Store } from "../core/store.js";
import { withLock } from "../workspace/locks.js";
import { MODELS_BASE } from "./providers.js";

const KINDS: readonly CredentialKind[] = ["api_key", "oauth"];
const PROVIDERS: readonly CredentialProvider[] = [
  "openai",
  "anthropic",
  "google",
  "openrouter",
  "ollama-cloud",
  "nous",
  "custom",
];
const KEY_INFO = "agent-os:credentials";
const MAX_SECRET = 16_384;
const MAX_LABEL = 100;
const MAX_BASE_URL = 500;
/** Hard ceiling for one /v1/models wait, so a hung provider cannot hold a save. */
const MODELS_TIMEOUT_MS = 10_000;

/**
 * Model listing base per credential: an explicit endpoint wins; providers
 * with a documented list base use it; `custom` needs an explicit endpoint.
 */
const modelsBaseFor = async (row: StoredCredential): Promise<string | null> => {
  if (row.baseUrl) return row.baseUrl.replace(/\/+$/, "");
  return MODELS_BASE[row.provider] ?? null;
};

/** GCM additional authenticated data binding a sealed secret to its row. */
const aadFor = (row: { id: string; provider: string; kind: string }): Buffer =>
  Buffer.from(`${row.id}\n${row.provider}\n${row.kind}`, "utf8");

/**
 * On-disk shape: the summary plus the sealed secret. Never returned by an
 * endpoint.
 */
type StoredCredential = CredentialSummary & {
  iv: string;
  tag: string;
  ciphertext: string;
};

/** Cached model lists (state/model_lists.json), keyed by credential id. */
type CachedModelList = {
  models: string[];
  fetchedAt: string;
  error: string | null;
};

const summary = (stored: StoredCredential): CredentialSummary => ({
  id: stored.id,
  provider: stored.provider,
  kind: stored.kind,
  label: stored.label,
  baseUrl: stored.baseUrl ?? "",
  last4: stored.last4,
  set: stored.set,
  createdAt: stored.createdAt,
  lastUsedAt: stored.lastUsedAt,
});

const text = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new ApiError(400, `${name} is required`);
  return value.trim();
};

/** Optional explicit endpoint; "" (absent) means the provider's own base. */
const optionalBaseUrl = (value: unknown): string => {
  if (value === undefined || value === null || value === "") return "";
  const baseUrl = text(value, "baseUrl");
  if (baseUrl.length > MAX_BASE_URL)
    throw new ApiError(400, "baseUrl is too long", "base-url-too-long");
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      throw new Error("bad protocol");
  } catch {
    throw new ApiError(
      400,
      "baseUrl must be an http(s) URL",
      "base-url-invalid",
    );
  }
  return baseUrl;
};

/**
 * Display marker for a sealed secret. API keys may show their last four;
 * an OAuth bundle is live token material (access + rotating refresh) and no
 * fragment of it is ever shown.
 */
const last4For = (kind: CredentialKind, secret: string): string =>
  kind === "oauth" ? "" : secret.length >= 8 ? secret.slice(-4) : "";

/** Old rows may predate baseUrl; reads normalise to "". */
const storedSummary = (stored: StoredCredential): StoredCredential => ({
  ...stored,
  baseUrl: stored.baseUrl ?? "",
});

/**
 * Credential store. One row per account (several per provider is normal). The
 * secret is sealed with AES-256-GCM under a key derived from the instance
 * master secret; no endpoint ever returns it, and a wrong master secret fails
 * closed instead of returning garbage. Saving a secret also fetches the
 * provider's model list (T9) into a side cache — a listing failure is recorded
 * next to the cache and never fails the save.
 */
export class Credentials {
  private key: Buffer | null = null;

  constructor(
    private store: Store,
    private masterSecret: string | undefined,
    private deps?: { fetchImpl?: typeof fetch },
  ) {}

  /** Derived once per instance; throws when the instance has no master secret. */
  private masterKey(): Buffer {
    if (this.key) return this.key;
    if (!this.masterSecret)
      throw new ApiError(
        500,
        "Credential store is not configured: set AGENT_OS_SECRET",
      );
    this.key = Buffer.from(
      hkdfSync("sha256", this.masterSecret, "", KEY_INFO, 32),
    );
    return this.key;
  }

  private seal(
    secret: string,
    identity: { id: string; provider: string; kind: string },
  ): { iv: string; tag: string; ciphertext: string } {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.masterKey(), iv);
    // AAD binds the ciphertext to this row's identity: iv/tag/ciphertext
    // copied between rows no longer decrypt (review finding 3).
    cipher.setAAD(aadFor(identity));
    const ciphertext = Buffer.concat([
      cipher.update(secret, "utf8"),
      cipher.final(),
    ]);
    return {
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"),
    };
  }

  private open(stored: StoredCredential): string {
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.masterKey(),
        Buffer.from(stored.iv, "base64"),
      );
      decipher.setAAD(aadFor(stored));
      decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(stored.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      // Wrong master secret, a tampered record, or ciphertext swapped between
      // rows: fixed message, never the ciphertext itself.
      throw new ApiError(
        500,
        "Stored credential cannot be opened with this instance's master secret",
        "stored-credential-unreadable",
      );
    }
  }

  private async all(): Promise<StoredCredential[]> {
    return (await this.store.json<StoredCredential[]>("credentials", [])).map(
      storedSummary,
    );
  }

  async list(): Promise<CredentialSummary[]> {
    return (await this.all()).map(summary);
  }

  async get(id: string): Promise<CredentialSummary | undefined> {
    const stored = (await this.all()).find((entry) => entry.id === id);
    return stored ? summary(stored) : undefined;
  }

  /** Internal callers only. Never wire this to a route. */
  async secret(id: string): Promise<string> {
    const stored = (await this.all()).find((entry) => entry.id === id);
    if (!stored) throw new ApiError(404, "Credential not found");
    // A placeholder row (import with no key available) carries no secret:
    // opening it would either fail below or return garbage for an unset row.
    if (!stored.set)
      throw new ApiError(
        400,
        "Credential has no stored secret",
        "credential-unset",
      );
    return this.open(stored);
  }

  /** True when a stored secret exists; false for a placeholder row from an import. */
  async isSet(id: string): Promise<boolean> {
    const stored = (await this.all()).find((entry) => entry.id === id);
    if (!stored) throw new ApiError(404, "Credential not found");
    return stored.set;
  }

  async create(input: CredentialCreateRequest): Promise<CredentialSummary> {
    const provider = text(input?.provider, "provider") as CredentialProvider;
    if (!PROVIDERS.includes(provider))
      throw new ApiError(400, `Unknown provider: ${provider}`);
    const kind = text(input?.kind, "kind") as CredentialKind;
    if (!KINDS.includes(kind))
      throw new ApiError(400, `Unknown credential kind: ${kind}`);
    const label = text(input?.label, "label");
    if (label.length > MAX_LABEL)
      throw new ApiError(400, "label is too long", "label-too-long");
    const secret = text(input?.secret, "secret");
    if (secret.length > MAX_SECRET)
      throw new ApiError(400, "secret is too long");
    const baseUrl = optionalBaseUrl(input?.baseUrl);

    const created = await withLock(this.store.root, async () => {
      const all = await this.all();
      if (
        all.some(
          (entry) => entry.provider === provider && entry.label === label,
        )
      )
        throw new ApiError(
          409,
          "A credential with that provider and label already exists",
        );
      const now = new Date().toISOString();
      // The id exists before sealing: the GCM AAD binds the ciphertext to it.
      const id = randomUUID();
      const stored: StoredCredential = {
        id,
        provider,
        kind,
        label,
        baseUrl,
        last4: last4For(kind, secret),
        set: true,
        createdAt: now,
        lastUsedAt: null,
        ...this.seal(secret, { id, provider, kind }),
      };
      await this.store.putJson("credentials", [...all, stored]);
      return summary(stored);
    });
    // A save that carries a secret also fills the model cache (T9); the
    // listing is tolerated to fail and never fails the save itself.
    await this.refreshModels(created.id).catch(() => {});
    return created;
  }

  /** Creates the row an import needs when the key itself is not available. */
  async placeholder(
    provider: CredentialProvider,
    label: string,
  ): Promise<CredentialSummary> {
    return withLock(this.store.root, async () => {
      const all = await this.all();
      const existing = all.find(
        (entry) => entry.provider === provider && entry.label === label,
      );
      if (existing) return summary(existing);
      const stored: StoredCredential = {
        id: randomUUID(),
        provider,
        kind: "api_key",
        label,
        baseUrl: "",
        last4: "",
        set: false,
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        iv: "",
        tag: "",
        ciphertext: "",
      };
      await this.store.putJson("credentials", [...all, stored]);
      return summary(stored);
    });
  }

  async update(
    id: string,
    patch: { label?: string; secret?: string; baseUrl?: string },
  ): Promise<CredentialSummary> {
    const updated = await withLock(this.store.root, async () => {
      const all = await this.all();
      const index = all.findIndex((entry) => entry.id === id);
      if (index < 0) throw new ApiError(404, "Credential not found");
      const current = all[index];
      const next: StoredCredential = { ...current };
      const baseUrlChanged =
        patch?.baseUrl !== undefined &&
        optionalBaseUrl(patch.baseUrl) !== current.baseUrl;
      if (patch?.baseUrl !== undefined)
        next.baseUrl = optionalBaseUrl(patch.baseUrl);
      if (patch?.label !== undefined) {
        const label = text(patch.label, "label");
        if (label.length > MAX_LABEL)
          throw new ApiError(400, "label is too long", "label-too-long");
        // Renames must respect the same provider+label uniqueness as create.
        if (
          label !== current.label &&
          all.some(
            (entry) =>
              entry.id !== id &&
              entry.provider === current.provider &&
              entry.label === label,
          )
        )
          throw new ApiError(
            409,
            "A credential with that provider and label already exists",
          );
        next.label = label;
      }
      if (patch?.secret !== undefined) {
        const secret = text(patch.secret, "secret");
        if (secret.length > MAX_SECRET)
          throw new ApiError(400, "secret is too long");
        // Rotation re-seals under the same row identity.
        Object.assign(next, this.seal(secret, current), {
          set: true,
          last4: last4For(current.kind, secret),
        });
      }
      all[index] = next;
      await this.store.putJson("credentials", all);
      return {
        summary: summary(next),
        baseUrlChanged,
        rotated: patch?.secret !== undefined,
      };
    });
    // A new key or endpoint invalidates the cached model list (T9); tolerated
    // to fail and never fails the save.
    if (updated.rotated || updated.baseUrlChanged)
      await this.refreshModels(updated.summary.id).catch(() => {});
    return updated.summary;
  }

  /** Records use without touching the secret; called by the driver path. */
  async touch(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const all = await this.all();
      const index = all.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      all[index] = { ...all[index], lastUsedAt: new Date().toISOString() };
      await this.store.putJson("credentials", all);
    });
  }

  /* ---------------------------------------------------------------- *
   * Model lists (agent-wiring plan, T9). On a save that carries a key,
   * `GET /v1/models` is fetched where the provider offers it, cached in
   * state/model_lists.json, and served for the picker. A listing never
   * fails a save, and a provider that offers nothing reports
   * supportsListing: false so the picker stays free-text.
   * ---------------------------------------------------------------- */

  /** Model lists live in their own state file; entries key by credential id. */
  private async modelCache(): Promise<Record<string, CachedModelList>> {
    return this.store.json<Record<string, CachedModelList>>("model_lists", {});
  }

  /**
   * The cached list for one credential. Absent cache still reports whether
   * the provider offers a listing, so the picker knows what to render.
   */
  async models(id: string): Promise<CredentialModelList> {
    const stored = (await this.all()).find((entry) => entry.id === id);
    if (!stored || !stored.set)
      return {
        credentialId: id,
        supportsListing: false,
        models: [],
        fetchedAt: null,
        error: null,
      };
    // An OAuth bundle is never a /models bearer (T8): the plan scope exposes
    // no listing, so the picker stays free-text and the cache stays empty.
    const base = stored.kind === "oauth" ? null : await modelsBaseFor(stored);
    const cached = (await this.modelCache())[id];
    return {
      credentialId: id,
      supportsListing: base !== null,
      models: cached?.models ?? [],
      fetchedAt: cached?.fetchedAt ?? null,
      error: cached?.error ?? null,
    };
  }

  /**
   * Re-fetch and cache the list for one credential. Returns the fresh entry;
   * a failed listing is cached as an error entry and returned, so the
   * credential save that triggered it never fails.
   */
  async refreshModels(id: string): Promise<CredentialModelList> {
    const stored = (await this.all()).find((entry) => entry.id === id);
    if (!stored) throw new ApiError(404, "Credential not found");
    if (!stored.set)
      return {
        credentialId: id,
        supportsListing: false,
        models: [],
        fetchedAt: null,
        error: null,
      };
    // An OAuth bundle is live token material, not a /models bearer, and the
    // ChatGPT plan scope exposes no model listing at all — the plan path's
    // picker is a curated UI list (agent-wiring plan, T9).
    if (stored.kind === "oauth")
      return {
        credentialId: id,
        supportsListing: false,
        models: [],
        fetchedAt: null,
        error: null,
      };
    const base = await modelsBaseFor(stored);
    if (base === null) {
      // The provider (or a custom credential with no endpoint) offers no
      // listing the app can read; nothing to cache, the picker stays free-text.
      return {
        credentialId: id,
        supportsListing: false,
        models: [],
        fetchedAt: null,
        error: null,
      };
    }
    const url = `${base.replace(/\/+$/, "")}/models`;
    const headers: Record<string, string> =
      // Anthropic authenticates its listing with its own header scheme.
      stored.provider === "anthropic"
        ? {
            "x-api-key": await this.secret(id),
            "anthropic-version": "2023-06-01",
          }
        : { Authorization: `Bearer ${await this.secret(id)}` };
    const entry = await this.fetchModelList(url, headers, id);
    await this.cacheModels(id, entry);
    return {
      credentialId: id,
      supportsListing: true,
      models: entry.models,
      fetchedAt: entry.fetchedAt || null,
      error: entry.error,
    };
  }

  /** One bounded /models fetch; the body is parsed defensively and never logged. */
  private async fetchModelList(
    url: string,
    headers: Record<string, string>,
    id: string,
  ): Promise<CachedModelList> {
    const fetchImpl = this.deps?.fetchImpl ?? fetch;
    let response: Response;
    try {
      // A hung provider must not hold the save: one bounded wait.
      const deadline = new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error("model listing timed out")),
          MODELS_TIMEOUT_MS,
        ).unref?.();
      });
      response = await Promise.race([
        fetchImpl(url, { method: "GET", headers }),
        deadline,
      ]);
    } catch {
      return {
        models: [],
        fetchedAt: new Date().toISOString(),
        error: "Model listing failed or timed out",
      };
    }
    if (!response.ok) {
      // Status only: an error body could echo the presented key.
      return {
        models: [],
        fetchedAt: new Date().toISOString(),
        error: `Model listing failed (status ${response.status})`,
      };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await response.text());
    } catch {
      return {
        models: [],
        fetchedAt: new Date().toISOString(),
        error: `Model listing returned unparseable content (credential ${id})`,
      };
    }
    const data = (parsed as { data?: unknown } | null)?.data;
    const models = Array.isArray(data)
      ? [
          ...new Set(
            data
              .map((entry) =>
                entry && typeof entry === "object" && "id" in entry
                  ? (entry as { id?: unknown }).id
                  : undefined,
              )
              .filter(
                (id): id is string => typeof id === "string" && id !== "",
              ),
          ),
        ]
      : [];
    return { models, fetchedAt: new Date().toISOString(), error: null };
  }

  /** Cache write is a small locked read-modify-write on its own state file. */
  private async cacheModels(id: string, entry: CachedModelList): Promise<void> {
    await withLock(this.store.root, async () => {
      const cache = await this.modelCache();
      cache[id] = entry;
      await this.store.putJson("model_lists", cache);
    });
  }

  /**
   * Persists a ROTATED OpenAI OAuth token bundle (T8). The sealed secret is
   * the whole JSON bundle `{access, refresh, expiresAt, clientId}`; the row
   * identity stays stable so the AAD binding never breaks. The write only
   * happens when the stored bundle is still the one the rotation consumed —
   * when another actor rotated first, their refresh token is newer, it is
   * left in place, and the caller keeps the access token it already holds.
   * Returns whether the rotation was persisted. Plaintext never reaches
   * disk, a response, or a log line; on-disk JSON writes are atomic via
   * Store.atomic.
   */
  async rotateBundle(
    id: string,
    expectedRefresh: string,
    nextSecret: string,
  ): Promise<boolean> {
    return withLock(this.store.root, async () => {
      const all = await this.all();
      const index = all.findIndex((entry) => entry.id === id);
      if (index < 0) throw new ApiError(404, "Credential not found");
      const current = all[index];
      let stored: unknown;
      try {
        stored = JSON.parse(this.open(current));
      } catch (error) {
        if (error instanceof ApiError) throw error;
        throw new ApiError(
          500,
          "Stored OpenAI plan credential is not a valid token bundle",
          "oauth-bundle-invalid",
        );
      }
      const refresh = (stored as { refresh?: unknown } | null)?.refresh;
      if (refresh !== expectedRefresh) return false;
      if (typeof nextSecret !== "string" || nextSecret === "")
        throw new ApiError(500, "Refusing to persist an empty token bundle");
      all[index] = {
        ...current,
        ...this.seal(nextSecret, current),
        set: true,
        last4: last4For(current.kind, nextSecret),
      };
      await this.store.putJson("credentials", all);
      return true;
    });
  }

  /**
   * Deletes a credential. `referencedBy` — provided by the layer that wires
   * credentials and routes together — is awaited INSIDE the lock so the
   * referenced check and any concurrent route validation are serialised on the
   * same store-root lock: a route can never be created against a credential
   * this call is deleting, and a referencing route blocks the deletion.
   */
  async remove(
    id: string,
    referencedBy?: (id: string) => Promise<unknown[]>,
  ): Promise<void> {
    return withLock(this.store.root, async () => {
      if (referencedBy && (await referencedBy(id)).length > 0)
        throw new ApiError(
          409,
          "Credential is still referenced by a route; remove or repoint the route first",
          "credential-referenced",
        );
      const all = await this.all();
      const next = all.filter((entry) => entry.id !== id);
      if (next.length === all.length)
        throw new ApiError(404, "Credential not found");
      await this.store.putJson("credentials", next);
    });
  }
}
