"use client";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { TrackMenu } from "../track/TrackMenu";
import { TrackTitle } from "../track/TrackTitle";
import type { MenuAnchor } from "../ui/Menu";
import { Icon } from "../ui/Icon";
import { usePillGestures } from "./usePillGestures";
import { fmt, usePointerSeek } from "./seek";
import { playheadTime, setSliderTime, usePlayhead } from "./usePlayhead";
import s from "./player.module.css";

/**
 * Широкая «таблетка» с названием, как в ЯМ: пройденная часть подсвечена,
 * нажатие и перетаскивание перематывают, над курсором — «00:29 / 03:14».
 * Название — ссылка на альбом (или меню, если трек в нескольких местах).
 * Пальцем: двойное касание — «нравится», удержание — меню трека.
 */
export function SeekPill({ track }: { track: Track }) {
  const { ref, dragRef, drag, duration, dur, timeAt, handlers, onKeyDown } = usePointerSeek({ touchTap: false });
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  /** Сердце поверх названия; n меняется с каждым двойным касанием, чтобы анимация шла заново */
  const [pop, setPop] = useState<{ n: number; on: boolean } | null>(null);
  const gestures = usePillGestures({
    onDouble: () => {
      useLibrary.getState().toggleLike(track.id);
      const on = useLibrary.getState().data.liked.includes(track.id);
      setPop((p) => ({ n: (p?.n ?? 0) + 1, on }));
    },
    onHold: (el) => {
      handlers.onPointerCancel();
      const { left, right, top, bottom } = el.getBoundingClientRect();
      setMenu({ x: left, y: bottom, rect: { left, right, top, bottom }, place: "above" });
    },
  });
  const fill = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  usePlayhead(() => {
    const d = engine.duration || duration;
    const t = playheadTime(dragRef.current);
    if (fill.current) fill.current.style.transform = `scaleX(${d ? Math.min(1, t / d) : 0})`;
    setSliderTime(ref.current, t, d);
  }, drag != null);

  /** Подсказка едет за курсором и показывает время под ним. */
  const moveTip = (clientX: number, target?: EventTarget) => {
    const el = ref.current;
    const t = tip.current;
    if (!el || !t) return;
    // над названием-ссылкой подсказка со временем не нужна
    t.style.visibility = drag == null && (target as HTMLElement | undefined)?.closest?.("[role=link]") ? "hidden" : "";
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    t.style.left = `${x}px`;
    t.textContent = `${fmt(timeAt(clientX))} / ${fmt(dur())}`;
  };

  return (
    <>
    <div
      ref={ref}
      data-lg-glass=""
      {...gestures}
      className={`${s.pill} ${drag != null ? s.pillDrag : ""}`}
      {...handlers}
      onPointerMove={(e) => {
        handlers.onPointerMove(e);
        moveTip(e.clientX, e.target);
      }}
      onPointerEnter={(e) => moveTip(e.clientX, e.target)}
      role="slider"
      aria-label="Перемотка"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
        aria-valuenow={0}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div className={s.pillClip}>
        <div ref={fill} className={s.pillFill} />
      </div>
      <TrackTitle track={track} className={`${s.pillTitle} ellipsis`} />
      {pop && (
        <span key={pop.n} className={s.pillPop} aria-hidden>
          <Icon name={pop.on ? "heart-fill" : "heart-off"} size={30} />
        </span>
      )}
      <div ref={tip} className={s.pillTip} />
    </div>
    {menu && <TrackMenu track={track} anchor={menu} onClose={() => setMenu(null)} />}
    </>
  );
}
