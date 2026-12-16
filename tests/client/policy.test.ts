import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Policy } from "../../domain/core/policy.js";
import { ApiError, Store } from "../../domain/core/store.js";
import type { AgentPolicy, AuditEntry, TierRule } from "../../shared/types.js";

/**
 * Approval tiers (Q3, Q7, Q11). The default is propose and resolution runs on
 * three axes — workspace default, per-agent override, per-scope override —
 * with the grant model's habits: most specific wins, conflicts deny. The Q11
 * addition is the one these tests guard hardest: a rule may tighten freely and
 * may only widen as an explicit grant that is logged with who, where and when.
 */

const SCRATCH = process.env.TMPDIR ?? tmpdir();
const WORKSPACE_ID = "x-tiers";
const AGENT = "agent:hermes-local:researcher";
const OTHER_AGENT = "agent:hermes-local:archivist";

let root: string;
let store: Store;
let policy: Policy;

beforeEach(async () => {
  root = await mkdtemp(join(SCRATCH, "agent-os-policy-"));
  store = new Store(root);
  await store.init();
  policy = new Policy(store, WORKSPACE_ID);
});

afterEach(async () => {
  await rm(root, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 50,
  });
});

const scope = (globs: string[] = [], notePaths: string[] = []) => ({
  workspaceId: WORKSPACE_ID,
  globs,
  notePaths,
});

const tierOf = async (path = "Daily/today.md", principal = AGENT) =>
  policy.tierFor(principal, path);

const audit = async () =>
  (await store.json<AuditEntry[]>("audit", [])) as AuditEntry[];

