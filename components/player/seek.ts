"use client";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";

/** Время как в ЯМ: 01:59 (часы — 1:02:03). */
export function fmt(t: number | undefined) {
  if (!t || !Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(Math.floor(t % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}

/** Ничего не играет — все треки вперемешку (как кнопка «Играть» на главной). */
export function startFlow() {
  const P = usePlayer.getState();
  if (P.index >= 0) return P.toggle();
  const ids = useLibrary.getState().tracks.map((t) => t.id);
  if (!ids.length) return;
  if (!P.shuffle) P.toggleShuffle();
  P.playList(ids, Math.floor(Math.random() * ids.length));
}

/** По этим элементам внутри таблетки — их собственное действие, а не перемотка */
const OWN = "button, a, input, select, textarea, [role=link], [role=button], [role=slider], [data-noseek]";
/** Столько пикселей сдвига — и это перетаскивание, а не нажатие */
const DRAG_PX = 6;

/**
 * Перемотка перетаскиванием по элементу-полосе (мышь и палец).
 * Пока тянем, время только показывается, перематываем при отпускании.
 * Кнопки и ссылки внутри работают как обычно. tap — что делать при простом нажатии
 * (без него нажатие перематывает в эту точку).
 */
export function usePointerSeek({ tap }: { tap?: () => void } = {}) {
  const duration = usePlayer((p) => p.duration);
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const dur = () => engine.duration || duration;
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur();
  };
  const end = () => {
    start.current = null;
    dragRef.current = null;
    setDrag(null);
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const own = (e.target as HTMLElement).closest(OWN);
      if (own && own !== e.currentTarget) return;
      start.current = { x: e.clientX, y: e.clientY, moved: false };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      // мышью — сразу показываем, куда перемотаем; пальцем — только когда поведёт вбок
      if (!tap) {
        dragRef.current = timeAt(e.clientX);
        setDrag(dragRef.current);
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s) return;
      if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) > DRAG_PX) s.moved = true;
      if (tap && !s.moved) return;
      dragRef.current = timeAt(e.clientX);
      setDrag(dragRef.current);
    },
    onPointerUp: () => {
      const s = start.current;
      if (!s) return;
      if (tap && !s.moved) {
        end();
        tap();
        return;
      }
      if (dragRef.current != null && dur() > 0) usePlayer.getState().seek(dragRef.current);
      end();
    },
    onPointerCancel: end,
  };

  return { ref, dragRef, drag, duration, dur, timeAt, handlers };
}
