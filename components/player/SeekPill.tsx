"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";
import type { Track } from "@/lib/types";
import { TrackTitle } from "../track/TrackTitle";
import { fmt, usePointerSeek } from "./seek";
import s from "./player.module.css";

/**
 * Широкая «таблетка» с названием, как в ЯМ: пройденная часть подсвечена,
 * нажатие и перетаскивание перематывают, над курсором — «00:29 / 03:14».
 * Название — ссылка на альбом (или меню, если трек в нескольких местах).
 */
export function SeekPill({ track }: { track: Track }) {
  const { ref, dragRef, drag, duration, dur, timeAt, handlers } = usePointerSeek();
  const fill = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const d = engine.duration || duration;
      const t = dragRef.current ?? engine.time();
      if (fill.current) fill.current.style.transform = `scaleX(${d ? Math.min(1, t / d) : 0})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [duration, dragRef]);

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
    <div
      ref={ref}
      data-lg-glass=""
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
      aria-valuemax={duration}
      aria-valuenow={Math.round(drag ?? 0)}
    >
      <div className={s.pillClip}>
        <div ref={fill} className={s.pillFill} />
      </div>
      <TrackTitle track={track} className={`${s.pillTitle} ellipsis`} />
      <div ref={tip} className={s.pillTip} />
    </div>
  );
}
