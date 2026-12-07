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
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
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
    values.set(key, value);
    if (baseline !== undefined) {
      baselines.set(key, baseline);
      metaKeys.delete(key);
    }
    emit();
  },
  /** UI resume state such as form mode or selected entity. Never dirty. */
  setMeta(key: string, value: string): void {
    if (values.get(key) === value && metaKeys.has(key)) return;
    values.set(key, value);
    baselines.delete(key);
    metaKeys.add(key);
    emit();
  },
  clear(key: string): void {
    const hadValue = values.delete(key);
    const hadBaseline = baselines.delete(key);
    const wasMeta = metaKeys.delete(key);
    if (!hadValue && !hadBaseline && !wasMeta) return;
    emit();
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
      if (key) DraftStore.set(key, next, initial);
    },
    [key, initial],
  );
  const clear = useCallback(() => {
    if (key) DraftStore.clear(key);
  }, [key]);
  return [value, setValue, clear] as const;
}
