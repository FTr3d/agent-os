/**
 * Read–modify–write chains keyed by backing-store root. Store.atomic keeps
 * each JSON write whole; only this registry serializes whole read-modify-write
 * sequences — and it is shared module-level state on purpose: separate maps per
 * module let a route creation interleave with a credential deletion that uses
 * the same store root (a review-reproduced dangling-route race). Credentials
 * and Routes (and every later store keyed by the same root) must resolve
 * mutations through this one registry.
 */
const chains = new Map<string, Promise<unknown>>();

export const withLock = <T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> => {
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
