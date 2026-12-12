"use client";
import { useEffect, useRef } from "react";
import { usePlayer } from "@/store/player";

const MIN_DX = 70; // столько пикселей вбок — и это свайп, а не случайное касание

/**
 * Свайп влево — следующий трек, вправо — предыдущий (телефон, экран с текстом).
 * Пока палец едет, содержимое сдвигается за ним; вертикальные жесты не трогаем.
 */
export function useSwipeTrack(pick?: (root: HTMLElement) => HTMLElement | null, enabled = true) {
  const st = useRef<{ x: number; y: number; dx: number; horiz: boolean | null; el: HTMLElement } | null>(null);
  /** Когда был свайп: «клик» сразу после него не считается нажатием */
  const swipedAt = useRef(0);

  const reset = (el: HTMLElement) => {
    el.style.transition = "transform 0.28s var(--ease-out, ease-out), opacity 0.28s ease";
    el.style.transform = "";
    el.style.opacity = "";
  };

  // Повернули экран посреди жеста — обработчики сняты, touchend не придёт: возвращаем блок на место.
  useEffect(() => {
    if (!enabled) return;
    return () => {
      if (st.current) reset(st.current.el);
      st.current = null;
    };
  }, [enabled]);

  return {
    onTouchStart(e: React.TouchEvent<HTMLElement>) {
      if (e.touches.length !== 1) return;
      // перемотка, ползунки и поля ввода — свои жесты
      if ((e.target as HTMLElement).closest('[role="slider"], input, textarea, select, [data-noswipe]')) return;
      const t = e.touches[0];
      // за пальцем едет весь блок или его часть (pick) — например, только обложка с названием в плеере
      st.current = { x: t.clientX, y: t.clientY, dx: 0, horiz: null, el: pick?.(e.currentTarget) ?? e.currentTarget };
    },
    onTouchMove(e: React.TouchEvent<HTMLElement>) {
      const s = st.current;
      if (!s) return;
      const t = e.touches[0];
      const dx = t.clientX - s.x;
      const dy = t.clientY - s.y;
      // направление решаем один раз, после первых 10 пикселей
      if (s.horiz == null && Math.hypot(dx, dy) > 10) s.horiz = Math.abs(dx) > Math.abs(dy) * 1.4;
      if (!s.horiz) return;
      s.dx = dx;
      s.el.style.transition = "none";
      s.el.style.transform = `translateX(${dx * 0.55}px)`;
      s.el.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 500));
    },
    onTouchEnd() {
      const s = st.current;
      st.current = null;
      if (!s || !s.horiz) return;
      reset(s.el);
      if (Math.abs(s.dx) < MIN_DX) return;
      swipedAt.current = performance.now();
      const P = usePlayer.getState();
      if (s.dx < 0) P.next();
      else P.prev();
    },
    onTouchCancel() {
      const s = st.current;
      st.current = null;
      if (s) reset(s.el);
    },
    /** После свайпа «клик» (по плашке трека или строке) не срабатывает */
    onClickCapture(e: React.MouseEvent) {
      if (performance.now() - swipedAt.current > 500) return;
      swipedAt.current = 0;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
