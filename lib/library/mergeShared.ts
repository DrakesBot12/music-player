// Слияние общих данных (плейлисты, стили, шрифты), которые меняли в двух местах:
// base — с чего начинали, mine — что получилось у нас, theirs — что лежит сейчас.
// Чужие правки остаются, наши ложатся поверх только там, где мы правда что-то меняли.
import type { Playlist } from "../types";
import type { SharedData } from "../storage/cloud";

/** Равенство по содержимому; порядок ключей не важен (Postgres хранит их в своём порядке). */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return a == null && b == null;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (!same(x[k], y[k])) return false;
  return true;
}

/** Списки строк (треки плейлиста, шрифты): чужой порядок, минус убранное нами, плюс добавленное нами. */
export function mergeIds(base: string[], mine: string[], theirs: string[]): string[] {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  const b = new Set(base);
  const m = new Set(mine);
  const t = new Set(theirs);
  return [...theirs.filter((x) => m.has(x) || !b.has(x)), ...mine.filter((x) => !t.has(x) && !b.has(x))];
}

function mergePlaylist(base: Playlist | undefined, mine: Playlist, theirs: Playlist): Playlist {
  const out = { ...theirs } as unknown as Record<string, unknown>;
  const b = (base ?? {}) as unknown as Record<string, unknown>;
  const m = mine as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) if (!same(m[k], b[k])) out[k] = m[k];
  out.trackIds = mergeIds(base?.trackIds ?? [], mine.trackIds, theirs.trackIds);
  return out as unknown as Playlist;
}

function mergeById<T extends { id: string }>(base: T[], mine: T[], theirs: T[], both: (b: T | undefined, m: T, t: T) => T): T[] {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  const b = new Map(base.map((x) => [x.id, x]));
  const m = new Map(mine.map((x) => [x.id, x]));
  const t = new Set(theirs.map((x) => x.id));
  // нового у нас или изменённого у нас, но удалённого там — не теряем
  const ours = mine.filter((x) => !t.has(x.id) && (!b.has(x.id) || !same(x, b.get(x.id))));
  const rest = theirs.flatMap((x) => {
    const own = m.get(x.id);
    if (!own) return b.has(x.id) && same(x, b.get(x.id)) ? [] : [x]; // убрали мы, и там это не трогали
    return [same(own, b.get(x.id)) ? x : same(x, b.get(x.id)) ? own : both(b.get(x.id), own, x)];
  });
  return [...ours, ...rest];
}

export function mergeShared(base: Partial<SharedData>, mine: Partial<SharedData>, theirs: Partial<SharedData>): Partial<SharedData> {
  const out: Partial<SharedData> = { ...theirs };
  if (mine.playlists) out.playlists = mergeById(base.playlists ?? [], mine.playlists, theirs.playlists ?? [], mergePlaylist);
  if (mine.presets) out.presets = mergeById(base.presets ?? [], mine.presets, theirs.presets ?? [], (_b, m) => m);
  if (mine.googleFonts) out.googleFonts = mergeIds(base.googleFonts ?? [], mine.googleFonts, theirs.googleFonts ?? []);
  if (mine.artistStyles) {
    const b = base.artistStyles ?? {};
    const m = mine.artistStyles;
    const res = { ...(theirs.artistStyles ?? {}) };
    for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) {
      if (same(m[k], b[k])) continue;
      if (m[k]) res[k] = m[k];
      else delete res[k];
    }
    out.artistStyles = res;
  }
  if (mine.defaultStyle && !same(mine.defaultStyle, base.defaultStyle)) out.defaultStyle = mine.defaultStyle;
  return out;
}

/** Переставить элемент списка, не теряя тех, кого сейчас не видно (трек ещё не загрузился). */
export function reorderVisible(all: string[], visible: (id: string) => boolean, from: number, to: number): string[] {
  const list = all.filter(visible);
  const [x] = list.splice(from, 1);
  if (x === undefined) return all;
  list.splice(to, 0, x);
  let i = 0;
  return all.map((id) => (visible(id) ? list[i++] : id));
}
