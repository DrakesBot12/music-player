"use client";
import { useRef, type PointerEvent, type RefObject } from "react";

const OUT = 200;

/**
 * Шторка снизу: тянут за ручку. Вверх — раскрывается, пока есть что показать, вниз — закрывается.
 * leave — уехать вниз и закрыться (для нажатия мимо и по пункту).
 */
export function useSheetDrag(boxRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const drag = useRef<{ y: number; h: number; t: number } | null>(null);
  const leaving = useRef(false);

  const leave = () => {
    const el = boxRef.current;
    if (!el || leaving.current) return;
    leaving.current = true;
    const a = el.animate([{ transform: getComputedStyle(el).transform }, { transform: "translateY(calc(100% + 40px))" }], { duration: OUT, easing: "ease-in", fill: "forwards" });
    a.finished.then(onClose, onClose);
  };

  const end = (e: PointerEvent) => {
    const d = drag.current;
    const el = boxRef.current;
    drag.current = null;
    if (!d || !el) return;
    const dy = e.clientY - d.y;
    const speed = dy / Math.max(1, performance.now() - d.t); // px/мс
    if (dy > Math.min(120, d.h * 0.35) || (speed > 0.6 && dy > 30)) return leave();
    el.style.transition = "transform 0.25s var(--ease-out, ease-out)";
    el.style.transform = "";
  };

  return {
    leave,
    handle: {
      onPointerDown(e: PointerEvent) {
        const el = boxRef.current;
        if (!el) return;
        drag.current = { y: e.clientY, h: el.offsetHeight, t: performance.now() };
        el.style.transition = "none";
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: PointerEvent) {
        const d = drag.current;
        const el = boxRef.current;
        if (!d || !el) return;
        const dy = e.clientY - d.y;
        if (dy >= 0) {
          el.style.transform = `translateY(${dy}px)`;
          return;
        }
        // вверх: сначала открываем спрятанное, дальше чуть пружиним
        const list = el.querySelector<HTMLElement>("[data-sheet-list]");
        const hidden = list ? Math.max(0, list.scrollHeight - list.clientHeight) : 0;
        const room = Math.max(0, Math.min(window.innerHeight * 0.92, el.offsetHeight + hidden) - d.h);
        const grow = Math.min(-dy, room);
        if (grow > 0) {
          el.style.maxHeight = "none";
          el.style.height = `${d.h + grow}px`;
        }
        el.style.transform = `translateY(${Math.max(-14, (dy + grow) * 0.15)}px)`;
      },
      onPointerUp: end,
      onPointerCancel: end,
    },
  };
}
