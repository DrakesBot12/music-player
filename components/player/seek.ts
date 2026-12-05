"use client";
import { useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";

/** Время как в ЯМ: 01:59 (часы — 1:02:03). */
export function fmt(t: number | undefined) {
  if (!t || !Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(Math.floor(t % 60)).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${String(m).padStart(2, "0")}:${sec}`;
}

/**
 * Перемотка перетаскиванием по элементу-полосе (мышь и палец).
 * Пока тянем, время только показывается, перематываем при отпускании.
 */
export function usePointerSeek() {
  const duration = usePlayer((p) => p.duration);
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const dur = () => engine.duration || duration;
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * dur();
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = timeAt(e.clientX);
      setDrag(dragRef.current);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragRef.current == null) return;
      dragRef.current = timeAt(e.clientX);
      setDrag(dragRef.current);
    },
    onPointerUp: () => {
      if (dragRef.current != null) usePlayer.getState().seek(dragRef.current);
      dragRef.current = null;
      setDrag(null);
    },
    onPointerCancel: () => {
      dragRef.current = null;
      setDrag(null);
    },
  };

  return { ref, dragRef, drag, duration, dur, timeAt, handlers };
}
