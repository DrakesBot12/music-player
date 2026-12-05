"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";
import { fmt, usePointerSeek } from "./seek";
import s from "./player.module.css";

/**
 * Полоса прогресса: плавно едет через requestAnimationFrame, перетаскивается мышью и пальцем.
 * timesOnHover — время под полосой видно только при наведении на блок (как в ЯМ в режиме текста).
 */
export function ProgressBar({
  showTimes = true,
  compact = false,
  timesOnHover = false,
  collapse = false,
}: {
  showTimes?: boolean;
  compact?: boolean;
  timesOnHover?: boolean;
  /** Скрытое время не занимает места (плашка с фоном не стоит пустой высокой) */
  collapse?: boolean;
}) {
  const { ref: bar, dragRef, drag, duration, handlers } = usePointerSeek();
  const fill = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const cur = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const d = engine.duration || duration;
      const t = dragRef.current ?? engine.time();
      const p = d ? Math.min(1, t / d) : 0;
      if (fill.current) fill.current.style.transform = `scaleX(${p})`;
      if (thumb.current) thumb.current.style.left = `${p * 100}%`;
      if (cur.current) cur.current.textContent = fmt(t);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [duration, dragRef]);

  return (
    <div className={`${s.progress} ${compact ? s.progressCompact : ""} ${timesOnHover ? s.progressHover : ""} ${collapse ? s.progressCollapse : ""} ${drag != null ? s.progressActive : ""}`}>
      <div
        ref={bar}
        className={`${s.bar} ${drag != null ? s.barDrag : ""}`}
        {...handlers}
        role="slider"
        aria-label="Позиция"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={Math.round(drag ?? 0)}
      >
        <div className={s.barInner}>
          <div className={s.barTrack}>
            <div ref={fill} className={s.barFill} />
          </div>
          <div ref={thumb} className={s.barThumb} />
        </div>
      </div>
      {showTimes && (
        <div className={s.times}>
          <span ref={cur}>00:00</span>
          <span>{fmt(duration)}</span>
        </div>
      )}
    </div>
  );
}
