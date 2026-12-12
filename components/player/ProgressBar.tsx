"use client";
import { useRef } from "react";
import { engine } from "@/lib/audio/engine";
import { fmt, usePointerSeek } from "./seek";
import { playheadTime, setSliderTime, usePlayhead } from "./usePlayhead";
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
  const { ref: bar, dragRef, drag, duration, handlers, onKeyDown } = usePointerSeek();
  const fill = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const cur = useRef<HTMLSpanElement>(null);

  usePlayhead(() => {
    const d = engine.duration || duration;
    const t = playheadTime(dragRef.current);
    const p = d ? Math.min(1, t / d) : 0;
    if (fill.current) fill.current.style.transform = `scaleX(${p})`;
    if (thumb.current) thumb.current.style.left = `${p * 100}%`;
    const label = fmt(t);
    if (cur.current && cur.current.textContent !== label) cur.current.textContent = label;
    setSliderTime(bar.current, t, d);
  }, drag != null);

  return (
    <div className={`${s.progress} ${compact ? s.progressCompact : ""} ${timesOnHover ? s.progressHover : ""} ${collapse ? s.progressCollapse : ""} ${drag != null ? s.progressActive : ""}`}>
      <div
        ref={bar}
        className={`${s.bar} ${drag != null ? s.barDrag : ""}`}
        {...handlers}
        role="slider"
        aria-label="Позиция"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={0}
        tabIndex={0}
        onKeyDown={onKeyDown}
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
