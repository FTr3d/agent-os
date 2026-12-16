import type { ApprovalTier } from "../types.js";
import { matchesGlob } from "./globs.js";

/**
 * Tier resolution, in one place, because two callers must agree exactly:
 * the server that refuses an unlabelled widening (`domain/core/policy.ts`) and the
 * Approvals form that has to warn about one before it is filed
 * (`src/components/settings/Proposals.tsx`).
 *
 * Q11's rule is about the tier that ALREADY governs a path, not about the
 * workspace default. A `read-only` glob may be tightened freely; a later,
 * more specific `auto` rule for one of those paths does not exceed the default
 * (which may itself be `auto`) but it does re-widen what the glob governs, so
 * it needs the explicit grant.
 */

/** Strictness order: a denied write is the safe end. */
export const TIER_ORDER: Record<ApprovalTier, number> = {
  "read-only": 0,
  propose: 1,
  auto: 2,
};

/** A rule as it participates in resolution; persistence fields are optional. */
export type TierRuleShape = {
  principal: string | null;
  scope: { globs: string[]; notePaths: string[] };
  tier: ApprovalTier;
  grant: boolean;
  revokedAt?: string | null;
};

/**
 * Specificity of one rule. An exact note beats a glob, a glob beats the whole
 * workspace; within the same path scope, an agent-named rule beats one that
 * names every agent. Precise beats broad on both axes.
 */
export function tierRank(
  rule: Pick<TierRuleShape, "principal" | "scope">,
): number {
  const path = rule.scope.notePaths.length
    ? 3
    : rule.scope.globs.length
      ? 2
      : 0;
  return path * 2 + (rule.principal ? 1 : 0);
}

/** A rule reaches (principal, path); `principal: null` means "any agent". */
function covers(
  rule: TierRuleShape,
  principal: string | null,
  path: string,
): boolean {
  if (!(
    rule.principal === null ||
    (principal !== null && rule.principal === principal)
  ))
    return false;
  if (rule.scope.notePaths.length) return rule.scope.notePaths.includes(path);
  if (rule.scope.globs.length)
    return rule.scope.globs.some((glob) => matchesGlob(path, glob));
  return true;
}

export type TierDecision<R extends TierRuleShape> = {
  tier: ApprovalTier;
  /** The rule that decided it; null when the default (or a suppression) did. */
  rule: R | null;
  /** An unlabelled widening that was ignored rather than applied. */
  suppressed: R | null;
  /** Equally specific rules disagreed; the stricter tier won. */
  conflict: boolean;
};

/**
 * The tier `(principal, path)` resolves to. Most specific rule wins; ties that
 * disagree resolve to the stricter tier, so no glob can escalate a write. An
 * unlabelled widening (only reachable through a hand-edited state file, since
 * creation refuses it) never takes effect.
 */
export function decideTier<R extends TierRuleShape>(
  defaultTier: ApprovalTier,
  rules: readonly R[],
  principal: string | null,
  path: string,
): TierDecision<R> {
  const matching = rules.filter(
    (rule) => !rule.revokedAt && covers(rule, principal, path),
  );
  if (!matching.length)
    return { tier: defaultTier, rule: null, suppressed: null, conflict: false };
  const top = Math.max(...matching.map(tierRank));
  const specific = matching.filter((rule) => tierRank(rule) === top);
  const strictest = specific.reduce((left, right) =>
    TIER_ORDER[right.tier] < TIER_ORDER[left.tier] ? right : left,
  );
  if (TIER_ORDER[strictest.tier] > TIER_ORDER[defaultTier] && !strictest.grant)
    return {
      tier: defaultTier,
      rule: null,
      suppressed: strictest,
      conflict: false,
    };
  return {
    tier: strictest.tier,
    rule: strictest,
    suppressed: null,
    conflict:
      specific.length > 1 &&
      new Set(specific.map((rule) => rule.tier)).size > 1,
  };
}

export type WidenVerdict = {
  /** True when the rule raises the tier that already governs a path it names. */
  widens: boolean;
  /** The tier that governs those paths without the new rule. */
  baseline: ApprovalTier;
  /** The path (or glob) where it would widen; null when it never does. */
  at: string | null;
};

/**
 * Paths a draft rule can reach, as far as resolution is concerned. Exact
 * notes are themselves; a glob is judged at its own text (which another
 * pattern matching it — `**` over `Daily/**` — also covers) and at every
 * exact note of another rule that it matches. Over-sampling is safe here: the
 * verdict only fires when the added rule really changes the result at a
 * sample, so an unrelated sample cannot manufacture a widening.
 */
function samplePaths(
  scope: { globs: string[]; notePaths: string[] },
  rules: readonly TierRuleShape[],
): string[] {
  const samples = new Set<string>(scope.notePaths);
  for (const glob of scope.globs) {
    samples.add(glob);
    for (const rule of rules) {
      for (const path of rule.scope.notePaths)
        if (matchesGlob(path, glob)) samples.add(path);
      for (const other of rule.scope.globs)
        if (matchesGlob(other, glob)) samples.add(other);
    }
  }
  // A rule with only a principal (whole workspace): one sample stands for
  // every path, since no path-scoped rule applies to it.
  if (!samples.size) samples.add("");
  return [...samples];
}

/**
 * Whether filing `draft` widens: for any path it reaches, and any agent it
 * reaches, the tier after adding it is higher than the tier before. Judged
 * against the tier that actually resolves there, never against the workspace
 * default alone — which is what let a specific rule slip past a tightening.
 */
export function widenVerdict(
  policy: { defaultTier: ApprovalTier; rules: readonly TierRuleShape[] },
  draft: {
    principal: string | null;
    scope: { globs: string[]; notePaths: string[] };
    tier: ApprovalTier;
  },
): WidenVerdict {
  const active = policy.rules.filter((rule) => !rule.revokedAt);
  // The draft is judged as a labelled rule: this measures the tier it asks
  // for, not whether resolution would later suppress it as unlabelled.
  const candidate: TierRuleShape = {
    principal: draft.principal,
    scope: draft.scope,
    tier: draft.tier,
    grant: true,
  };
  /**
   * Only rules that reach the same agents as the draft form its baseline. A
   * rule naming one agent never governed the others, so an every-agent rule
   * is not re-widening it: the others were at the default all along. A
   * per-agent draft is still judged against every-agent rules, because those
   * do govern it.
   */
  const baselineRules = active.filter((rule) =>
    draft.principal === null
      ? rule.principal === null
      : rule.principal === null || rule.principal === draft.principal,
  );
  const principals: (string | null)[] = draft.principal
    ? [draft.principal]
    : [
        null,
        ...new Set(
          active
            .map((rule) => rule.principal)
            .filter((principal): principal is string => principal !== null),
        ),
      ];
  let baseline: ApprovalTier | null = null;
  let at: string | null = null;
  for (const principal of principals) {
    for (const path of samplePaths(draft.scope, active)) {
      const without = decideTier(
        policy.defaultTier,
        baselineRules,
        principal,
        path,
      );
      const withRule = decideTier(
        policy.defaultTier,
        [...active, candidate],
        principal,
        path,
      );
      if (TIER_ORDER[withRule.tier] <= TIER_ORDER[without.tier]) continue;
      // Keep the strictest baseline it would replace: that is the rule the
      // warning names.
      if (
        baseline === null ||
        TIER_ORDER[without.tier] < TIER_ORDER[baseline]
      ) {
        baseline = without.tier;
        at = path;
      }
    }
  }
  return {
    widens: baseline !== null,
    baseline: baseline ?? policy.defaultTier,
    at,
  };
}
