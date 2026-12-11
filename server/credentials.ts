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
  CredentialProvider,
  CredentialSummary,
} from "../shared/types.js";
import { ApiError, Store } from "./store.js";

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

/**
 * Read–modify–write chains keyed by backing-store root. Store.atomic keeps each
 * JSON write whole; only this serializes the whole sequence so overlapping
 * mutations cannot drop acknowledged credentials.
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

/** On-disk shape: the summary plus the sealed secret. Never returned by an endpoint. */
type StoredCredential = CredentialSummary & {
  iv: string;
  tag: string;
  ciphertext: string;
};

const summary = (stored: StoredCredential): CredentialSummary => ({
  id: stored.id,
  provider: stored.provider,
  kind: stored.kind,
  label: stored.label,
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

/**
 * Credential store. One row per account (several per provider is normal). The
 * secret is sealed with AES-256-GCM under a key derived from the instance
 * master secret; no endpoint ever returns it, and a wrong master secret fails
 * closed instead of returning garbage.
 */
export class Credentials {
  private key: Buffer | null = null;

  constructor(
    private store: Store,
    private masterSecret: string | undefined,
  ) {}

  /** Derived once per instance; throws when the instance has no master secret. */
  private masterKey(): Buffer {
    if (this.key) return this.key;
    if (!this.masterSecret)
      throw new ApiError(
        500,
        "Credential store is not configured: set AGENT_OS_SECRET",
      );
    this.key = Buffer.from(hkdfSync("sha256", this.masterSecret, "", KEY_INFO, 32));
    return this.key;
  }

  private seal(secret: string): { iv: string; tag: string; ciphertext: string } {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.masterKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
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
      decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      return Buffer.concat([
        decipher.update(Buffer.from(stored.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      // Wrong master secret or a tampered record: never surface the ciphertext.
      throw new ApiError(
        500,
        "Stored credential cannot be opened with this instance's master secret",
      );
    }
  }

  private async all(): Promise<StoredCredential[]> {
    return this.store.json<StoredCredential[]>("credentials", []);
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
    if (!KINDS.includes(kind)) throw new ApiError(400, `Unknown credential kind: ${kind}`);
    const label = text(input?.label, "label");
    const secret = text(input?.secret, "secret");
    if (secret.length > MAX_SECRET) throw new ApiError(400, "secret is too long");

    return withLock(this.store.root, async () => {
      const all = await this.all();
      if (all.some((entry) => entry.provider === provider && entry.label === label))
        throw new ApiError(409, "A credential with that provider and label already exists");
      const now = new Date().toISOString();
      const stored: StoredCredential = {
        id: randomUUID(),
        provider,
        kind,
        label,
        last4: secret.length >= 8 ? secret.slice(-4) : "",
        set: true,
        createdAt: now,
        lastUsedAt: null,
        ...this.seal(secret),
      };
      await this.store.putJson("credentials", [...all, stored]);
      return summary(stored);
    });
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
    patch: { label?: string; secret?: string },
  ): Promise<CredentialSummary> {
    return withLock(this.store.root, async () => {
      const all = await this.all();
      const index = all.findIndex((entry) => entry.id === id);
      if (index < 0) throw new ApiError(404, "Credential not found");
      const current = all[index];
      const next: StoredCredential = { ...current };
      if (patch?.label !== undefined) next.label = text(patch.label, "label");
      if (patch?.secret !== undefined) {
        const secret = text(patch.secret, "secret");
        if (secret.length > MAX_SECRET) throw new ApiError(400, "secret is too long");
        Object.assign(next, this.seal(secret), {
          set: true,
          last4: secret.length >= 8 ? secret.slice(-4) : "",
        });
      }
      all[index] = next;
      await this.store.putJson("credentials", all);
      return summary(next);
    });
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

  async remove(id: string): Promise<void> {
    return withLock(this.store.root, async () => {
      const all = await this.all();
      const next = all.filter((entry) => entry.id !== id);
      if (next.length === all.length) throw new ApiError(404, "Credential not found");
      await this.store.putJson("credentials", next);
    });
  }
}
