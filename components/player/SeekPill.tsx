"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";
import { fmt, usePointerSeek } from "./seek";
import s from "./player.module.css";

/**
 * Широкая «таблетка» с названием, как в ЯМ: пройденная часть подсвечена,
 * нажатие и перетаскивание перематывают, над курсором — «00:29 / 03:14».
 */
export function SeekPill({ title }: { title: string }) {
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
  const moveTip = (clientX: number) => {
    const el = ref.current;
    const t = tip.current;
    if (!el || !t) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(r.width, clientX - r.left));
    t.style.left = `${x}px`;
    t.textContent = `${fmt(timeAt(clientX))} / ${fmt(dur())}`;
  };

  return (
    <div
      ref={ref}
      className={`${s.pill} ${drag != null ? s.pillDrag : ""}`}
      {...handlers}
      onPointerMove={(e) => {
        handlers.onPointerMove(e);
        moveTip(e.clientX);
      }}
      onPointerEnter={(e) => moveTip(e.clientX)}
      role="slider"
      aria-label="Перемотка"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Math.round(drag ?? 0)}
    >
      <div className={s.pillClip}>
        <div ref={fill} className={s.pillFill} />
      </div>
      <span className={`${s.pillTitle} ellipsis`}>{title}</span>
      <div ref={tip} className={s.pillTip} />
    </div>
  );
}
