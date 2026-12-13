// «Путь трека»: что с ним было с тех пор, как он появился в библиотеке.
import type { StatEvent } from "./events";
import { DAY_MS } from "./days";
import { counts, joinResumed, wall } from "./year";

type Best = { n: number; times: number; sec: number };
export interface TrackPathData {
  plays: number;
  sec: number;
  /** Моменты «на стене»: по часам того места, где слушали */
  first: number | null;
  last: number | null;
  liked: number | null;
  /** День, когда играл больше всего; times — сколько раз */
  best: Best | null;
  /** Плейлисты, куда его добавляли */
  lists: { at: number; name: string }[];
  /** С какого дня Лира считает прослушивания в этой библиотеке */
  since: number | null;
}

export function pathOf(events: StatEvent[], id: string): TrackPathData {
  const all = joinResumed(events);
  const plays = all.filter((p) => p.track === id && counts(p));
  const days = new Map<number, Best>();
  for (const p of plays) {
    const n = Math.floor(+wall(p) / DAY_MS);
    const d = days.get(n) ?? { n, times: 0, sec: 0 };
    days.set(n, { n, times: d.times + 1, sec: d.sec + p.sec });
  }
  const before = events.findLast((e) => e.e === "last" && e.track === id);
  const liked = events.findLast((e) => (e.e === "like" || e.e === "unlike") && e.track === id);
  const last = plays.at(-1) ?? before;
  return {
    plays: plays.length,
    sec: plays.reduce((a, p) => a + p.sec, 0),
    first: plays.length ? +wall(plays[0]) : null,
    last: last ? +wall(last) : null,
    liked: liked?.e === "like" ? +wall(liked) : null,
    best: [...days.values()].reduce<Best | null>((a, d) => (!a || d.times > a.times || (d.times === a.times && d.sec > a.sec) ? d : a), null),
    lists: events.flatMap((e) => ((e.e === "playlist" || e.e === "playlist-add") && e.tracks.includes(id) ? [{ at: +wall(e), name: e.name }] : [])),
    since: all.length ? +wall(all[0]) : null,
  };
}
