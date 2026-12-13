// Сопоставление списка «Исполнитель — Название» с треками библиотеки (для импорта плейлиста из ЯМ).
import type { Track } from "../types";

export function norm(s: string) {
  // длину режем: на строке из тысяч «(» без пары перебор рос как квадрат (аудит A-01)
  return String(s)
    .slice(0, 300)
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\b(feat|ft)\.?\s.*$/i, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export interface ParsedItem {
  artist: string;
  title: string;
}

/** Разобрать вставленный текст: по строке на трек, «Исполнитель — Название». */
export function parseList(text: string): ParsedItem[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: "", title: l };
    });
}

/** Нормализованные названия библиотеки — считаются один раз на список треков (аудит D-03). */
const normCache = new WeakMap<Track[], { tr: Track; ta: string; tt: string }[]>();
function normalized(tracks: Track[]) {
  let idx = normCache.get(tracks);
  if (!idx) {
    idx = tracks.map((tr) => ({ tr, ta: norm(tr.artist), tt: norm(tr.title) }));
    normCache.set(tracks, idx);
  }
  return idx;
}

export function matchTrack(item: ParsedItem, tracks: Track[]): Track | null {
  const a = norm(item.artist);
  const t = norm(item.title);
  let best: Track | null = null;
  let bestScore = 0;
  for (const { tr, ta, tt } of normalized(tracks)) {
    let score = 0;
    // прямой и обратный порядок «название — исполнитель»
    // (пустая строка «входит» в любую — такие названия и исполнителей не сравниваем)
    if (t && tt) {
      if (tt === t) score += 2;
      else if (tt.includes(t) || t.includes(tt)) score += 1;
    }
    if (a && ta && (ta.includes(a) || a.includes(ta.split(" ")[0]))) score += 1.5;
    if (!a) score += 0.5;
    if (a && t && tt === a && ta.includes(t)) score = Math.max(score, 3);
    if (score > bestScore) {
      bestScore = score;
      best = tr;
    }
  }
  return bestScore >= 2.5 || (bestScore >= 2 && !a) ? best : null;
}
