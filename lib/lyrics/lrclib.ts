// lrclib.net — бесплатная база текстов с привязкой ко времени.
export interface LrclibResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

/** Дольше не ждём: база иногда «висит» */
const TIMEOUT = 12000;

export async function searchLrclib(title: string, artist: string, query?: string, signal?: AbortSignal): Promise<LrclibResult[]> {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  else {
    params.set("track_name", title);
    if (artist) params.set("artist_name", artist);
  }
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const timer = setTimeout(stop, TIMEOUT);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);
  try {
    const res = await fetch(`https://lrclib.net/api/search?${params}`, { signal: ctl.signal });
    if (!res.ok) throw new Error(`lrclib: ${res.status}`);
    const list: unknown = await res.json();
    return Array.isArray(list) ? (list as LrclibResult[]) : [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

/** Отсортировать: сначала с синхронизацией и близкой длительностью. */
export function rankResults(list: LrclibResult[], duration?: number) {
  return [...list].sort((a, b) => {
    const sa = a.syncedLyrics ? 0 : 1;
    const sb = b.syncedLyrics ? 0 : 1;
    if (sa !== sb) return sa - sb;
    if (!duration) return 0;
    return Math.abs((a.duration ?? 0) - duration) - Math.abs((b.duration ?? 0) - duration);
  });
}

/**
 * Автопоиск: берём лучший синхронизированный вариант, только если длительность известна и совпадает
 * (±4 с) — иначе молча записали бы текст другой песни; такие варианты видны в «Найти текст».
 * null — «искали, не нашли». Сетевая ошибка пробрасывается (аудит C-06):
 * тогда трек не помечается как «уже искали» и попробует снова в следующий раз.
 */
export async function autoFindLyrics(title: string, artist: string, duration: number, signal?: AbortSignal): Promise<string | null> {
  const list = rankResults(await searchLrclib(title, artist, undefined, signal), duration);
  const best = list.find((r) => r.syncedLyrics && r.duration && Math.abs(r.duration - duration) <= 4);
  return best?.syncedLyrics ?? null;
}