describe("default and the three axes", () => {
  test("the default tier is propose, and a fresh workspace says so", async () => {
    const fresh: AgentPolicy = await policy.agentPolicy();
    expect(fresh.defaultTier).toBe("propose");
    expect(fresh.rules).toEqual([]);
    const resolution = await tierOf();
    expect(resolution.tier).toBe("propose");
    expect(resolution.ruleId).toBeNull();
    expect(resolution.reason).toContain("workspace default");
  });

  test("a workspace default of read-only or auto resolves for every agent and path", async () => {
    await policy.setDefaultTier({ defaultTier: "read-only" });
    expect((await tierOf("Daily/a.md")).tier).toBe("read-only");
    expect((await tierOf("Projects/b.md", OTHER_AGENT)).tier).toBe("read-only");
    await policy.setDefaultTier({ defaultTier: "auto" });
    expect((await tierOf("Daily/a.md")).tier).toBe("auto");
  });

  test("a per-agent override beats the workspace default", async () => {
    await policy.setDefaultTier({ defaultTier: "auto" });
    await policy.createTierRule({ principal: AGENT, tier: "read-only" });
    expect((await tierOf("Daily/a.md", AGENT)).tier).toBe("read-only");
    // The other agent still follows the workspace default.
    expect((await tierOf("Daily/a.md", OTHER_AGENT)).tier).toBe("auto");
  });

  test("a per-scope glob beats a per-agent override", async () => {
    await policy.setDefaultTier({ defaultTier: "auto" });
    await policy.createTierRule({ principal: AGENT, tier: "read-only" });
    await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "propose",
    });
    // A glob for every agent is more specific than a whole-workspace rule for
    // one agent: the path is the narrower statement about the target.
    expect((await tierOf("Daily/a.md", AGENT)).tier).toBe("propose");
    expect((await tierOf("Projects/b.md", AGENT)).tier).toBe("read-only");
  });

  test("an exact note path beats a glob", async () => {
    await policy.setDefaultTier({ defaultTier: "auto" });
    await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "propose",
    });
    await policy.createTierRule({
      scope: scope([], ["Daily/private.md"]),
      tier: "read-only",
    });
    expect((await tierOf("Daily/private.md")).tier).toBe("read-only");
    expect((await tierOf("Daily/today.md")).tier).toBe("propose");
  });

  test("two equally specific rules that disagree resolve to the stricter tier", async () => {
    await policy.setDefaultTier({ defaultTier: "propose" });
    await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "read-only",
    });
    await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "auto",
      grant: true,
    });
    const resolution = await tierOf("Daily/today.md");
    expect(resolution.tier).toBe("read-only");
    expect(resolution.reason).toContain("stricter");
  });

  test("the user is never subject to an agent tier", async () => {
    await policy.setDefaultTier({ defaultTier: "read-only" });
    expect((await tierOf("Daily/a.md", "user")).tier).toBe("auto");
  });

  test("a revoked rule stops resolving, and revoking twice is idempotent", async () => {
    // A narrowing rule (propose → read-only) needs no grant.
    const rule = await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "read-only",
    });
    expect((await tierOf("Daily/a.md")).tier).toBe("read-only");
    const revoked = await policy.revokeTierRule(rule.id);
    expect(revoked.revokedAt).toEqual(expect.any(String));
    expect((await tierOf("Daily/a.md")).tier).toBe("propose");
    expect((await policy.revokeTierRule(rule.id)).revokedAt).toBe(
      revoked.revokedAt,
    );
    await expect(policy.revokeTierRule("nope")).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("Q11 — tighten freely, widen only as a logged grant", () => {
  test("a rule that tightens needs no ceremony", async () => {
    await policy.setDefaultTier({ defaultTier: "auto" });
    const rule = await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "read-only",
    });
    expect(rule.grant).toBe(false);
    expect((await tierOf("Daily/a.md")).tier).toBe("read-only");
  });

  test("a rule that widens is refused by name unless it is an explicit grant", async () => {
    // Default propose; `auto` on a folder is a widening.
    const refused = await policy
      .createTierRule({ scope: scope(["Daily/**"]), tier: "auto" })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).code).toBe("tier-widen-requires-grant");
    expect((await policy.agentPolicy()).rules).toEqual([]);
    expect((await tierOf("Daily/a.md")).tier).toBe("propose");
  });

  test("an explicit widening grant is recorded with the acting principal and the grantee", async () => {
    const rule = await policy.createTierRule({
      principal: AGENT,
      scope: scope(["Daily/**"]),
      tier: "auto",
      grant: true,
    });
    expect(rule.grant).toBe(true);
    expect((await tierOf("Daily/a.md")).tier).toBe("auto");
    const entry = (await policy.auditLog(1000)).find(
      (candidate) => candidate.action === "policy.tier-grant",
    );
    // The person widened the tier; the agent is what it was widened FOR.
    expect(entry).toEqual(
      expect.objectContaining({
        principal: "user",
        target: "Daily/**",
        outcome: "allowed",
      }),
    );
    expect(entry?.detail).toContain(`for ${AGENT}`);
    expect(entry?.at).toEqual(expect.any(String));
    expect(Date.parse(String(entry?.at))).not.toBeNaN();
    expect(entry?.detail).toContain("Widening grant");
    expect(entry?.detail).toContain("auto");
    expect(entry?.detail).toContain("propose");
  });

  test("lowering the default cannot turn an unlabelled rule into a widening", async () => {
    // auto default → a propose rule is a tightening and needs no grant.
    await policy.setDefaultTier({ defaultTier: "auto" });
    await policy.createTierRule({
      scope: scope(["Daily/**"]),
      tier: "propose",
    });
    const blocked = await policy
      .setDefaultTier({ defaultTier: "read-only" })
      .then(
        () => null,
        (error: unknown) => error,
      );
    expect(blocked).toBeInstanceOf(ApiError);
    expect((blocked as ApiError).status).toBe(409);
    expect((blocked as ApiError).code).toBe("tier-default-blocked");
    // Nothing moved: the default is still auto and the rule is unchanged.
    const current = await policy.agentPolicy();
    expect(current.defaultTier).toBe("auto");
    expect(current.rules).toHaveLength(1);
  });

  test("a hand-edited unlabelled widening never takes effect", async () => {
    // Reach around the API the way a corrupted state file would.
    await store.putJson("agent-policy", {
      version: 1,
      defaults: { [WORKSPACE_ID]: "propose" },
      rules: [
        {
          id: "hand-edited",
          principal: null,
          scope: {
            workspaceId: WORKSPACE_ID,
            globs: ["Daily/**"],
            notePaths: [],
          },
          tier: "auto",
          grant: false,
          createdAt: new Date().toISOString(),
          note: "",
          revokedAt: null,
        },
      ],
    });
    const resolution = await tierOf("Daily/a.md");
    expect(resolution.tier).toBe("propose");
    expect(resolution.reason).toContain("unlabelled auto rule");
  });

  test("a more specific rule cannot silently re-widen what a broader rule tightened", async () => {
    // default auto → read-only on `**` is a tightening: allowed, no grant.
    await policy.setDefaultTier({ defaultTier: "auto" });
    const tightened = await policy.createTierRule({
      scope: scope(["**"]),
      tier: "read-only",
    });
    expect(tightened.grant).toBe(false);
    expect((await tierOf("Inbox/secret.md")).tier).toBe("read-only");

    // The bypass the review found: an exact-note `auto` rule outranks the
    // `**` read-only rule, but the old judgement compared it with the `auto`
    // default and read it as a tightening. It widens what already resolves at
    // that path, so it needs the explicit grant.
    await expect(
      policy.createTierRule({
        scope: scope([], ["Inbox/secret.md"]),
        tier: "auto",
      }),
    ).rejects.toMatchObject({
      status: 400,
      code: "tier-widen-requires-grant",
    });
    expect((await tierOf("Inbox/secret.md")).tier).toBe("read-only");

    // The labelled grant lands, resolves, and is audited as the user's act.
    const granted = await policy.createTierRule({
      scope: scope([], ["Inbox/secret.md"]),
      tier: "auto",
      grant: true,
    });
    expect(granted.grant).toBe(true);
    expect((await tierOf("Inbox/secret.md")).tier).toBe("auto");
    const entry = (await policy.auditLog(1000)).find(
      (candidate) =>
        candidate.action === "policy.tier-grant" &&
        candidate.target === "Inbox/secret.md",
    );
    expect(entry).toEqual(
      expect.objectContaining({ principal: "user", outcome: "allowed" }),
    );
    expect(entry?.detail).toContain("every agent");
    expect(entry?.detail).toContain("read-only");
  });
});

