"use client";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Icon } from "../ui/Icon";
import { PlayIcon, usePlayLabel } from "./PlayIcon";
import s from "./fullscreen.module.css";

/** Кнопки под обложкой на телефоне; lightBg — фон светлый, «Играть» чёрная */
export function MobileControls({
  track,
  lightBg,
  lyricsOn,
  onMore,
  onLyrics,
}: {
  track: Track;
  lightBg: boolean;
  lyricsOn: boolean;
  onMore: (e: React.MouseEvent<HTMLElement>) => void;
  onLyrics: () => void;
}) {
  const playLabel = usePlayLabel();
  const repeat = usePlayer((p) => p.repeat);
  const shuffle = usePlayer((p) => p.shuffle);
  const liked = useLibrary((l) => l.data.liked.includes(track.id));
  const P = usePlayer.getState();
  return (
    <>
      <div className={s.mobileControls}>
        <button className={`icon-btn ${shuffle ? "on" : ""}`} onClick={P.toggleShuffle} aria-label="Перемешать">
          <Icon name="shuffle" />
        </button>
        <button className="icon-btn big" onClick={() => P.prev()} aria-label="Предыдущий">
          <Icon name="prev" size={28} />
        </button>
        <button className={`play-btn ${s.bigPlay} ${lightBg ? "on-light" : ""}`} onClick={P.toggle} aria-label={playLabel}>
          <PlayIcon size={30} />
        </button>
        <button className="icon-btn big" onClick={() => P.next()} aria-label="Следующий">
          <Icon name="next" size={28} />
        </button>
        <button className={`icon-btn ${repeat !== "off" ? "on" : ""}`} onClick={P.cycleRepeat} aria-label="Повтор">
          <Icon name={repeat === "one" ? "repeat-one" : "repeat"} />
        </button>
      </div>
      <div className={s.mobileExtra}>
        <button className="icon-btn" onClick={onMore} aria-label="Ещё">
          <Icon name="more" />
        </button>
        <button className={`btn small ${lyricsOn ? "" : "ghost"}`} onClick={onLyrics}>
          <Icon name="lyrics-t" size={16} /> Текст
        </button>
        <button className={`icon-btn ${liked ? "on" : ""}`} onClick={() => useLibrary.getState().toggleLike(track.id)} aria-label="Нравится" aria-pressed={liked}>
          <Icon name={liked ? "heart-fill" : "heart"} />
        </button>
      </div>
    </>
  );
}
