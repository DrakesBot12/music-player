"use client";
// Клавиши редактора наклеек; остальное (пробел — пауза) работает как обычно.
import { useEffect, useRef } from "react";

export function useEditorKeys(k: {
  /** Наклейка выбрана */
  chosen: boolean;
  unselect: () => void;
  close: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => void;
  remove: () => void;
  /** Подвинуть на столько пикселей */
  nudge: (x: number, y: number) => void;
  /** Приблизить во столько раз; 0 — показать целиком */
  zoomBy: (times: number) => void;
}) {
  const onKey = (e: KeyboardEvent) => {
    const on = e.target as HTMLElement;
    const ctrl = e.ctrlKey || e.metaKey;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      stop();
      if (k.chosen) k.unselect();
      else k.close();
      return;
    }
    if (on.closest("input:not([type=range]):not([type=color])")) return;
    if (ctrl && (e.code === "KeyZ" || e.code === "KeyY")) {
      stop();
      if (e.code === "KeyY" || e.shiftKey) k.redo();
      else k.undo();
      return;
    }
    if (ctrl && ["Equal", "NumpadAdd", "Minus", "NumpadSubtract", "Digit0", "Numpad0"].includes(e.code)) {
      stop();
      k.zoomBy(/0$/.test(e.code) ? 0 : /Equal|Add/.test(e.code) ? 1.4 : 1 / 1.4);
      return;
    }
    // под редактором ничего не открываем и треки не листаем
    if (e.code === "KeyF" || (e.shiftKey && e.key.startsWith("Arrow") && !k.chosen)) return stop();
    if (!k.chosen || on.closest("input")) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      stop();
      k.remove();
    } else if (ctrl && e.code === "KeyD") {
      stop();
      k.copy();
    } else if (e.key.startsWith("Arrow")) {
      stop();
      const d = e.shiftKey ? 10 : 2;
      k.nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0);
    }
  };
  const key = useRef(onKey);
  useEffect(() => {
    key.current = onKey;
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => key.current(e);
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);
}