describe("the audit log names the actor and keeps grant records", () => {
  const entryFor = (action: string, target: string, at?: string) =>
    ({
      id: `${action}-${target}-${at ?? ""}`,
      at: at ?? new Date().toISOString(),
      principal: "agent:hermes-local:writer",
      action,
      target,
      sessionId: null,
      grantId: null,
      outcome: "allowed" as const,
      revisionBefore: null,
      revisionAfter: null,
      detail: "",
    }) satisfies AuditEntry;

  test("a widening grant outlives a full ordinary audit ring", async () => {
    const granted = await policy.createTierRule({
      scope: scope(["**"]),
      tier: "auto",
      grant: true,
    });
    expect(granted.grant).toBe(true);

    // 500 ordinary entries is the ring's own ceiling: write a full ring, then
    // push past it. A grant sharing that ring would already be evicted.
    const base = Date.parse("2026-12-12T00:00:00.000Z");
    await store.putJson(
      "audit",
      Array.from({ length: 500 }, (_, index) =>
        entryFor(
          "write",
          `Notes/${index}.md`,
          new Date(base + index).toISOString(),
        ),
      ),
    );
    await policy.audit(
      entryFor(
        "write",
        "Notes/after-ring.md",
        new Date(base + 600).toISOString(),
      ),
    );

    const ring = await store.json<AuditEntry[]>("audit", []);
    // The ordinary list keeps its old contract: newest last, capped at 500.
    expect(ring).toHaveLength(500);
    expect(ring[0].target).toBe("Notes/1.md");
    expect(ring.at(-1)?.target).toBe("Notes/after-ring.md");

    // The grant is durable in its own append-only record and still answers.
    const durable = await store.json<AuditEntry[]>("audit-grants", []);
    expect(durable).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "policy.tier-grant",
          principal: "user",
          target: "**",
        }),
      ]),
    );
    const log = await policy.auditLog(2000);
    expect(log).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "policy.tier-grant", target: "**" }),
      ]),
    );
  });

  test("concurrent audit writes do not drop a grant record", async () => {
    await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        policy.audit(entryFor("policy.tier-grant", `Notes/${index}.md`)),
      ),
    );
    const durable = await store.json<AuditEntry[]>("audit-grants", []);
    expect(durable).toHaveLength(40);
    expect(new Set(durable.map((entry) => entry.target)).size).toBe(40);
  });
});

