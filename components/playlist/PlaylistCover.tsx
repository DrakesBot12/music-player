"use client";
import type { CSSProperties } from "react";
import type { Playlist } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { Cover } from "../ui/Cover";

/** Обложка плейлиста: своя, иначе первого трека, иначе значок. */
export function PlaylistCover({
  playlist,
  size,
  radius = 12,
  full,
  style,
}: {
  playlist: Pick<Playlist, "cover" | "trackIds">;
  size: number | string;
  radius?: number;
  full?: boolean;
  style?: CSSProperties;
}) {
  const first = useLibrary((l) => playlist.trackIds.map((id) => l.byId[id]).find(Boolean));
  if (!playlist.cover) return <Cover track={first} size={size} radius={radius} full={full} style={style} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={playlist.cover}
      alt=""
      draggable={false}
      style={{ width: size, height: size, aspectRatio: "1", objectFit: "cover", borderRadius: radius, display: "block", background: "#1a1a1e", ...style }}
    />
  );
}
