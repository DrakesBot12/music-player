// «Удалить везде»: запись о том, какую песню убрали. Другие устройства по ней спрашивают, сами ничего не стирают.
import { clash, markOf } from "../devices/marks";
import { me } from "../devices/me";
import type { Track } from "../types";

export interface Drop {
  id: string;
  title: string;
  mark: string;
  at: number;
  /** С какого устройства */
  from: string;
  by: string;
}
export type Drops = Record<string, Drop>;

const KEEP = 60 * 86400_000;
export function mergeDrops(...all: (Drops | undefined)[]): Drops {
  const out: Drops = {};
  for (const d of all.flatMap((x) => Object.values(x ?? {}))) if (Date.now() - d.at < KEEP && !(out[d.id]?.at >= d.at)) out[d.id] = d;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)));
}

const KEY = "lira:drops";
function answered(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}
/** Про эти песни здесь уже ответили */
export function settleDrops(list: Drop[]) {
  try {
    const fresh = Object.entries(answered()).filter(([, at]) => Date.now() - at < KEEP);
    localStorage.setItem(KEY, JSON.stringify({ ...Object.fromEntries(fresh), ...Object.fromEntries(list.map((d) => [d.id, d.at])) }));
  } catch {
    // спросим ещё раз
  }
}

/** О чём спросить здесь: та же песня есть и добавлена раньше, чем её удалили */
export function toAsk(drops: Drops, byId: Record<string, Track>): Drop[] {
  const done = answered();
  return Object.values(drops).filter((d) => {
    const t = byId[d.id];
    return t && d.from !== me().id && done[d.id] !== d.at && t.addedAt < d.at && !clash(d.mark, markOf(t));
  });
}
