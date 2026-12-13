// «Итоги года»: из сырых событий журнала (lib/stats/base.ts) — месяцы, а из месяцев — год и среднее.
import type { Track } from "../types";
import type { PlayEvent, StatEvent } from "./events";
import { artistKey, splitArtists } from "../artists";
import { plural } from "../plural";

/** Первый год, который считали целиком */
const FIRST_YEAR = 2027;

/** Какие итоги показывать сейчас: с 15 декабря до конца января, иначе null. */
export function yearOnShow(now = new Date()): number | null {
  const y = now.getFullYear();
  const year = now.getMonth() === 11 && now.getDate() >= 15 ? y : now.getMonth() === 0 ? y - 1 : 0;
  return year >= FIRST_YEAR ? year : null;
}

/** В декабре какого года итоги появятся в следующий раз (или уже идут). */
export const nextYearShow = (now = new Date()) => Math.max(FIRST_YEAR, yearOnShow(now) ?? now.getFullYear());

/** С какой секунды это прослушивание, а не «пролистнул» */
const COUNTS_FROM = 30;

export interface TopTrack {
  id: string;
  title: string;
  artist: string;
  plays: number;
  sec: number;
}
export interface TopArtist {
  name: string;
  plays: number;
  sec: number;
  /** самый частый трек — его обложка вместо портрета */
  track: string;
}
/** Итог отрезка времени: месяца или года */
export interface Period {
  sec: number;
  plays: number;
  added: number;
  tracks: TopTrack[];
  artists: TopArtist[];
}
export interface YearStats extends Period {
  year: number;
  months: Period[];
  /** С чего начался год: первый трек, который слушали, а не пролистнули. at — «на стене», как у day */
  first: { id: string; title: string; artist: string; at: number };
  /** Первый и последний месяцы, за которые есть данные (0–11): среднее — по ним и всем между ними */
  span: [number, number];
  avgSec: number;
  avgPlays: number;
  /** Самый музыкальный месяц, 0–11 */
  best: number;
  /** Час суток, вокруг которого музыки больше всего */
  hour: number;
  /** День недели, 0 — воскресенье */
  weekday: number;
  day: { at: number; sec: number };
  /** Дней подряд с музыкой */
  streak: number;
  /** Доля дослушанных до конца, 0–1 */
  finished: number;
  /** Сколько раз один трек сыграл за один день */
  loop: { title: string; artist: string; plays: number; at: number } | null;
}

const DAY = 86_400_000;
/** Время события «на стене»: часы того места, где слушали (читать через getUTC…) */
export const wall = (e: StatEvent) => new Date(e.at + e.tz * 60_000);

export const counts = (p: PlayEvent) => p.sec >= COUNTS_FROM || (p.dur > 0 && p.dur < COUNTS_FROM * 1.2 && p.sec >= p.dur * 0.8);

/** Закрыли Лиру посреди трека и продолжили потом — это одно прослушивание, а не два. */
export function joinResumed(events: StatEvent[]): PlayEvent[] {
  const out: PlayEvent[] = [];
  for (const e of events) {
    if (e.e !== "play") continue;
    const last = out.at(-1);
    if (last && e.how === "resume" && last.track === e.track && last.end !== "done" && last.end !== "skip")
      out[out.length - 1] = { ...last, sec: last.sec + e.sec, pos: e.pos, end: e.end };
    else out.push(e);
  }
  return out;
}

function period(plays: PlayEvent[], added: number): Period {
  const tracks = new Map<string, TopTrack>();
  const artists = new Map<string, TopArtist & { best: number }>();
  let sec = 0;
  let n = 0;
  for (const p of plays) {
    sec += p.sec;
    const one = counts(p) ? 1 : 0;
    n += one;
    const t = tracks.get(p.track) ?? { id: p.track, title: p.title, artist: p.artist, plays: 0, sec: 0 };
    // название — последнее: трек могли переименовать
    tracks.set(p.track, { ...t, title: p.title, artist: p.artist, plays: t.plays + one, sec: t.sec + p.sec });
  }
  const by = (a: { plays: number; sec: number }, b: { plays: number; sec: number }) => b.plays - a.plays || b.sec - a.sec;
  for (const t of tracks.values())
    for (const name of splitArtists(t.artist)) {
      const k = artistKey(name);
      const a = artists.get(k) ?? { name, plays: 0, sec: 0, track: t.id, best: -1 };
      a.plays += t.plays;
      a.sec += t.sec;
      if (t.sec > a.best) {
        a.best = t.sec;
        a.track = t.id;
      }
      artists.set(k, a);
    }
  return {
    sec,
    plays: n,
    added,
    tracks: [...tracks.values()].filter((t) => t.plays).sort(by),
    artists: [...artists.values()].filter((a) => a.plays).sort(by),
  };
}

const maxAt = (xs: number[]) => xs.reduce((best, x, i) => (x > xs[best] ? i : best), 0);

