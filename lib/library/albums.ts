// Альбомы: по тегу album у треков + плейлисты/альбомы, импортированные из ЯМ.
import type { LibraryData, Track } from "../types";
import { norm } from "./match";
import { splitArtists } from "../artists";

export const albumHref = (name: string, artist?: string) =>
  `/album/?name=${encodeURIComponent(name)}${artist ? `&artist=${encodeURIComponent(artist)}` : ""}`;

const main = (artist: string | undefined) => norm(splitArtists(artist)[0] ?? "");

/** Треки альбома: то же название альбома и, если задан, тот же главный исполнитель. */
export function tracksOfAlbum(tracks: Track[], name: string, artist?: string): Track[] {
  const k = norm(name);
  const a = artist ? main(artist) : "";
  return tracks.filter((t) => t.album && norm(t.album) === k && (!a || main(t.artist) === a));
}

export interface Place {
  label: string;
  hint: string;
  href: string;
  icon: string;
}

/** Где лежит трек: его альбом (по тегу) и все плейлисты/альбомы, где он есть. Альбомы — первыми. */
export function placesOf(track: Track, data: Pick<LibraryData, "playlists">): Place[] {
  const out: Place[] = [];
  if (track.album) {
    const artist = splitArtists(track.artist)[0];
    out.push({ label: track.album, hint: "Альбом", href: albumHref(track.album, artist), icon: "library" });
  }
  const lists = data.playlists.filter((p) => p.trackIds.includes(track.id));
  // импортированный из ЯМ альбом с тем же названием — уже есть как альбом по тегу, не дублируем
  const tagAlbum = track.album ? norm(track.album) : null;
  for (const p of [...lists.filter((p) => p.kind === "album"), ...lists.filter((p) => p.kind !== "album")]) {
    if (p.kind === "album" && tagAlbum && norm(p.name) === tagAlbum) {
      out[0] = { ...out[0], href: `/playlist/?id=${p.id}` };
      continue;
    }
    out.push({ label: p.name, hint: p.kind === "album" ? "Альбом" : "Плейлист", href: `/playlist/?id=${p.id}`, icon: p.kind === "album" ? "library" : "list" });
  }
  return out;
}

export interface TagAlbum {
  name: string;
  artist: string;
  tracks: Track[];
}
/** Альбомы по тегам, где есть хотя бы min треков. Одинаковые названия у разных исполнителей — разные альбомы. */
export function albumsOf(tracks: Track[], min = 2): TagAlbum[] {
  const by = new Map<string, TagAlbum>();
  for (const t of tracks) {
    if (!t.album) continue;
    const k = `${norm(t.album)}|${main(t.artist)}`;
    const a = by.get(k) ?? { name: t.album, artist: splitArtists(t.artist)[0] ?? "", tracks: [] };
    by.set(k, a);
    a.tracks.push(t);
  }
  return [...by.values()].filter((a) => a.tracks.length >= min).sort((a, b) => a.artist.localeCompare(b.artist, "ru") || a.name.localeCompare(b.name, "ru"));
}
