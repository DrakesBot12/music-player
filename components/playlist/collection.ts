"use client";
import { useMemo } from "react";
import { albumHref, albumsOf } from "@/lib/library/albums";
import { norm } from "@/lib/library/match";
import { nTracks } from "@/lib/plural";
import type { Playlist, Track } from "@/lib/types";
import { useLibrary } from "@/store/library";

export interface CollectionItem {
  key: string;
  name: string;
  sub: string;
  href: string;
  ids: string[];
  list: Pick<Playlist, "cover" | "trackIds">;
  first?: Track;
  /** Треков вместе с теми, которых в библиотеке нет */
  size: number;
}

/** Плейлисты и альбомы: один и тот же список для сетки и для полки */
export function useCollection(): CollectionItem[] {
  const playlists = useLibrary((l) => l.data.playlists);
  const tracks = useLibrary((l) => l.tracks);
  const byId = useLibrary((l) => l.byId);
  return useMemo(() => {
    const own = new Set(playlists.filter((p) => p.kind === "album").map((p) => norm(p.name)));
    return [
      ...playlists.map((p): CollectionItem => {
        const ids = p.trackIds.filter((id) => byId[id]);
        return {
          key: p.id,
          name: p.name,
          sub: `${p.kind === "album" ? "Альбом" : "Плейлист"} · ${nTracks(p.trackIds.length)}${p.missing?.length ? ` · не хватает ${p.missing.length}` : ""}`,
          href: `/playlist/?id=${p.id}`,
          ids,
          list: p,
          first: byId[ids[0]],
          size: p.trackIds.length,
        };
      }),
      // альбом, перенесённый из ЯМ, уже есть плейлистом — второй раз не показываем
      ...albumsOf(tracks)
        .filter((a) => !own.has(norm(a.name)))
        .map((a): CollectionItem => {
          const ids = a.tracks.map((t) => t.id);
          return {
            key: `${a.name}|${a.artist}`,
            name: a.name,
            sub: `${a.artist} · ${nTracks(ids.length)}`,
            href: albumHref(a.name, a.artist),
            ids,
            list: { trackIds: ids },
            first: a.tracks[0],
            size: ids.length,
          };
        }),
    ];
  }, [playlists, tracks, byId]);
}
