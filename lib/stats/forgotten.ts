// «Давно не включали»: любимые треки, которые уже месяц не звучали. Три штуки, каждый понедельник — новые.
import type { StatEvent } from "./events";
import type { LibraryData, Track } from "../types";
import { DAY_MS, today } from "./days";
import { counts } from "./year";

const QUIET = 30 * DAY_MS;
/** Столько прослушиваний — и трек любимый даже без лайка */
const MANY = 5;

/** Неделя с понедельника */
const weekOf = (now: Date) => Math.floor((today(now) - 4) / 7);

function dice(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}

export interface ForgottenTrack {
  track: Track;
  /** Сколько дней не играл; null — за всё время статистики ни разу */
  days: number | null;
}

export function forgotten(tracks: Track[], data: Pick<LibraryData, "liked" | "history">, events: StatEvent[], now = new Date()): ForgottenTrack[] {
  const at = +now;
  const liked = new Set(data.liked);
  const plays = new Map<string, number>();
  const last = new Map(data.history.map((h) => [h.id, h.at]));
  for (const e of events) {
    if (e.e !== "last" && !(e.e === "play" && e.sec >= 10)) continue;
    if (e.e === "play" && counts(e)) plays.set(e.track, (plays.get(e.track) ?? 0) + 1);
    last.set(e.track, Math.max(last.get(e.track) ?? 0, e.at));
  }
  // записей о треке нет: если журнал ведётся больше месяца, значит, он и правда не играл
  const began = events.find((e) => e.e !== "last")?.at ?? at;
  const week = weekOf(now);
  return tracks
    .filter((t) => (liked.has(t.id) || (plays.get(t.id) ?? 0) >= MANY) && t.addedAt < at - QUIET && (last.get(t.id) ?? began) < at - QUIET)
    .map((track) => ({ track, key: dice(`${week}:${track.id}`) }))
    .sort((a, b) => a.key - b.key)
    .slice(0, 3)
    .map(({ track }) => ({ track, days: last.has(track.id) ? Math.floor((at - last.get(track.id)!) / DAY_MS) : null }));
}
