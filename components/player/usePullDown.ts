"use client";
import { useEffect, type RefObject } from "react";
import { useUI } from "@/store/ui";

const FAR = 120; // столько пикселей вниз — и плеер закрывается
const FLICK = 0.5; // или быстрый взмах, пикселей в миллисекунду

/**
 * Телефон: полный экран тянут вниз и закрывают, как в ЯМ. Берётся за верхнюю строку, плашку над текстом
 * ([data-pull]) и за весь экран обложки, если он пролистан до верха.
 */
export function usePullDown(rootRef: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !enabled) return;
    let from: { x: number; y: number; at: number; dy: number; on: boolean } | null = null;

    /** Плеер темнеет вместе с пальцем: внизу экрана почти чёрный */
    const shade = (k: number) => el.style.setProperty("--pull", k.toFixed(3));
    const drop = () => {
      from = null;
      if (el.dataset.pulled) {
        el.dataset.pulled = "go";
        shade(useUI.getState().fullscreen ? 0 : 0.85);
      }
      el.style.transition = "";
      el.style.transform = "";
      // углы остаются скруглёнными, пока плеер едет
      setTimeout(() => {
        if (from?.on) return;
        delete el.dataset.pulled;
        el.style.removeProperty("--pull");
      }, 520);
    };
    const start = (e: TouchEvent) => {
      const at = e.target as HTMLElement;
      if (from?.on) return;
      from = null;
      if (e.touches.length !== 1 || at.closest('[role="slider"], input, textarea, select')) return;
      const scroller = at.closest<HTMLElement>("[data-pull-scroll]");
      if (!at.closest("[data-pull]") && !(scroller && scroller.scrollTop <= 0)) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, dy: 0, on: false };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      if (!from.on) {
        if (Math.hypot(dx, dy) < 4) return;
        // вбок — листают обложки, вверх — прокрутка
        if (dy <= Math.abs(dx)) return void (from = null);
        from.on = true;
        el.dataset.pulled = "hold";
        el.style.transition = "none";
      }
      e.preventDefault(); // иначе браузер решит, что это прокрутка, и заберёт жест
      from.dy = Math.max(0, dy);
      el.style.transform = `translate3d(0, ${from.dy}px, 0)`;
      shade(Math.min(0.85, (from.dy / window.innerHeight) * 1.2));
    };
    const end = (e: TouchEvent) => {
      const f = from;
      if (!f?.on) return void (from = null);
      const speed = f.dy / Math.max(1, e.timeStamp - f.at);
      // сперва закрываем, потом отпускаем: дальше плеер уезжает с того места, где его оставил палец
      if (e.type === "touchend" && (f.dy > FAR || (f.dy > 30 && speed > FLICK))) useUI.getState().setFullscreen(false);
      requestAnimationFrame(drop);
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
      requestAnimationFrame(drop);
    };
  }, [rootRef, enabled]);
}
