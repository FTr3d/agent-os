import { useCallback, useSyncExternalStore } from "react";

/**
 * Ephemeral per-tab draft store. It intentionally never touches localStorage,
 * sessionStorage or a server: drafts disappear when the page is reloaded.
 *
 * Text drafts carry the committed baseline that was current when the user
 * started typing. `hasUnsaved()` compares each text draft with its baseline,
 * so an untouched or reverted field is never reported dirty. Resume/meta keys
 * are stored separately and never count as unsaved text.
 */
const values = new Map<string, string>();
const baselines = new Map<string, string>();
const metaKeys = new Set<string>();
const versions = new Map<string, number>();
const acceptedRevisions = new Map<string, number>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function bump(key: string) {
  versions.set(key, (versions.get(key) ?? 0) + 1);
}

function acceptanceKeyFor(key: string, entity?: string) {
  return entity === undefined ? key : key + "\u0000" + entity;
}

export const DraftStore = {
  get(key: string): string | undefined {
    return values.get(key);
  },
  /**
   * Store editable text. The optional baseline is the committed value the
   * draft is compared against for global unload protection.
   */
  set(key: string, value: string, baseline?: string): void {
    if (
      values.get(key) === value &&
      (baseline === undefined || baselines.get(key) === baseline)
    ) {
      return;
    }
    const changed = values.get(key) !== value;
    values.set(key, value);
    if (baseline !== undefined) {
      baselines.set(key, baseline);
      metaKeys.delete(key);
    }
    if (changed) bump(key);
    emit();
  },
  /**
   * Typing path used by `useDraft`. An existing baseline is authoritative:
   * a stale mounted consumer must not reset it from its old committed copy.
   * Explicit reconciliation keeps using `set` with the newer saved value.
   */
  setInput(key: string, value: string, baseline?: string): void {
    const effective = baselines.has(key) ? baselines.get(key) : baseline;
    DraftStore.set(key, value, effective);
  },
  /** UI resume state such as form mode or selected entity. Never dirty. */
  setMeta(key: string, value: string): void {
    if (values.get(key) === value && metaKeys.has(key)) return;
    const changed = values.get(key) !== value;
    values.set(key, value);
    baselines.delete(key);
    metaKeys.add(key);
    if (changed) bump(key);
    emit();
  },
  clear(key: string): void {
    const hadValue = values.delete(key);
    const hadBaseline = baselines.delete(key);
    const wasMeta = metaKeys.delete(key);
    if (!hadValue && !hadBaseline && !wasMeta) return;
    bump(key);
    emit();
  },
  /** Monotonic per-key write version, used to detect newer edits. */
  getVersion(key: string): number {
    return versions.get(key) ?? 0;
  },
  /** Clear only when the field still holds the version that was submitted. */
  clearIfUnchanged(key: string, submitted: string): boolean {
    const current = values.get(key);
    if (current === undefined || current === submitted) {
      if (current !== undefined) DraftStore.clear(key);
      return true;
    }
    return false;
  },
  /**
   * Authoritative read participant. A newer loaded revision supersedes an
   * older accepted baseline; an older/stale read never regresses authority.
   * The draft value is untouched, so a pending edit is reclassified against
   * the newly loaded committed value instead of being falsely clean.
   */
  observeRead(
    key: string,
    committed: string,
    revision: number,
    entity?: string,
  ): void {
    const acceptanceKey = acceptanceKeyFor(key, entity);
    const previous = acceptedRevisions.get(acceptanceKey);
    if (previous !== undefined && revision < previous) return;
    acceptedRevisions.set(acceptanceKey, revision);
    const changed =
      !baselines.has(key) || baselines.get(key) !== committed;
    baselines.set(key, committed);
    if (changed) emit();
  },
  /**
   * Reconcile an accepted server write with the local draft.
   *
   * When no newer edit arrived (by version, or by value when no version was
   * captured) the draft is cleared and the committed value becomes the
   * component's fallback. When a newer draft is retained, its baseline is
   * advanced to the authoritative committed value so `hasUnsaved()` stays
   * truthful even if the user reverted text while the request was pending.
   */
  accept(
    key: string,
    submitted: string,
    committed: string,
    version?: number,
    acceptedRevision?: number,
    acceptedEntity?: string,
  ): boolean {
    const acceptanceKey = acceptanceKeyFor(key, acceptedEntity);
    if (acceptedRevision !== undefined) {
      const previous = acceptedRevisions.get(acceptanceKey);
      // Responses can arrive out of order across activations/surfaces. An
      // accepted revision at or below the per-record watermark is stale: do
      // not clear text or regress the authoritative baseline from it.
      if (previous !== undefined && acceptedRevision <= previous) return false;
      acceptedRevisions.set(acceptanceKey, acceptedRevision);
    }
    const current = values.get(key);
    if (current === undefined) {
      // Keep authority for a later mounted consumer even with no draft text.
      baselines.set(key, committed);
      return true;
    }
    if (current === committed) {
      values.delete(key);
      metaKeys.delete(key);
      baselines.set(key, committed);
      bump(key);
      emit();
      return true;
    }
    const unchanged =
      version === undefined
        ? current === submitted
        : DraftStore.getVersion(key) === version;
    if (unchanged) {
      values.delete(key);
      metaKeys.delete(key);
      baselines.set(key, committed);
      bump(key);
      emit();
      return true;
    }
    baselines.set(key, committed);
    metaKeys.delete(key);
    emit();
    return false;
  },
  /** One editable field differs from its authoritative baseline. */
  isDirty(key: string): boolean {
    if (metaKeys.has(key)) return false;
    const value = values.get(key);
    if (value === undefined) return false;
    const baseline = baselines.get(key);
    return baseline === undefined || value !== baseline;
  },
  /** Any editable text differs from its current committed baseline. */
  hasUnsaved(): boolean {
    for (const [key, value] of values) {
      if (metaKeys.has(key)) continue;
      const baseline = baselines.get(key);
      if (baseline === undefined || value !== baseline) return true;
    }
    return false;
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Test isolation only; production code clears individual draft keys. */
  clearAll(): void {
    values.clear();
    baselines.clear();
    metaKeys.clear();
    versions.clear();
    acceptedRevisions.clear();
    emit();
  },
};

export function useDraft(
  key: string | null,
  initial = "",
): readonly [string, (value: string) => void, () => void] {
  const value = useSyncExternalStore(
    DraftStore.subscribe,
    () => (key ? (values.get(key) ?? initial) : initial),
    () => initial,
  );
  const setValue = useCallback(
    (next: string) => {
      if (key) DraftStore.setInput(key, next, initial);
    },
    [key, initial],
  );
  const clear = useCallback(() => {
    if (key) DraftStore.clear(key);
  }, [key]);
  return [value, setValue, clear] as const;
}