describe("validation and state hygiene", () => {
  test("a rule naming another workspace, no scope, an invalid tier or user is refused", async () => {
    const reject = async (input: unknown) =>
      expect(policy.createTierRule(input)).rejects.toBeInstanceOf(ApiError);
    await reject({
      scope: { workspaceId: "somewhere-else", globs: ["**"] },
      tier: "read-only",
    });
    await reject({ tier: "read-only" });
    await reject({ scope: scope(["**"]), tier: "sometimes" });
    await reject({ principal: "user", tier: "read-only" });
    await reject({ principal: "agent:", tier: "read-only" });
    expect((await policy.agentPolicy()).rules).toEqual([]);
  });

  test("changing the default is audited and an unchanged default is a no-op", async () => {
    await policy.setDefaultTier({ defaultTier: "auto" });
    const first = (await audit()).filter(
      (entry) => entry.action === "policy.default-tier",
    );
    expect(first).toHaveLength(1);
    expect(first[0].detail).toContain("propose → auto");
    await policy.setDefaultTier({ defaultTier: "auto" });
    expect(
      (await audit()).filter((entry) => entry.action === "policy.default-tier"),
    ).toHaveLength(1);
    await expect(
      policy.setDefaultTier({ defaultTier: "nope" }),
    ).rejects.toMatchObject({ status: 400, code: "tier-unknown" });
  });

  test("rules for another workspace never leak into this one", async () => {
    const elsewhere = new Policy(store, "another-workspace");
    await elsewhere.setDefaultTier({ defaultTier: "auto" });
    await elsewhere.createTierRule({
      scope: {
        workspaceId: "another-workspace",
        globs: ["Daily/**"],
        notePaths: [],
      },
      tier: "auto",
      grant: true,
    });
    expect((await policy.agentPolicy()).rules).toEqual([]);
    expect((await tierOf("Daily/a.md")).tier).toBe("propose");
  });
});

describe("the rule shape is normalised on read", () => {
  test("a malformed rule is dropped rather than trusted", async () => {
    await store.putJson("agent-policy", {
      version: 1,
      defaults: { [WORKSPACE_ID]: "not-a-tier" },
      rules: [
        { id: "no-tier", scope: { workspaceId: WORKSPACE_ID, globs: ["**"] } },
        {
          id: "wrong-workspace",
          scope: { workspaceId: "elsewhere", globs: ["**"] },
          tier: "read-only",
        },
        {
          id: "kept",
          principal: AGENT,
          scope: {
            workspaceId: WORKSPACE_ID,
            globs: ["Daily/**"],
            notePaths: [],
          },
          tier: "read-only",
          grant: false,
          createdAt: "2026-12-13T00:00:00.000Z",
          note: "",
          revokedAt: null,
        },
      ],
    });
    const current = await policy.agentPolicy();
    expect(current.defaultTier).toBe("propose");
    expect(current.rules.map((rule: TierRule) => rule.id)).toEqual(["kept"]);
    expect((await tierOf("Daily/a.md")).tier).toBe("read-only");
  });
});
