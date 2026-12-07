import { useCallback, useSyncExternalStore } from "react";

/**
 * Ephemeral per-tab draft store. It intentionally never touches localStorage,
 * sessionStorage or a server: drafts disappear when the page is reloaded.
 */
const values = new Map<string, string>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export const DraftStore = {
  get(key: string): string | undefined {
    return values.get(key);
  },
  set(key: string, value: string): void {
    if (values.get(key) === value) return;
    values.set(key, value);
    emit();
  },
  clear(key: string): void {
    if (!values.delete(key)) return;
    emit();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Test isolation only; production code clears individual draft keys. */
  clearAll(): void {
    values.clear();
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
      if (key) DraftStore.set(key, next);
    },
    [key],
  );
  const clear = useCallback(() => {
    if (key) DraftStore.clear(key);
  }, [key]);
  return [value, setValue, clear] as const;
}
