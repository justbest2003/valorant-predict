interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  expiresAt: number;
}

const globalForCache = globalThis as unknown as {
  __valorantApiCache?: Map<string, CacheEntry<unknown>>;
};

const store =
  globalForCache.__valorantApiCache ?? new Map<string, CacheEntry<unknown>>();

if (!globalForCache.__valorantApiCache) {
  globalForCache.__valorantApiCache = store;
}

export function getCached<T>(
  key: string
): { value: T; fetchedAt: number; expiresAt: number } | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry as CacheEntry<T>;
}

export function setCached<T>(
  key: string,
  value: T,
  ttlMs: number
): { value: T; fetchedAt: number; expiresAt: number } {
  const now = Date.now();
  const entry: CacheEntry<T> = {
    value,
    fetchedAt: now,
    expiresAt: now + ttlMs,
  };
  store.set(key, entry);
  return entry;
}

export function getAllCachedByPrefix<T>(
  prefix: string
): Array<{ key: string; value: T; fetchedAt: number }> {
  const now = Date.now();
  const results: Array<{ key: string; value: T; fetchedAt: number }> = [];
  for (const [key, entry] of store.entries()) {
    if (!key.startsWith(prefix)) continue;
    if (now > entry.expiresAt) {
      store.delete(key);
      continue;
    }
    results.push({
      key,
      value: entry.value as T,
      fetchedAt: entry.fetchedAt,
    });
  }
  return results;
}
