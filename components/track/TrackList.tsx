"use client";
import Link from "next/link";
import { albumHref } from "@/lib/library/albums";
import { splitArtists } from "@/lib/artists";
import { ArtistLinks } from "./ArtistLinks";
import { memo, useCallback, useEffect, useRef, useState } from "react";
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
  selection,
}: {
  ids: string[];
  playlistId?: string;
  reorder?: (from: number, to: number) => void;
  empty?: React.ReactNode;
  selection?: { selected: Set<string>; toggle(id: string): void };
}) {
  const byId = useLibrary((l) => l.byId);
  const liked = useLibrary((l) => l.data.liked);
  const disliked = useLibrary((l) => l.data.disliked);
  const [menu, setMenu] = useState<{ track: Track; anchor: MenuAnchor } | null>(null);
  const likedSet = new Set(liked);
  const dislikedSet = new Set(disliked);
  const tracks = ids.map((id) => byId[id]).filter(Boolean);

  // Аудит D-01: колбэки строк постоянные, а «что играет» каждая строка узнаёт
  // сама — тогда play/pause и смена трека перерисовывают две строки, а не все.
  const live = useRef({ ids, reorder });
  useEffect(() => {
    live.current = { ids, reorder };
  });
  const dragFrom = useRef<number | null>(null);
  const onPlay = useCallback((id: string) => {
    const lib = useLibrary.getState().byId;
    void usePlayer.getState().playId(
      id,
      live.current.ids.filter((x) => lib[x]),
      true,
    );
  }, []);
  const onMenu = useCallback((track: Track, anchor: MenuAnchor) => setMenu({ track, anchor }), []);
  const onDragStart = useCallback((i: number) => {
    dragFrom.current = i;
  }, []);
  /** false — тащили не строку (например, файлы с компьютера): пусть их примет импорт */
  const onDrop = useCallback((i: number) => {
    const from = dragFrom.current;
    dragFrom.current = null;
    if (from == null) return false;
    if (live.current.reorder && from !== i) live.current.reorder(from, i);
    return true;
  }, []);
  const onDragEnd = useCallback(() => {
    dragFrom.current = null;
  }, []);

  if (!tracks.length) return <>{empty ?? <EmptyState icon="music" title="Здесь пока пусто" />}</>;

  return (
    <div className={s.list}>
      {tracks.map((t, i) => (
        <Row
          key={t.id}
          track={t}
          index={i}
          liked={likedSet.has(t.id)}
          disliked={dislikedSet.has(t.id)}
          selected={selection?.selected.has(t.id) ?? false}
          onSelect={selection ? () => selection.toggle(t.id) : undefined}
          onPlay={onPlay}
          onMenu={onMenu}
          draggable={!!reorder}
          onDragStart={onDragStart}
          onDrop={onDrop}
          onDragEnd={onDragEnd}
        />
      ))}
      {menu && <TrackMenu track={menu.track} anchor={menu.anchor} playlistId={playlistId} onClose={() => setMenu(null)} />}
    </div>
  );
}

const Row = memo(function Row({
  track,
  index,
  liked,
  disliked,
  selected,
  onSelect,
  onPlay: play,
  onMenu: menu,
  draggable,
  onDragStart: dragStart,
  onDrop: drop,
  onDragEnd,
}: {
  track: Track;
  index: number;
  liked: boolean;
  disliked: boolean;
  selected: boolean;
  onSelect?: () => void;
  onPlay: (id: string) => void;
  onMenu: (t: Track, a: MenuAnchor) => void;
  draggable: boolean;
  onDragStart: (i: number) => void;
  onDrop: (i: number) => boolean;
  onDragEnd: () => void;
}) {
  const current = usePlayer((p) => p.queue[p.index] === track.id);
  const playing = usePlayer((p) => p.playing && p.queue[p.index] === track.id);
  const buffering = usePlayer((p) => p.buffering && p.queue[p.index] === track.id);
  // Второе нажатие двойного щелчка не считаем — иначе трек включится и тут же встанет на паузу.
  const onPlay = (e: React.MouseEvent) => e.detail < 2 && play(track.id);
  const onMenu = (a: MenuAnchor) => menu(track, a);
  const onDragStart = () => dragStart(index);
  return (
    <div
      className={`${s.row} ${onSelect ? s.selectableRow : ""} ${current ? s.current : ""} ${disliked ? s.disliked : ""}`}
      onDoubleClick={(e) => {
        // на обложке, названии и кнопках уже сработал обычный щелчок
        if (!(e.target as HTMLElement).closest(`button, a, [role=link], .${s.meta}`)) play(track.id);
      }}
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
        if (!draggable || !drop(index)) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragEnd={onDragEnd}
    >
      {onSelect && (
        <input
          className={s.select}
          type="checkbox"
          checked={selected}
          aria-label={`Выбрать ${track.title}`}
          onClick={(event) => event.stopPropagation()}
          onChange={onSelect}
        />
      )}
      <button className={s.coverBtn} onClick={onPlay} aria-label="Играть">
        <Cover track={track} size={44} radius={6} lazy />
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
        aria-pressed={liked}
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
