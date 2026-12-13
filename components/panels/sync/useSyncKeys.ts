"use client";
// Клавиши редактора синхронизации.
import { useEffect } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";

export function useSyncKeys({
  tap,
  untap,
  undo,
  redo,
  step,
  playing,
  away,
}: {
  tap: () => void;
  untap: () => void;
  undo: () => void;
  redo: () => void;
  /** Курсор на строку ниже или выше */
  step: (by: 1 | -1) => void;
  playing: boolean;
  /** Играет другой трек: время чужое, тапы и перемотка выключены */
  away: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = !!el.closest("input, textarea, select");
      if (el.closest("[role=menu]")) return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
        if (typing) return;
        e.preventDefault();
        redo();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      // Иначе пробел ещё и «нажмёт» кнопку, на которой фокус.
      if (el.tagName === "BUTTON") el.blur();
      const P = usePlayer.getState();
      switch (e.code) {
        case "Space":
          e.preventDefault();
          if (away) break;
          if (!playing) P.play();
          else tap();
          break;
        case "Backspace":
          e.preventDefault();
          untap();
          break;
        case "Enter":
          e.preventDefault();
          P.toggle();
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (away) break;
          P.seek(engine.currentTime - (e.shiftKey ? 5 : 2));
          break;
        case "ArrowRight":
          e.preventDefault();
          if (away) break;
          P.seek(engine.currentTime + (e.shiftKey ? 5 : 2));
          break;
        case "ArrowUp":
          e.preventDefault();
          step(-1);
          break;
        case "ArrowDown":
          e.preventDefault();
          step(1);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tap, untap, undo, redo, step, playing, away]);
}
