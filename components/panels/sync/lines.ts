// Строки редактора синхронизации: разбор времени, слова и сборка готового текста.
import type { LyricLine, LyricWord } from "@/lib/types";
import { recomputeEnds, splitWords } from "@/lib/lyrics/lrc";

/** Строка редактора: время -1 — ещё не расставлено. */
export type EdLine = { time: number; text: string; words?: EdWord[] };
export type EdWord = { text: string; time: number };

export const REACTION = 0.12; // поправка на реакцию при нажатии, сек

/** «м:сс.сс» или просто секунды. Пустое и мусор — null (аудит C-05). */
export function parseTimeInput(v: string): number | null {
  const s = v.trim();
  const m = s.match(/^(\d{1,3}):(\d{1,2}(?:[.,]\d{1,3})?)$/);
  if (m) {
    const sec = Number(m[2].replace(",", "."));
    return sec < 60 ? Number(m[1]) * 60 + sec : null;
  }
  if (!/^\d{1,5}(?:[.,]\d{1,3})?$/.test(s)) return null;
  return Number(s.replace(",", "."));
}

export function wordsOf(l: EdLine): EdWord[] {
  return l.words ?? splitWords(l.text).map((w) => ({ text: w, time: -1 }));
}

/** Заполнить пропущенные тайминги слов равномерно между известными точками. */
function fillWords(ws: EdWord[], start: number, end: number): LyricWord[] {
  const out = ws.map((w) => ({ ...w }));
  if (out.length && out[0].time < 0) out[0].time = start;
  for (let i = 0; i < out.length; i++) {
    if (out[i].time >= 0) continue;
    let j = i;
    while (j < out.length && out[j].time < 0) j++;
    const a = out[i - 1].time;
    const b = j < out.length ? out[j].time : Math.min(end, a + (j - i + 1) * 0.45);
    for (let k = i; k < j; k++) out[k].time = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    i = j - 1;
  }
  return out.map((w, i) => ({ text: w.text, time: w.time, end: out[i + 1]?.time ?? end }));
}

/** Сдвинуть всё, у чего есть время */
export const shifted = (l: EdLine, by: number): EdLine => ({
  ...l,
  time: l.time >= 0 ? Math.max(0, l.time + by) : l.time,
  words: l.words?.map((w) => ({ ...w, time: w.time >= 0 ? Math.max(0, w.time + by) : w.time })),
});

/** Готовый текст: только строки со временем, по порядку */
export function toLyricLines(lines: EdLine[], duration: number, wordMode: boolean): LyricLine[] {
  const timed = lines.filter((l) => l.time >= 0).sort((a, b) => a.time - b.time);
  const out = timed.map((l, i) => {
    const end = timed[i + 1]?.time ?? Math.max(duration, l.time + 5);
    const line: LyricLine = { time: l.time, end, text: l.text };
    if (wordMode || l.words?.some((w) => w.time >= 0)) {
      const ws = wordsOf(l);
      if (ws.some((w) => w.time >= 0)) line.words = fillWords(ws, l.time, end);
    }
    return line;
  });
  return recomputeEnds(out, duration);
}
