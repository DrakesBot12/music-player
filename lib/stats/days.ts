// Что играло по дням: для календаря в «Истории» и блока «В этот день» на главной.
import type { StatEvent } from "./events";
import { wall } from "./year";

export const DAY_MS = 86_400_000;

export interface DayTrack {
  id: string;
  title: string;
  artist: string;
  sec: number;
  times: number;
}
export interface Day {
  /** Номер дня «на стене»: по часам того места, где слушали */
  n: number;
  sec: number;
  /** По порядку, как включали; повторы — один раз */
  tracks: DayTrack[];
  /** Главный трек дня — его обложка в календаре */
  top: DayTrack;
}

/** Пролистнутое за пару секунд в день не попадает */
const MIN_SEC = 10;

export function daysOf(events: StatEvent[]): Map<number, Day> {
  const days = new Map<number, Map<string, DayTrack>>();
  for (const e of events) {
    // last — то, что Лира помнила до статистики: день известен, а сколько играло — нет
    if (e.e !== "last" && !(e.e === "play" && e.sec >= MIN_SEC)) continue;
    const n = Math.floor(+wall(e) / DAY_MS);
    const day = days.get(n) ?? new Map<string, DayTrack>();
    days.set(n, day);
    const t = day.get(e.track) ?? { id: e.track, title: e.title, artist: e.artist, sec: 0, times: 0 };
    day.set(e.track, { ...t, title: e.title, artist: e.artist, sec: t.sec + (e.e === "play" ? e.sec : 0), times: t.times + 1 });
  }
  return new Map(
    [...days].map(([n, m]) => {
      const tracks = [...m.values()];
      return [n, { n, tracks, sec: tracks.reduce((a, t) => a + t.sec, 0), top: tracks.reduce((a, t) => (t.sec > a.sec ? t : a)) }];
    }),
  );
}

export const dayNumber = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m, d) / DAY_MS);
export const today = (now = new Date()) => dayNumber(now.getFullYear(), now.getMonth(), now.getDate());
/** «2026-12-13» — для адреса страницы */
export const dayKey = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const dayFromKey = (k: string | null) => {
  const at = k && /^\d{4}-\d{2}-\d{2}$/.test(k) ? Date.parse(`${k}T00:00:00Z`) : NaN;
  return Number.isNaN(at) ? null : at / DAY_MS;
};

/** Неделю, месяц и годы назад — то же число; 31-го числа в коротком месяце просто нет. */
export function memoryDays(now = new Date()): { label: string; n: number }[] {
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const out = [{ label: "Неделю назад", n: today(now) - 7 }];
  const same = (yy: number, mm: number, label: string) => {
    if (new Date(Date.UTC(yy, mm, d)).getUTCDate() === d) out.push({ label, n: dayNumber(yy, mm, d) });
  };
  same(y, m - 1, "Месяц назад");
  ["Год назад", "Два года назад", "Три года назад"].forEach((label, i) => same(y - 1 - i, m, label));
  return out;
}