export function summarize(events: StatEvent[], year: number): YearStats | null {
  const own = events.filter((e) => wall(e).getUTCFullYear() === year);
  const plays = joinResumed(own);
  if (!plays.some(counts)) return null;
  const month = (e: StatEvent) => wall(e).getUTCMonth();
  const addedIn = Array<number>(12).fill(0);
  for (const e of own) if (e.e === "add") addedIn[month(e)]++;
  const months = addedIn.map((added, m) => period(plays.filter((p) => month(p) === m), added));
  const heard = months.flatMap((m, i) => (m.plays ? [i] : []));
  const span: [number, number] = [heard[0], heard.at(-1)!];
  const len = span[1] - span[0] + 1;

  const hours = Array<number>(24).fill(0);
  const weekdays = Array<number>(7).fill(0);
  const days = new Map<number, number>();
  const loops = new Map<string, { title: string; artist: string; plays: number; at: number }>();
  for (const p of plays) {
    const w = wall(p);
    hours[w.getUTCHours()] += p.sec;
    weekdays[w.getUTCDay()] += p.sec;
    const d = Math.floor(+w / DAY);
    days.set(d, (days.get(d) ?? 0) + p.sec);
    if (!counts(p)) continue;
    const k = `${d}|${p.track}`;
    const l = loops.get(k) ?? { title: p.title, artist: p.artist, plays: 0, at: d * DAY };
    l.plays++;
    loops.set(k, l);
  }
  let streak = 0;
  let run = 0;
  let prev = NaN;
  for (const d of [...days.keys()].sort((a, b) => a - b)) {
    run = d === prev + 1 ? run + 1 : 1;
    prev = d;
    streak = Math.max(streak, run);
  }
  const top = [...days].reduce((a, b) => (b[1] > a[1] ? b : a));
  const opener = plays.filter(counts).reduce((a, b) => (b.at < a.at ? b : a));
  const ended = plays.filter((p) => p.end === "done" || p.end === "skip");
  const loop = [...loops.values()].reduce((a, b) => (b.plays > a.plays ? b : a));
  const total = period(plays, addedIn.reduce((a, b) => a + b, 0));
  return {
    ...total,
    year,
    months,
    first: { id: opener.track, title: opener.title, artist: opener.artist, at: +wall(opener) },
    span,
    avgSec: total.sec / len,
    avgPlays: total.plays / len,
    best: maxAt(months.map((m) => m.sec)),
    // три часа подряд: один час решает случай
    hour: maxAt(hours.map((_, i) => hours[(i + 23) % 24] + hours[i] + hours[(i + 1) % 24])),
    weekday: maxAt(weekdays),
    day: { at: top[0] * DAY, sec: top[1] },
    streak,
    finished: ended.length ? ended.filter((p) => p.end === "done").length / ended.length : 0,
    loop: loop.plays > 1 ? loop : null,
  };
}

// ── слова ─────────────────────────────────────────────────────────

export const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
export const MONTHS_IN = ["январе", "феврале", "марте", "апреле", "мае", "июне", "июле", "августе", "сентябре", "октябре", "ноябре", "декабре"];
export const WEEKDAYS_ON = ["по воскресеньям", "по понедельникам", "по вторникам", "по средам", "по четвергам", "по пятницам", "по субботам"];
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const partOfDay = (h: number) => (h < 5 ? "ночью" : h < 12 ? "утром" : h < 18 ? "днём" : h < 23 ? "вечером" : "ночью");

const num = (n: number) => Math.round(n).toLocaleString("ru");
export const formatTime = (sec: number) => {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} мин`;
  if (m < 600) return m % 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m / 60} ч`;
  return `${num(m / 60)} ч`;
};
export const nPlays = (n: number) => `${num(n)} ${plural(Math.round(n), "прослушивание", "прослушивания", "прослушиваний")}`;
export const nTimes = (n: number) => `${num(n)} ${plural(Math.round(n), "раз", "раза", "раз")}`;
/** «1 января в 00:04» */
export const formatMoment = (at: number) =>
  `${formatDay(at)} в ${new Date(at).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" })}`;
export const formatDay = (at: number) => new Date(at).toLocaleDateString("ru", { day: "numeric", month: "long", timeZone: "UTC" });

// ── пример ────────────────────────────────────────────────────────

/** Выдуманный год на треках из библиотеки — посмотреть на итоги до декабря (/year/?demo). */
export function demoEvents(tracks: Track[], year: number): StatEvent[] {
  if (!tracks.length) return [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const pool = [...tracks].sort(() => rnd() - 0.5);
  const mood = [0.7, 0.5, 0.8, 0.6, 0.9, 1.2, 1.5, 1.3, 0.8, 0.9, 1, 1.1];
  const out: StatEvent[] = [];
  const base = { lib: "demo", tz: 0, dev: "pc" as const };
  for (let at = Date.UTC(year, 0, 1); at < Date.UTC(year + 1, 0, 1); at += DAY) {
    const m = new Date(at).getUTCMonth();
    const n = rnd() < 0.12 ? 0 : Math.round(rnd() * 16 * mood[m]);
    let t = at + (rnd() < 0.3 ? 8 + rnd() * 5 : 17 + rnd() * 4) * 3_600_000;
    for (let i = 0; i < n; i++) {
      // любимых слушают чаще, а любимые с месяцами меняются
      const tr = pool[(Math.floor(rnd() ** 3 * pool.length) + Math.floor(m / 4)) % pool.length];
      const dur = tr.duration || 180;
      const done = rnd() < 0.78;
      const sec = done ? dur : dur * rnd() * 0.5;
      out.push({ ...base, id: `${t}`, at: t, e: "play", track: tr.id, title: tr.title, artist: tr.artist, how: "auto", sec, dur, from: 0, pos: sec, end: done ? "done" : "skip" });
      t += sec * 1000 + 2000;
    }
    if (rnd() < 0.2) out.push({ ...base, id: `a${at}`, at: at + DAY / 2, e: "add", track: pool[0].id, title: pool[0].title, artist: pool[0].artist });
  }
  return out;
}
