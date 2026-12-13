"use client";
import { useLayoutEffect, useRef } from "react";

/** Мягкая пружина почти без отскока (затухание 0,82) — та же, что --spring в CSS. */
const SPRING_LINEAR =
  "linear(0, 0.0312, 0.1077, 0.2088, 0.3198, 0.4308, 0.5354, 0.6296, 0.7118, 0.7814, 0.8389, 0.8853, 0.9218, 0.9498, 0.9708, 0.9859, 0.9965, 1.0035, 1.0078, 1.0101, 1.011, 1.011, 1.0103, 1.0093, 1.008, 1.0068, 1.0056, 1.0045, 1.0035, 1.0027, 1.002, 1.0015, 1)";
const spring = () =>
  typeof CSS !== "undefined" && CSS.supports("transition-timing-function", SPRING_LINEAR) ? SPRING_LINEAR : "cubic-bezier(0.2, 0.9, 0.25, 1)";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Место элемента без учёта текущих анимаций (transform на него не влияет) */
function box(el: HTMLElement): Box {
  let x = 0;
  let y = 0;
  let n: HTMLElement | null = el;
  while (n && !n.dataset.motionRoot) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
const cx = (b: Box) => b.x + b.w / 2;
const cy = (b: Box) => b.y + b.h / 2;

const DUR = 680;
/** Обрезка колонки слева по x (px, в её собственных координатах): всё левее — не рисуется */
const clipFrom = (x: number) => `polygon(${x}px -100%, 300% -100%, 300% 300%, ${x}px 300%)`;

/**
 * Обложка ↔ текст (или история) в полноэкранном плеере.
 * Обложка пружиной переезжает из центра влево и обратно; правая колонка выезжает из-под обложки
 * на своё место (на обложку не наползает). Исчезает так же — уезжает под обложку.
 * root — общий родитель (data-motion-root), side — блок с обложкой, col — правая колонка.
 */
export function useSplitMotion(split: boolean, enabled: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  const last = useRef<{ split: boolean; side: Box | null; colEl: HTMLDivElement | null; col: Box | null }>({ split, side: null, colEl: null, col: null });

  useLayoutEffect(() => {
    const prev = last.current;
    const sideEl = side.current;
    const colEl = col.current;
    const now = { split, side: sideEl ? box(sideEl) : null, colEl, col: colEl ? box(colEl) : null };
    last.current = now;
    if (prev.split === split || !enabled || !now.side || !prev.side) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const easing = spring();

    // Обложка и колонка едут одной пружиной одинаковой длины, поэтому правый край обложки и левый край
    // колонки меняются в лад — колонку можно обрезать ровно по краю обложки: текст выходит из-под неё
    // и никогда на неё не наползает.
    const dx = cx(prev.side) - cx(now.side);
    const dy = cy(prev.side) - cy(now.side);
    const k = prev.side.w / Math.max(1, now.side.w);
    sideEl!.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${k})` }, { transform: "none" }], { duration: DUR, easing });
    const right0 = prev.side.x + prev.side.w;
    const right1 = now.side.x + now.side.w;

    if (split && colEl && now.col) {
      // появляется: из-под обложки (из её середины) — на своё место; первую половину — невидимо
      const tx = cx(prev.side) - cx(now.col);
      const ty = cy(prev.side) - cy(now.col);
      colEl.animate(
        [
          { transform: `translate(${tx}px, ${ty}px)`, clipPath: clipFrom(right0 - (now.col.x + tx)) },
          { transform: "none", clipPath: clipFrom(right1 - now.col.x) },
        ],
        { duration: DUR, easing },
      );
      colEl.animate([{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }], { duration: DUR, easing: "ease-out" });
    } else if (!split && prev.colEl && prev.col && root.current) {
      // исчезает: прежняя колонка (React её уже убрал) на миг возвращается призраком и уходит под обложку
      const ghost = prev.colEl;
      Object.assign(ghost.style, {
        position: "absolute",
        margin: "0", // место уже посчитано вместе с отступом
        left: `${prev.col.x}px`,
        top: `${prev.col.y}px`,
        width: `${prev.col.w}px`,
        height: `${prev.col.h}px`,
        pointerEvents: "none",
        zIndex: "0",
      });
      root.current.appendChild(ghost);
      const tx = cx(now.side) - cx(prev.col);
      const ty = cy(now.side) - cy(prev.col);
      const a = ghost.animate(
        [
          { transform: "none", clipPath: clipFrom(right0 - prev.col.x) },
          { transform: `translate(${tx}px, ${ty}px)`, clipPath: clipFrom(right1 - (prev.col.x + tx)) },
        ],
        { duration: DUR, easing, fill: "forwards" },
      );
      ghost.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], { duration: DUR, easing: "ease-in", fill: "forwards" });
      a.onfinish = a.oncancel = () => ghost.remove();
    }
  });

  return { root, side, col };
}
