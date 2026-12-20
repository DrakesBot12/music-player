"use client";
import { useEffect } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player/index";
import { useLibrary } from "@/store/library/index";
import { hasLayer } from "../../ui/backLayers";
import { useUI } from "@/store/ui";

/** Пробел — пауза, ←/→ — перемотка 5 с, Shift+←/→ — трек, ↑/↓ — громкость, M — звук, L — лайк, F — полный экран, Ctrl+K — быстрая команда. */
export function Hotkeys() {
  useEffect(() => {
    // Чем пользовались последним — мышью (касанием) или Tab. :focus-visible не годится:
    // Chrome включает его у нажатой мышью кнопки при первой же клавише.
    let byTab = false;
    const onPointer = () => {
      byTab = false;
    };
    const onTab = (e: KeyboardEvent) => {
      if (e.key === "Tab") byTab = true;
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // и из поля ввода тоже; поверх другого окна не открываем
      if (e.code === "KeyK" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const ui = useUI.getState();
        if (ui.palette) ui.setPalette(false);
        else if (!document.querySelector('[aria-modal="true"]')) ui.setPalette(true);
        return;
      }
      if (t.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.defaultPrevented) return; // клавишу уже обработал сам элемент (ссылка-название, полоса)
      // в открытом меню стрелки, пробел и Esc — его собственные
      if (t.closest("[role=menu]")) return;
      // В редакторе синхронизации пробел и стрелки заняты.
      if (useUI.getState().panel === "sync") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // зажатая клавиша не должна щёлкать паузой, лайком или треками
      if (e.repeat && (e.shiftKey || !e.code.startsWith("Arrow"))) {
        if (e.code === "Space") e.preventDefault();
        return;
      }
      // До кнопки дошли клавишей Tab — пробел нажимает её. После щелчка мышью фокус тоже
      // остаётся на кнопке, но там пробел — по-прежнему пауза.
      if (e.code === "Space" && byTab && t.closest("button, [role=button]")) return;
      const P = usePlayer.getState();
      switch (e.code) {
        case "Space":
          e.preventDefault();
          P.toggle();
          break;
        case "ArrowRight":
          e.preventDefault();
          if (e.shiftKey) P.next();
          else P.seek(engine.currentTime + 5);
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (e.shiftKey) P.prev();
          else P.seek(engine.currentTime - 5);
          break;
        case "ArrowUp":
          e.preventDefault();
          P.setVolume(Math.min(1, P.volume + 0.05));
          break;
        case "ArrowDown":
          e.preventDefault();
          P.setVolume(Math.max(0, P.volume - 0.05));
          break;
        case "KeyM":
          P.toggleMute();
          break;
        case "KeyL": {
          const id = P.currentId();
          if (id) useLibrary.getState().toggleLike(id);
          break;
        }
        case "KeyF":
          if (P.currentId()) useUI.getState().setFullscreen(!useUI.getState().fullscreen);
          break;
        case "Escape": {
          if (hasLayer()) break; // Esc закрывает меню или окно, а не плеер под ним
          const ui = useUI.getState();
          if (ui.wallpaper) ui.setWallpaper(false);
          else if (ui.panel) ui.setPanel(null);
          else if (ui.queueOpen) ui.setQueueOpen(false);
          else if (ui.fullscreen) ui.setFullscreen(false);
          break;
        }
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onTab, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onTab, true);
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return null;
}
