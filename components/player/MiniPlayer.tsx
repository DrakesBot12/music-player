"use client";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useUI } from "@/store/ui";
import { useCurrentTrack } from "../hooks";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { PlayIcon, usePlayLabel } from "./PlayIcon";
import { useMenu } from "../ui/Menu";
import { TrackMenu } from "../track/TrackMenu";
import { ProgressBar } from "./ProgressBar";
import { Volume } from "./Volume";
import s from "./player.module.css";

export function MiniPlayer() {
  const track = useCurrentTrack();
  const playLabel = usePlayLabel();
  const repeat = usePlayer((p) => p.repeat);
  const shuffle = usePlayer((p) => p.shuffle);
  const liked = useLibrary((l) => (track ? l.data.liked.includes(track.id) : false));
  const queueOpen = useUI((u) => u.queueOpen);
  const P = usePlayer.getState();
  const menu = useMenu({ place: "above" });
  const openFull = () => track && useUI.getState().setFullscreen(true);

  return (
    <footer className={s.mini}>
      <div className={s.miniProgress}>
        <ProgressBar showTimes={false} compact />
      </div>

      <div className={s.miniLeft} onClick={openFull} role="button" title="Развернуть">
        <Cover track={track} size={48} radius={8} />
        <div className={s.miniMeta}>
          {track ? (
            <TrackTitle track={track} className={`${s.miniTitle} ellipsis`} />
          ) : (
            <div className={`${s.miniTitle} ellipsis`}>Ничего не играет</div>
          )}
          {track ? (
            <ArtistLinks artist={track.artist} className={`${s.miniArtist} ellipsis`} />
          ) : (
            <div className={`${s.miniArtist} ellipsis`}>Добавьте треки перетаскиванием</div>
          )}
        </div>
        {track && (
          <>
            <button
              className={`icon-btn ${liked ? "on" : ""} ${s.hideSm}`}
              onClick={(e) => {
                e.stopPropagation();
                useLibrary.getState().toggleLike(track.id);
              }}
              title="Нравится (L)"
            >
              <Icon name={liked ? "heart-fill" : "heart"} />
            </button>
            <button className={`icon-btn ${s.hideSm}`} onClick={menu.open} title="Ещё">
              <Icon name="more" />
            </button>
          </>
        )}
      </div>

      <div className={s.miniCenter}>
        <button className={`icon-btn ${shuffle ? "on" : ""} ${s.hideSm}`} onClick={P.toggleShuffle} title="Перемешать">
          <Icon name="shuffle" size={18} />
        </button>
        <button className={`icon-btn ${s.hideSm}`} onClick={() => P.prev()} title="Предыдущий">
          <Icon name="prev" />
        </button>
        <button className="play-btn" onClick={P.toggle} title={playLabel}>
          <PlayIcon size={22} />
        </button>
        <button className="icon-btn" onClick={() => P.next()} title="Следующий">
          <Icon name="next" />
        </button>
        <button className={`icon-btn ${repeat !== "off" ? "on" : ""} ${s.hideSm}`} onClick={P.cycleRepeat} title="Повтор">
          <Icon name={repeat === "one" ? "repeat-one" : "repeat"} size={18} />
        </button>
        <button className={`icon-btn ${queueOpen ? "on" : ""} ${s.showSm}`} onClick={() => useUI.getState().setQueueOpen(!queueOpen)} title="Очередь">
          <Icon name="queue" />
        </button>
      </div>

      <div className={s.miniRight}>
        <div className={s.miniTimes}>
          <ProgressBar />
        </div>
        <button className={`icon-btn ${queueOpen ? "on" : ""}`} onClick={() => useUI.getState().setQueueOpen(!queueOpen)} title="Очередь">
          <Icon name="queue" />
        </button>
        <button className="icon-btn" onClick={openFull} title="Текст и полный экран (F)">
          <Icon name="lyrics-t" />
        </button>
        <Volume />
      </div>

      {menu.anchor && track && <TrackMenu track={track} anchor={menu.anchor} onClose={menu.close} />}
    </footer>
  );
}
