// Метки трека: проверенные пользователем, расставленные вручную заранее (SEED) или угаданные.
// Угадывание — по похожим трекам: тот же исполнитель, жанр, близкий звук. Чем больше меток
// проверит пользователь, тем точнее: проверенный трек весит вдвое больше готового.
import type { Track } from "../types";
import { artistKey, splitArtists } from "../artists";
import { SEED } from "./seed";
import { idsOf, isTag, type TagId } from "./tags";

const MEAN = [-10.5, 0.415, 121, 4889, 12.3, -0.077];
const SPREAD = [2.65, 0.034, 22, 137, 5.6, 0.081];
/** Во сколько раз отличие важно на слух: плотность ударов и громкость — больше темпа */
const WEIGHT = [1, 1.2, 0.6, 0.8, 0.5, 0.7];

interface Sample {
  id: string;
  tags: TagId[];
  genres: TagId[];
  artists: string[];
  f: number[] | null;
  w: number;
}

const scaled = (f: number[] | undefined) => (f?.length === MEAN.length ? f.map((v, i) => (Math.max(-3, Math.min(3, (v - MEAN[i]) / SPREAD[i]))) * WEIGHT[i]) : null);
export const soundOf = (t: Track) => scaled(t.tags?.f ?? seedOf(t)?.[1]);
export const soundGap = (a: number[] | null, b: number[] | null) => (a && b ? Math.hypot(...a.map((v, i) => v - b[i])) : null);

/** Ключ готовой записи: отпечаток названия и исполнителя — сами названия в код не попадают. */
export function seedKey(title: string, artist: string) {
  const s = `${artist}|${title}`.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  return (a >>> 0).toString(36);
}
export const seedOf = (t: Track): (typeof SEED)[string] | undefined => {
  const k = seedKey(t.title, t.artist);
  return Object.hasOwn(SEED, k) ? SEED[k] : undefined;
};

const artistsOf = (t: Track) => splitArtists(t.artist).map(artistKey);
const seedTags = (t: Track) => seedOf(t)?.[0].split(" ").filter(isTag);
const GENRES = new Set<string>(idsOf("genre"));
const genresIn = (ids: TagId[]) => ids.filter((x) => GENRES.has(x));

/** Язык — по буквам в названии и тексте. */
export function languageOf(text: string): TagId | null {
  const ru = (text.match(/[а-яё]/gi) ?? []).length;
  const other = (text.match(/[a-z\u00c0-\u024f\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]/gi) ?? []).length;
  return ru + other < 2 ? null : ru > other * 0.4 ? "ru" : "en";
}

export function samplesOf(tracks: Track[]): Sample[] {
  return tracks.flatMap((t): Sample[] => {
    const own = t.tags?.t;
    const tags = own ?? seedTags(t);
    return tags ? [{ id: t.id, tags, genres: genresIn(tags), artists: artistsOf(t), f: soundOf(t), w: own ? 2 : 1 }] : [];
  });
}

/** Угадать метки по соседям. */
export function predict(t: Track, samples: Sample[]): TagId[] {
  const f = soundOf(t);
  const artists = artistsOf(t);
  const genres = t.tags?.g ?? [];
  const near = samples
    .filter((s) => s.id !== t.id)
    .map((s) => {
      const same = s.artists.some((a) => artists.includes(a));
      const shared = genres.some((g) => s.genres.includes(g));
      const gap = soundGap(f, s.f);
      return { s, same, w: s.w * (same ? 4 : 1) * (shared ? 3 : 1) * (gap == null ? 0.25 : Math.exp(-(gap * gap) / 2)) };
    })
    .sort((a, b) => b.w - a.w)
    .slice(0, 12);
  const sum = near.reduce((a, n) => a + n.w, 0);
  // не на что опереться: ни исполнителя, ни жанра, ни звука — лучше без меток, чем наугад
  const known = f || genres.length || near.some((n) => n.same);
  const rank = (ids: TagId[], max: number, from: number) =>
    !known || !sum
      ? []
      : ids
          .map((id) => ({ id, p: near.reduce((a, n) => a + (n.s.tags.includes(id) ? n.w : 0), 0) / sum }))
          .filter((x) => x.p >= from)
          .sort((a, b) => b.p - a.p)
          .slice(0, max)
          .map((x) => x.id);
  const lang = languageOf(`${t.title} ${t.artist}`);
  return [...(lang ? [lang] : []), ...(genres.length ? genres : rank(idsOf("genre"), 2, 0.35)), ...rank(idsOf("mood"), 3, 0.3), ...rank(idsOf("when"), 4, 0.3)];
}

let cache: { tracks: Track[]; tags: Map<string, TagId[]> } | null = null;
/** Метки всех треков. Пересчёт — только когда библиотека изменилась. */
export function tagsOf(tracks: Track[]): Map<string, TagId[]> {
  if (cache?.tracks === tracks) return cache.tags;
  const samples = samplesOf(tracks);
  const ready = new Map(samples.map((s) => [s.id, s.tags]));
  const tags = new Map(tracks.map((t) => [t.id, ready.get(t.id) ?? predict(t, samples)]));
  cache = { tracks, tags };
  return tags;
}

export const isChecked = (t: Track) => !!t.tags?.t;
/** Трек без единого сведения для меток — его ещё разберёт автопоиск */
export const needsLookup = (t: Track) => !t.tags?.tried && !seedOf(t);
