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

export async function searchLrclib(title: string, artist: string, query?: string): Promise<LrclibResult[]> {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  else {
    params.set("track_name", title);
    if (artist) params.set("artist_name", artist);
  }
  const res = await fetch(`https://lrclib.net/api/search?${params}`);
  if (!res.ok) throw new Error(`lrclib: ${res.status}`);
  return (await res.json()) as LrclibResult[];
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

/** Автопоиск: берём лучший синхронизированный вариант, если длительность совпадает (±4 с). */
export async function autoFindLyrics(title: string, artist: string, duration?: number): Promise<string | null> {
  try {
    const list = rankResults(await searchLrclib(title, artist), duration);
    const best = list.find((r) => r.syncedLyrics && (!duration || !r.duration || Math.abs(r.duration - duration) <= 4));
    return best?.syncedLyrics ?? null;
  } catch {
    return null;
  }
}
