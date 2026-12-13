"use client";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

/** Кнопки на обложке на сенсорном экране: показать касанием, спрятать касанием мимо или через 4 с */
export function useCoverTouch() {
  // сенсорный экран: наведения нет — кнопки на обложке показывает касание, прячет касание мимо них или пауза 4 с
  const [ccTouch, setCcTouch] = useState(false);
  const ccTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // касание, которое показало кнопки, ничего не нажимает (браузер шлёт click уже по проявившейся кнопке)
  const ccSwallow = useRef(false);
  const ccSwallowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCoverTouch = (e: PointerEvent) => {
    ccSwallow.current = false;
    if (ccSwallowTimer.current) clearTimeout(ccSwallowTimer.current);
    if (e.pointerType === "mouse") return;
    if (ccTimer.current) clearTimeout(ccTimer.current);
    const onButton = !!(e.target as Element).closest("button, [data-lg-glass]");
    if (ccTouch && !onButton) {
      setCcTouch(false);
      return;
    }
    if (!ccTouch) {
      ccSwallow.current = true;
      // свайп или долгое касание клика не дают — не съесть потом чужой
      ccSwallowTimer.current = setTimeout(() => (ccSwallow.current = false), 1000);
    }
    setCcTouch(true);
    ccTimer.current = setTimeout(() => setCcTouch(false), 4000);
  };
  const onCoverClick = (e: MouseEvent) => {
    if (!ccSwallow.current || e.detail === 0) return; // detail 0 — нажали с клавиатуры
    ccSwallow.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => () => {
    if (ccTimer.current) clearTimeout(ccTimer.current);
    if (ccSwallowTimer.current) clearTimeout(ccSwallowTimer.current);
  }, []);

  return { shown: ccTouch, on: { onPointerDown: onCoverTouch, onClickCapture: onCoverClick } };
}
