"use client";
import Link from "next/link";
import { albumHref } from "@/lib/albums";
import { splitArtists } from "@/lib/artists";
import { ArtistLinks } from "./ArtistLinks";
import { memo, useState } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { EmptyState } from "../ui/EmptyState";
import { formatDur } from "../hooks";
import { TrackMenu } from "./TrackMenu";
import { menuJustClosedBy, type MenuAnchor } from "../ui/Menu";
import s from "./track.module.css";

export function TrackList({
  ids,
  playlistId,
  reorder,
  empty,
}: {
  ids: string[];
  playlistId?: string;
  reorder?: (from: number, to: number) => void;
  empty?: React.ReactNode;
}) {
  const byId = useLibrary((l) => l.byId);
  const liked = useLibrary((l) => l.data.liked);
  const currentId = usePlayer((p) => p.queue[p.index]);
  const playing = usePlayer((p) => p.playing);
  const buffering = usePlayer((p) => p.buffering);
  const [menu, setMenu] = useState<{ track: Track; anchor: MenuAnchor } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const likedSet = new Set(liked);
  const tracks = ids.map((id) => byId[id]).filter(Boolean);
  const valid = tracks.map((t) => t.id);

  if (!tracks.length) return <>{empty ?? <EmptyState icon="music" title="Здесь пока пусто" />}</>;

  return (
    <div className={s.list}>
      {tracks.map((t, i) => (
        <Row
          key={t.id}
          track={t}
          index={i}
          current={t.id === currentId}
          playing={playing && t.id === currentId}
          buffering={buffering && t.id === currentId}
          liked={likedSet.has(t.id)}
          onPlay={() => usePlayer.getState().playId(t.id, valid)}
          onMenu={(anchor) => setMenu({ track: t, anchor })}
          draggable={!!reorder}
          onDragStart={() => setDragFrom(i)}
          onDrop={() => {
            if (reorder && dragFrom != null && dragFrom !== i) reorder(dragFrom, i);
            setDragFrom(null);
          }}
        />
      ))}
      {menu && <TrackMenu track={menu.track} anchor={menu.anchor} playlistId={playlistId} onClose={() => setMenu(null)} />}
    </div>
  );
}

const Row = memo(function Row({
  track,
  index,
  current,
  playing,
  buffering,
  liked,
  onPlay,
  onMenu,
  draggable,
  onDragStart,
  onDrop,
}: {
  track: Track;
  index: number;
  current: boolean;
  playing: boolean;
  buffering?: boolean;
  liked: boolean;
  onPlay: () => void;
  onMenu: (a: MenuAnchor) => void;
  draggable: boolean;
  onDragStart: () => void;
  onDrop: () => void;
}) {
  return (
    <div
      className={`${s.row} ${current ? s.current : ""}`}
      onDoubleClick={onPlay}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY });
      }}
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragOver={(e) => draggable && e.preventDefault()}
      onDrop={(e) => {
        if (!draggable) return;
        e.preventDefault();
        e.stopPropagation();
        onDrop();
      }}
    >
      <button className={s.coverBtn} onClick={onPlay} aria-label="Играть">
        <Cover track={track} size={44} radius={6} />
        <span className={s.coverOverlay}>
          {buffering ? <span className="spinner" style={{ width: 18, height: 18 }} aria-label="Загружается" /> : playing ? <span className={s.eq}><i /><i /><i /></span> : <Icon name="play" size={18} />}
        </span>
      </button>
      <div className={s.meta} onClick={onPlay}>
        <div className={`${s.title} ellipsis`}>{track.title}</div>
        <ArtistLinks artist={track.artist} className={`${s.artist} ellipsis`} />
      </div>
      <div className={`${s.album} ellipsis`}>
        {track.album && (
          <Link href={albumHref(track.album, splitArtists(track.artist)[0])} onClick={(e) => e.stopPropagation()} className="link-quiet">
            {track.album}
          </Link>
        )}
      </div>
      <div className={s.badges}>
        {track.hasLyrics && <span title="Есть текст"><Icon name="lyrics-t" size={14} /></span>}
        {track.background && <span title="Есть фон"><Icon name="image" size={14} /></span>}
      </div>
      <button
        className={`icon-btn ${liked ? "on" : ""} ${s.like}`}
        onClick={() => useLibrary.getState().toggleLike(track.id)}
        aria-label="Нравится"
      >
        <Icon name={liked ? "heart-fill" : "heart"} size={18} />
      </button>
      <div className={s.dur}>{formatDur(track.duration)}</div>
      <button
        className="icon-btn"
        onClick={(e) => {
          if (menuJustClosedBy(e.currentTarget)) return;
          const r = e.currentTarget.getBoundingClientRect();
          onMenu({ x: r.right - 230, y: r.bottom + 4 });
        }}
        aria-label="Ещё"
      >
        <Icon name="more" size={18} />
      </button>
      <span className={s.idx} aria-hidden>{index + 1}</span>
    </div>
  );
});
