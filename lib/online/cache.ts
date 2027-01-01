const CACHE_KEY = "lira:online-cache:v1";
const CACHE_LIMIT = 40;

type Entry = { at: number; value: unknown };
type Cache = Record<string, Entry>;

function read(): Cache {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(([, entry]) => {
        const value = entry as Partial<Entry> | null;
        return !!value && typeof value.at === "number" && "value" in value;
      }),
    ) as Cache;
  } catch (error) {
    console.warn("Кэш интернет-поиска не прочитан", error);
    return {};
  }
}

export function getOnlineCache<T>(key: string, maxAge: number): T | null {
  const entry = read()[key];
  if (!entry || Date.now() - entry.at > maxAge) return null;
  return entry.value as T;
}

export function setOnlineCache<T>(key: string, value: T): void {
  try {
    const cache = read();
    cache[key] = { at: Date.now(), value };
    const sorted = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_LIMIT);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(sorted)));
  } catch (error) {
    console.warn("Кэш интернет-поиска не сохранён", error);
  }
}
