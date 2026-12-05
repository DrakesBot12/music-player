"use client";
import { useEffect } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useUI } from "@/store/ui";

/** Пробел — пауза, ←/→ — перемотка 5 с, Shift+←/→ — трек, ↑/↓ — громкость, M — звук, L — лайк, F — полный экран. */
export function Hotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable='true']")) return;
      // В редакторе синхронизации пробел и стрелки заняты.
      if (useUI.getState().panel === "sync") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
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
          const ui = useUI.getState();
          if (ui.wallpaper) ui.setWallpaper(false);
          else if (ui.panel) ui.setPanel(null);
          else if (ui.queueOpen) ui.setQueueOpen(false);
          else if (ui.fullscreen) ui.setFullscreen(false);
          break;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
