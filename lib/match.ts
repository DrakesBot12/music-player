// Сопоставление списка «Исполнитель — Название» с треками библиотеки (для импорта плейлиста из ЯМ).
import type { Track } from "./types";

export function norm(s: string) {
  return s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\(.*?\)|\[.*?\]/g, " ")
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

export function matchTrack(item: ParsedItem, tracks: Track[]): Track | null {
  const a = norm(item.artist);
  const t = norm(item.title);
  let best: Track | null = null;
  let bestScore = 0;
  for (const tr of tracks) {
    const ta = norm(tr.artist);
    const tt = norm(tr.title);
    let score = 0;
    // прямой и обратный порядок «название — исполнитель»
    if (tt === t) score += 2;
    else if (tt.includes(t) || t.includes(tt)) score += 1;
    if (a && (ta.includes(a) || a.includes(ta.split(" ")[0] ?? ""))) score += 1.5;
    if (!a) score += 0.5;
    if (norm(tr.title) === a && ta.includes(t)) score = Math.max(score, 3);
    if (score > bestScore) {
      bestScore = score;
      best = tr;
    }
  }
  return bestScore >= 2.5 || (bestScore >= 2 && !a) ? best : null;
}
