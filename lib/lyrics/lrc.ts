// Разбор и запись LRC. Поддерживается Enhanced LRC с пословными метками:
//   [00:12.34]<00:12.34>Слово <00:12.80>второе <00:13.40>третье
import type { LyricLine, LyricWord, Lyrics } from "../types";

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
const META_TAG = /^\[([a-zA-Z#]+):(.*)\]\s*$/;

function toSec(m: string, s: string, frac?: string) {
  let f = 0;
  if (frac) f = Number(frac) / Math.pow(10, frac.length);
  return Number(m) * 60 + Number(s) + f;
}

export function formatTime(t: number, withFrac = true) {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const two = (n: number) => String(n).padStart(2, "0");
  if (!withFrac) return `${Math.floor(t / 60)}:${two(Math.floor(t % 60))}`;
  // сначала округляем, потом делим на минуты — иначе 59,996 превращается в «00:60.00»
  const cs = Math.round(t * 100);
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor((cs % 6000) / 100))}.${two(cs % 100)}`;
}

export function parseLRC(src: string, duration = 0): Lyrics {
  const meta: Record<string, string> = {};
  const raw: { time: number; text: string; words?: LyricWord[] }[] = [];
  let hasWordTiming = false;

  for (const rawLine of src.replace(/\r/g, "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const times: number[] = [];
    TIME_TAG.lastIndex = 0;
    let m: RegExpExecArray | null;
    let lastIdx = 0;
    while ((m = TIME_TAG.exec(line)) && m.index === lastIdx) {
      times.push(toSec(m[1], m[2], m[3]));
      lastIdx = TIME_TAG.lastIndex;
    }
    if (!times.length) {
      const mm = META_TAG.exec(line);
      if (mm) meta[mm[1].toLowerCase()] = mm[2].trim();
      continue;
    }
    const body = line.slice(lastIdx);
    const words = parseWords(body, Math.min(...times));
    if (words) hasWordTiming = true;
    const text = body.replace(WORD_TAG, "").replace(/\s+/g, " ").trim();
    for (const t of times) raw.push({ time: t, text, words: words?.map((w) => ({ ...w })) });
  }

  raw.sort((a, b) => a.time - b.time);
  const ms = parseFloat(meta.offset ?? "");
  const offset = Number.isFinite(ms) ? ms / 1000 : 0; // мусор в [offset:] — без сдвига
  // раньше нуля времени нет: отрицательное в редакторе значит «ещё не расставлено»
  const shift = (t: number) => Math.max(0, t - offset);
  const lines: LyricLine[] = raw.map((r, i) => {
    const next = raw[i + 1]?.time ?? Math.max(duration, r.time + 5);
    const line: LyricLine = { time: shift(r.time), end: shift(next), text: r.text };
    if (r.words?.length) {
      line.words = r.words.map((w, j) => ({
        text: w.text,
        time: shift(w.time),
        end: shift(r.words![j + 1]?.time ?? next),
      }));
    }
    return line;
  });
  return { lines, hasWordTiming, meta };
}

function parseWords(body: string, lineTime: number): LyricWord[] | undefined {
  WORD_TAG.lastIndex = 0;
  const marks: { at: number; len: number; time: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = WORD_TAG.exec(body))) marks.push({ at: m.index, len: m[0].length, time: toSec(m[1], m[2], m[3]) });
  if (!marks.length) return undefined;
  const words: LyricWord[] = [];
  // слова до первой метки поются с начала строки
  const lead = body.slice(0, marks[0].at);
  if (lead.trim()) words.push({ text: lead.replace(/\s+/g, " ").trimStart(), time: Math.min(lineTime, marks[0].time), end: 0 });
  for (let i = 0; i < marks.length; i++) {
    const start = marks[i].at + marks[i].len;
    const stop = marks[i + 1]?.at ?? body.length;
    const text = body.slice(start, stop);
    if (!text.trim()) continue;
    words.push({ text: text.replace(/\s+/g, " "), time: marks[i].time, end: 0 });
  }
  return words.length ? words : undefined;
}

/** Текст без таймингов → строки без времени (для расстановки в редакторе). */
export function plainToLines(text: string): LyricLine[] {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((t) => t.replace(TIME_TAG, "").trim())
    .filter(Boolean)
    .map((t) => ({ time: -1, end: -1, text: t }));
}

/** Разбить строку на слова (для пословного режима). CJK — по символам. */
export function splitWords(text: string): string[] {
  if (/[぀-ヿ㐀-鿿가-힯]/.test(text) && !/\s/.test(text.trim())) {
    return Array.from(text.trim());
  }
  const parts = text.trim().split(/(\s+)/);
  const out: string[] = [];
  for (const p of parts) {
    if (!p) continue;
    if (/^\s+$/.test(p)) {
      if (out.length) out[out.length - 1] += " ";
    } else out.push(p);
  }
  return out;
}

export function serializeLRC(lyrics: Pick<Lyrics, "lines" | "meta">, withWords: boolean): string {
  const head = Object.entries(lyrics.meta)
    .filter(([k]) => k !== "offset")
    .map(([k, v]) => `[${k}:${v}]`);
  const body = lyrics.lines
    .filter((l) => l.time >= 0)
    .map((l) => {
      let text = l.text;
      if (withWords && l.words?.length) {
        text = l.words.map((w) => `<${formatTime(w.time)}>${w.text}`).join("");
      }
      return `[${formatTime(l.time)}]${text}`;
    });
  return [...head, ...body].join("\n") + "\n";
}

/** Найти активную строку бинарным поиском. -1 — до первой строки. */
export function findLineIndex(lines: LyricLine[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Пересчитать концы строк/слов после правки таймингов. */
export function recomputeEnds(lines: LyricLine[], duration: number): LyricLine[] {
  const sorted = [...lines].sort((a, b) => a.time - b.time);
  return sorted.map((l, i) => {
    const next = sorted[i + 1]?.time ?? Math.max(duration, l.time + 5);
    const words = l.words?.map((w, j, arr) => ({ ...w, end: arr[j + 1]?.time ?? next }));
    return { ...l, end: next, words };
  });
}
