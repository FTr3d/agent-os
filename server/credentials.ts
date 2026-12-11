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
import { withLock } from "./locks.js";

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

  private seal(
    secret: string,
    identity: { id: string; provider: string; kind: string },
  ): { iv: string; tag: string; ciphertext: string } {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.masterKey(), iv);
    // AAD binds the ciphertext to this row's identity: iv/tag/ciphertext
    // copied between rows no longer decrypt (review finding 3).
    cipher.setAAD(aadFor(identity));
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
    if (!KINDS.includes(kind)) throw new ApiError(400, `Unknown credential kind: ${kind}`);
    const label = text(input?.label, "label");
    if (label.length > MAX_LABEL) throw new ApiError(400, "label is too long", "label-too-long");
    const secret = text(input?.secret, "secret");
    if (secret.length > MAX_SECRET) throw new ApiError(400, "secret is too long");

    return withLock(this.store.root, async () => {
      const all = await this.all();
      if (all.some((entry) => entry.provider === provider && entry.label === label))
        throw new ApiError(409, "A credential with that provider and label already exists");
      const now = new Date().toISOString();
      // The id exists before sealing: the GCM AAD binds the ciphertext to it.
      const id = randomUUID();
      const stored: StoredCredential = {
        id,
        provider,
        kind,
        label,
        last4: secret.length >= 8 ? secret.slice(-4) : "",
        set: true,
        createdAt: now,
        lastUsedAt: null,
        ...this.seal(secret, { id, provider, kind }),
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
        if (secret.length > MAX_SECRET) throw new ApiError(400, "secret is too long");
        // Rotation re-seals under the same row identity.
        Object.assign(next, this.seal(secret, current), {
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
      if (next.length === all.length) throw new ApiError(404, "Credential not found");
      await this.store.putJson("credentials", next);
    });
  }
}
