// Новая музыка: похожие исполнители и их популярные треки из каталога Deezer.
// Только названия, обложки и законные отрывки по 30 секунд — сами треки не качаем.
// Наружу уходят лишь имена исполнителей; запросы идут через наш адрес (public/vercel.json),
// потому что напрямую сайтам Deezer отвечать не разрешает.
import type { Track } from "../types";
import { artistKey, splitArtists } from "../artists";
import { norm } from "../library/match";

const API = "/api/deezer";

export interface Find {
  id: number;
  title: string;
  artist: string;
  cover: string;
  /** На кого похоже — почему предложили */
  because: string;
}

interface DzArtist {
  id: number;
  name: string;
  nb_fan?: number;
}
interface DzTrack {
  id: number;
  title: string;
  preview: string;
  artist: { name: string };
  album: { cover_medium: string };
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}/${path}`);
  if (!res.ok || !res.headers.get("content-type")?.includes("json")) throw new Error(`Deezer: ${res.status}`);
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (json.error) throw new Error(`Deezer: ${json.error.message}`);
  return json;
}
const list = <T>(path: string) => get<{ data?: T[] }>(path).then((r) => r.data ?? []);
const quiet = <T>(p: Promise<T[]>) => p.catch(() => [] as T[]);

/** Отрывок: адрес живёт недолго, поэтому берём его в момент нажатия. */
export const previewOf = (id: number) => get<DzTrack>(`track/${id}`).then((t) => t.preview || null);

/** Кого слушают больше: лайки, недавнее и дослушанное */
function favourites(tracks: Track[], score: (t: Track) => number) {
  const m = new Map<string, { name: string; x: number }>();
  for (const t of tracks) {
    const x = score(t);
    splitArtists(t.artist).forEach((name, i) => {
      const k = artistKey(name);
      const a = m.get(k) ?? { name, x: 0 };
      a.x += x / (i + 1);
      m.set(k, a);
    });
  }
  return [...m.values()].sort((a, b) => b.x - a.x);
}

const pickSome = <T>(xs: T[], n: number) =>
  xs
    .map((x) => ({ x, r: Math.random() }))
    .sort((a, b) => a.r - b.r)
    .slice(0, n)
    .map((c) => c.x);

/**
 * Есть ли песня в библиотеке: совпало название и хотя бы один исполнитель
 * (у нас записано «Big Baby Tape, Aarne», а в каталоге — только «Big Baby Tape»).
 */
export function ownedSongs(tracks: Track[]): (song: { title: string; artist: string }) => boolean {
  const keys = (x: { title: string; artist: string }) => {
    const title = norm(x.title) || x.title.trim().toLowerCase();
    return splitArtists(x.artist).map((a) => `${title} | ${artistKey(a)}`);
  };
  const have = new Set(tracks.flatMap(keys));
  return (song) => keys(song).some((k) => have.has(k));
}

/** hidden — что уже предлагали и отвергли, boosted — исполнители понравившихся находок */
export async function discover(tracks: Track[], score: (t: Track) => number, hidden: Set<string>, boosted: string[]): Promise<Find[]> {
  const top = favourites(tracks, score);
  const seeds = [...pickSome(boosted, 2), ...pickSome(top.slice(0, 12), 6).map((a) => a.name)].slice(0, 7);
  const owned = new Set(top.map((a) => artistKey(a.name)));
  const have = ownedSongs(tracks);

  const found = new Map<number, { a: DzArtist; n: number; because: string }>();
  let alive = false;
  await Promise.all(
    seeds.map(async (name) => {
      const hits = await list<DzArtist>(`search/artist?limit=5&q=${encodeURIComponent(name)}`).catch(() => null);
      if (!hits) return;
      alive = true;
      const me = hits.find((h) => artistKey(h.name) === artistKey(name));
      if (!me) return;
      for (const a of await quiet(list<DzArtist>(`artist/${me.id}/related?limit=12`))) {
        if (owned.has(artistKey(a.name)) || hidden.has(artistKey(a.name))) continue;
        const was = found.get(a.id);
        found.set(a.id, { a, n: (was?.n ?? 0) + 1, because: was?.because ?? name });
      }
    }),
  );
  if (!alive) throw new Error("Каталог не отвечает");
  // похожих сразу на нескольких любимых — вперёд, остальное перемешиваем
  const artists = [...found.values()].sort((a, b) => b.n + Math.random() - (a.n + Math.random())).slice(0, 14);
  const picked = await Promise.all(
    artists.map(async ({ a, because }): Promise<Find | null> => {
      const songs = (await quiet(list<DzTrack>(`artist/${a.id}/top?limit=6`))).filter(
        (t) => t.preview && !hidden.has(String(t.id)) && !have({ title: t.title, artist: t.artist.name }),
      );
      const t = pickSome(songs.slice(0, 4), 1)[0];
      return t ? { id: t.id, title: t.title, artist: t.artist.name, cover: t.album.cover_medium, because } : null;
    }),
  );
  // песня могла оказаться совместной — с тем, кто уже есть в библиотеке или в подборке
  const shown = new Set<string>();
  return picked
    .filter((x): x is Find => {
      const k = x && artistKey(splitArtists(x.artist)[0] ?? x.artist);
      if (!k || owned.has(k) || hidden.has(k) || shown.has(k)) return false;
      shown.add(k);
      return true;
    })
    .slice(0, 12);
}
