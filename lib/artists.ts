import type { Track } from "./types";

/**
 * Разобрать строку исполнителей трека на отдельные имена:
 * «Дора, Мэйби Бэйби», «A & B», «A feat. B», «A ft B», «A x B» → ["Дора", "Мэйби Бэйби"].
 */
export function splitArtists(artist: string | undefined): string[] {
  if (!artist) return [];
  // Сначала схлопываем пробелы и режем длину: у прежней регулярки с \s* и \s+ подряд перебор
  // рос как куб длины — строка из тысяч пробелов вешала вкладку (аудит A-01).
  const parts = String(artist)
    .replace(/\s+/g, " ")
    .slice(0, 300)
    .split(/ ?(?:[,;&]| (?:feat\.?|ft\.?|x|×) ) ?/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  return parts.filter((p) => {
    const k = artistKey(p);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Ключ для сравнения имён: без регистра и лишних пробелов, ё = е. */
export function artistKey(name: string): string {
  return name.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

/** Треки исполнителя (он может быть в списке исполнителей трека не первым). */
export function tracksOfArtist(tracks: Track[], name: string): Track[] {
  const k = artistKey(name);
  return tracks.filter((t) => splitArtists(t.artist).some((a) => artistKey(a) === k));
}

export const artistHref = (name: string) => `/artist/?name=${encodeURIComponent(name)}`;
