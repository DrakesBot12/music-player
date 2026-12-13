"use client";
import { useEffect, useRef } from "react";

const HOLD_MS = 480;
const DOUBLE_MS = 280;
/** Палец всегда чуть дрожит: сдвиг меньше этого — ещё касание */
const STILL_PX = 8;

/**
 * Жесты пальцем по таблетке: двойное касание и удержание. Обычное касание (например, по названию —
 * это ссылка) срабатывает чуть позже, когда ясно, что второго не будет. Мышь не трогаем.
 */
export function usePillGestures({ onDouble, onHold }: { onDouble: () => void; onHold: (el: HTMLElement) => void }) {
  const st = useRef({ x: 0, y: 0, touch: false, moved: false, held: false, pass: false, hold: 0, tap: 0 });
  useEffect(() => {
    const g = st.current;
    return () => {
      clearTimeout(g.hold);
      clearTimeout(g.tap);
    };
  }, []);
  return {
    onPointerDownCapture(e: React.PointerEvent<HTMLElement>) {
      const g = st.current;
      clearTimeout(g.hold);
      g.touch = e.pointerType !== "mouse";
      if (!g.touch) return;
      Object.assign(g, { x: e.clientX, y: e.clientY, moved: false, held: false });
      const el = e.currentTarget;
      g.hold = window.setTimeout(() => {
        g.held = true;
        navigator.vibrate?.(12);
        onHold(el);
      }, HOLD_MS);
    },
    onPointerMoveCapture(e: React.PointerEvent<HTMLElement>) {
      const g = st.current;
      if (!g.touch || g.moved || Math.hypot(e.clientX - g.x, e.clientY - g.y) < STILL_PX) return;
      g.moved = true;
      clearTimeout(g.hold);
    },
    onPointerUpCapture() {
      clearTimeout(st.current.hold);
    },
    onPointerCancelCapture() {
      clearTimeout(st.current.hold);
    },
    /** Долгое нажатие на Android вызывает ещё и меню браузера */
    onContextMenu(e: React.MouseEvent) {
      if (st.current.touch) e.preventDefault();
    },
    onClickCapture(e: React.MouseEvent<HTMLElement>) {
      const g = st.current;
      if (!g.touch || g.pass) return;
      e.preventDefault();
      e.stopPropagation();
      if (g.held || g.moved) return;
      if (g.tap) {
        clearTimeout(g.tap);
        g.tap = 0;
        onDouble();
        return;
      }
      const target = e.target as HTMLElement;
      g.tap = window.setTimeout(() => {
        g.tap = 0;
        g.pass = true;
        target.click();
        g.pass = false;
      }, DOUBLE_MS);
    },
  };
}
