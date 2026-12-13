"use client";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { PlayIcon, usePlayLabel } from "./PlayIcon";
import { VolumePop } from "./VolumePop";
import s from "./fullscreen.module.css";

/** Кнопки поверх обложки (компьютер); glass — куда рисовать жидкое стекло */
export function CoverControls({
  track,
  glass,
  historyOn,
  lyricsOn,
  onMore,
  onLyrics,
}: {
  track: Track;
  glass: (el: HTMLDivElement | null) => void;
  historyOn: boolean;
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
    <div className={s.coverControls} ref={glass}>
      <VolumePop className={s.ccVol} glass />
      <button
        data-lg-glass=""
        className={`${s.cc} ${s.ccQueue} ${historyOn ? s.ccOn : ""}`}
        onClick={() => useUI.getState().setRightView(historyOn ? "lyrics" : "history")}
        title={historyOn ? "Вернуться к тексту" : "История прослушанного"}
      >
        <Icon name="queue" />
      </button>
      <div className={s.ccCenter}>
        <button data-lg-glass="" className={`${s.cc} ${s.ccSm} ${shuffle ? s.ccOn : ""}`} onClick={P.toggleShuffle} title="Перемешать">
          <Icon name="shuffle" size={17} />
        </button>
        <button data-lg-glass="" className={`${s.cc} ${s.ccNav}`} onClick={() => P.prev()} title="Предыдущий">
          <Icon name="prev" size={22} />
        </button>
        <button className={`play-btn ${s.bigPlay}`} onClick={P.toggle} title={playLabel}>
          <PlayIcon size={30} />
        </button>
        <button data-lg-glass="" className={`${s.cc} ${s.ccNav}`} onClick={() => P.next()} title="Следующий">
          <Icon name="next" size={22} />
        </button>
        <button data-lg-glass="" className={`${s.cc} ${s.ccSm} ${repeat !== "off" ? s.ccOn : ""}`} onClick={P.cycleRepeat} title="Повтор">
          <Icon name={repeat === "one" ? "repeat-one" : "repeat"} size={17} />
        </button>
      </div>
      <button data-lg-glass="" className={`${s.cc} ${s.ccMore}`} onClick={onMore} title="Ещё">
        <Icon name="more" />
      </button>
      <button data-lg-glass="" className={`${s.cc} ${s.ccLyrics} ${lyricsOn ? s.ccOn : ""}`} onClick={onLyrics} title="Текст">
        <Icon name="lyrics-t" />
      </button>
      <button
        data-lg-glass=""
        className={`${s.cc} ${s.ccLike} ${liked ? s.ccOn : ""}`}
        onClick={() => useLibrary.getState().toggleLike(track.id)}
        aria-pressed={liked}
        title="Нравится"
      >
        <Icon name={liked ? "heart-fill" : "heart"} />
      </button>
    </div>
  );
}
