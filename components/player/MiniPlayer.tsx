"use client";
import { useRef } from "react";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useUI } from "@/store/ui";
import { useCurrentTrack, useMediaQuery } from "../hooks";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { PlayIcon, usePlayLabel } from "./PlayIcon";
import { useMenu } from "../ui/Menu";
import { TrackMenu } from "../track/TrackMenu";
import { Volume } from "./Volume";
import { fmt, startFlow, usePointerSeek } from "./seek";
import { playheadTime, usePlayhead } from "./usePlayhead";
import { useSwipeTrack } from "./useSwipeTrack";
import s from "./player.module.css";

/**
 * Плеер-таблетка внизу. Пройденная часть трека подсвечивает саму таблетку; зажать её
 * в любом пустом месте и повести — перемотка. Кнопки, название и исполнитель работают как обычно.
 * На телефоне перемотки по таблетке нет: нажатие открывает полный экран, свайп влево — следующий трек,
 * вправо — предыдущий (за пальцем едут обложка с названием).
 */
export function MiniPlayer() {
  const track = useCurrentTrack();
  const playLabel = usePlayLabel();
  const repeat = usePlayer((p) => p.repeat);
  const shuffle = usePlayer((p) => p.shuffle);
  const liked = useLibrary((l) => (track ? l.data.liked.includes(track.id) : false));
  const queueOpen = useUI((u) => u.queueOpen);
  const covered = useUI((u) => u.fullscreen);
  // гость общей библиотеки ничего не добавляет — ему подсказываем выбрать трек
  const canAdd = useLibrary((l) => l.kind !== "cloud" || l.isAdmin);
  const isMobile = useMediaQuery("(max-width: 860px)");
  const P = usePlayer.getState();
  const menu = useMenu({ place: "above" });
  const openFull = () => track && useUI.getState().setFullscreen(true);
  const { ref, dragRef, drag, duration, dur, timeAt, handlers } = usePointerSeek({ enabled: !isMobile });
  const swipe = useSwipeTrack((root) => root.querySelector<HTMLElement>(`.${s.miniLeft}`), isMobile);
  const seekOn = !!track && !isMobile;
  const fill = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  usePlayhead(() => {
    const d = engine.duration || duration;
    const t = playheadTime(dragRef.current);
    if (fill.current) fill.current.style.transform = `scaleX(${track && d ? Math.min(1, t / d) : 0})`;
  }, drag != null);

  /** Подсказка со временем едет за курсором — только над пустым местом таблетки. */
  const moveTip = (e: React.PointerEvent) => {
    const el = ref.current;
    const t = tip.current;
    if (!el || !t) return;
    const overOwn = (e.target as HTMLElement).closest("button, a, input, [role=link], [role=slider]");
    const show = !!track && dur() > 0 && (drag != null || !overOwn) && e.pointerType === "mouse";
    t.style.opacity = show ? "1" : "0";
    if (!show) return;
    const r = el.getBoundingClientRect();
    t.style.left = `${Math.max(0, Math.min(r.width, e.clientX - r.left))}px`;
    t.textContent = `${fmt(timeAt(e.clientX))} / ${fmt(dur())}`;
  };

  return (
    <div
      ref={ref}
      className={`${s.mini} ${drag != null ? s.miniDrag : ""}`}
      role="region"
      aria-label="Плеер"
      inert={covered}
      {...(seekOn ? handlers : {})}
      {...(isMobile && track
        ? {
            onTouchStart: swipe.onTouchStart,
            onTouchMove: swipe.onTouchMove,
            onTouchEnd: swipe.onTouchEnd,
            onTouchCancel: swipe.onTouchCancel,
            // нажатие по таблетке (и по названию тоже) — полный экран; кнопки работают как обычно
            onClickCapture: (e: React.MouseEvent) => {
              swipe.onClickCapture(e);
              if (e.isPropagationStopped() || (e.target as HTMLElement).closest("button, input, [role=slider]")) return;
              e.preventDefault();
              e.stopPropagation();
              openFull();
            },
          }
        : {})}
      onPointerMove={(e) => {
        if (seekOn) handlers.onPointerMove(e);
        moveTip(e);
      }}
      onPointerLeave={() => tip.current && (tip.current.style.opacity = "0")}
    >
      <div className={s.miniClip} aria-hidden>
        <div ref={fill} className={s.miniFill} />
      </div>
      <div ref={tip} className={s.pillTip} aria-hidden />

      <div className={s.miniLeft}>
        <button className={s.miniCover} onClick={openFull} title="Текст и полный экран (F)" disabled={!track}>
          <Cover track={track} size={48} radius={8} />
        </button>
        <div className={s.miniMeta}>
          {track ? (
            <TrackTitle track={track} className={`${s.miniTitle} ellipsis`} />
          ) : (
            <div className={`${s.miniTitle} ellipsis`}>Ничего не играет</div>
          )}
          {track ? (
            <ArtistLinks artist={track.artist} className={`${s.miniArtist} ellipsis`} />
          ) : (
            <div className={`${s.miniArtist} ellipsis`}>{canAdd ? "Перетащите файлы или выберите трек" : "Выберите трек в библиотеке"}</div>
          )}
        </div>
        {track && (
          <>
            <button
              className={`icon-btn ${liked ? "on" : ""} ${s.hideSm}`}
              onClick={() => useLibrary.getState().toggleLike(track.id)}
              aria-pressed={liked}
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
        <button className={`icon-btn ${s.gb} ${shuffle ? "on" : ""} ${s.hideSm}`} onClick={P.toggleShuffle} aria-pressed={shuffle} title="Перемешать">
          <Icon name="shuffle" size={18} />
        </button>
        <button className={`icon-btn ${s.gb} ${s.hideSm}`} onClick={() => P.prev()} title="Предыдущий" disabled={!track}>
          <Icon name="prev" />
        </button>
        <button className={`play-btn ${s.gb} ${s.gbPlay}`} onClick={startFlow} title={track ? playLabel : "Все треки вперемешку"}>
          <PlayIcon size={22} />
        </button>
        <button className={`icon-btn ${s.gb} ${s.hideSm}`} onClick={() => P.next()} title="Следующий">
          <Icon name="next" />
        </button>
        <button className={`icon-btn ${s.gb} ${repeat !== "off" ? "on" : ""} ${s.hideSm}`} onClick={P.cycleRepeat} title="Повтор">
          <Icon name={repeat === "one" ? "repeat-one" : "repeat"} size={18} />
        </button>
        <button className={`icon-btn ${queueOpen ? "on" : ""} ${s.showSm}`} onClick={() => useUI.getState().setQueueOpen(!queueOpen)} title="Очередь">
          <Icon name="queue" />
        </button>
      </div>

      <div className={s.miniRight}>
        <button className={`icon-btn ${queueOpen ? "on" : ""}`} onClick={() => useUI.getState().setQueueOpen(!queueOpen)} title="Очередь">
          <Icon name="queue" />
        </button>
        <button className="icon-btn" onClick={openFull} title="Текст и полный экран (F)" disabled={!track}>
          <Icon name="lyrics-t" />
        </button>
        <Volume />
      </div>

      {menu.anchor && track && <TrackMenu track={track} anchor={menu.anchor} onClose={menu.close} />}
    </div>
  );
}
