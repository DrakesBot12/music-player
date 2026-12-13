// Поиск в интернете: обложки и метаданные (iTunes Search, MusicBrainz / Cover Art Archive).
// Аудио не скачиваем — только сведения о треке и картинки.
import { artistKey, splitArtists } from "../artists";

export interface OnlineMeta {
  source: "itunes" | "musicbrainz";
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  artwork?: string;
  artworkSmall?: string;
}

export async function searchItunes(term: string): Promise<OnlineMeta[]> {
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=12&term=${encodeURIComponent(term)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`iTunes: ${res.status}`);
  const json = (await res.json()) as {
    results: {
      trackName: string;
      artistName: string;
      collectionName?: string;
      trackTimeMillis?: number;
      artworkUrl100?: string;
    }[];
  };
  return json.results.map((r) => ({
    source: "itunes",
    title: r.trackName,
    artist: r.artistName,
    album: r.collectionName,
    duration: r.trackTimeMillis ? r.trackTimeMillis / 1000 : undefined,
    artworkSmall: r.artworkUrl100,
    artwork: r.artworkUrl100?.replace(/\/\d+x\d+bb\./, "/1200x1200bb."),
  }));
}

/** Жанр трека по каталогу iTunes; null — такого трека там нет. */
export async function lookupGenre(title: string, artist: string): Promise<string | null> {
  const main = splitArtists(artist)[0] ?? artist;
  const key = artistKey(main);
  // российская витрина знает и русских исполнителей, и большую часть зарубежных
  for (const country of ["ru", "us"]) {
    const res = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=8&country=${country}&term=${encodeURIComponent(`${main} ${title.replace(/[([].*/, "")}`.trim())}`);
    if (!res.ok) throw new Error(`iTunes: ${res.status}`);
    const { results } = (await res.json()) as { results: { artistName?: string; primaryGenreName?: string }[] };
    const hit = results.find((r) => r.primaryGenreName && splitArtists(r.artistName).some((a) => artistKey(a) === key));
    if (hit) return hit.primaryGenreName!;
  }
  return null;
}

export async function searchMusicBrainz(title: string, artist: string): Promise<OnlineMeta[]> {
  const q = [`recording:"${title.replace(/"/g, "")}"`, artist && `artist:"${artist.replace(/"/g, "")}"`]
    .filter(Boolean)
    .join(" AND ");
  const res = await fetch(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=10&query=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`MusicBrainz: ${res.status}`);
  const json = (await res.json()) as {
    recordings: {
      title: string;
      length?: number;
      "artist-credit"?: { name: string }[];
      releases?: { id: string; title: string }[];
    }[];
  };
  return json.recordings.map((r) => {
    const rel = r.releases?.[0];
    return {
      source: "musicbrainz",
      title: r.title,
      artist: (r["artist-credit"] ?? []).map((a) => a.name).join(", "),
      album: rel?.title,
      duration: r.length ? r.length / 1000 : undefined,
      artwork: rel ? `https://coverartarchive.org/release/${rel.id}/front-1200` : undefined,
      artworkSmall: rel ? `https://coverartarchive.org/release/${rel.id}/front-250` : undefined,
    };
  });
}

/** Скачать картинку как Blob (сервер должен разрешать CORS). */
export async function fetchImage(url: string): Promise<Blob> {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`Картинка: ${res.status}`);
  const blob = await res.blob();
  if (!blob.type.startsWith("image/")) throw new Error("Это не картинка");
  return blob;
}

/** Достать id ролика из ссылки YouTube. */
export function parseYouTubeId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    if (u.hostname.includes("youtu.be")) return u.pathname.slice(1, 12) || null;
    if (u.searchParams.get("v")) return u.searchParams.get("v")!.slice(0, 11);
    const m = u.pathname.match(/\/(embed|shorts|live)\/([\w-]{11})/);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}
