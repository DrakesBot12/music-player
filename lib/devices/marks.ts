// Песню узнаём по папке, но «Вечер» бывает у двух исполнителей. Приметы помогают отличить: название с
// исполнителем и длительность. Разные — только когда не совпало ни то, ни другое: поправленное название не в счёт.
import { dupLooseKey } from "../library/dupes";
import type { Track } from "../types";

const cache = new WeakMap<Track, string>();

export function markOf(t: Track): string {
  let m = cache.get(t);
  if (!m) {
    let h = 2166136261;
    for (const c of dupLooseKey(t.title, t.artist)) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
    cache.set(t, (m = `${(h >>> 0).toString(36)}.${Math.round(t.duration ?? 0)}`));
  }
  return m;
}

/** Под одним именем лежат разные песни. Не уверены (длительность неизвестна) — считаем одной. */
export function clash(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const [x, dx] = a.split(".");
  const [y, dy] = b.split(".");
  return x !== y && +dx > 0 && +dy > 0 && Math.abs(+dx - +dy) > 2;
}
