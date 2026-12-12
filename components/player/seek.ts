"use client";
import { useEffect, useRef, useState } from "react";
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
 * Кнопки и ссылки внутри работают как обычно, нажатие перематывает в эту точку. touchTap: false — пальцем перематывать
 * только движением вбок, простое касание ничего не делает (аудит B-05).
 * Вертикальный жест пальцем отдаём прокрутке страницы.
 */
export function usePointerSeek({ touchTap = true, enabled = true }: { touchTap?: boolean; enabled?: boolean } = {}) {
  const duration = usePlayer((p) => p.duration);
  const ref = useRef<HTMLDivElement>(null);
  const dragRef = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; moved: boolean; touch: boolean } | null>(null);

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

  // Перемотку выключили посреди перетаскивания (экран стал узким) — pointerup уже не придёт.
  useEffect(() => {
    if (!enabled) return;
    return () => {
      start.current = null;
      dragRef.current = null;
      setDrag(null);
    };
  }, [enabled]);

  /** Полоса с клавиатуры: стрелки — 5 с, PageUp/PageDown — 30 с, Home/End — начало и конец. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !dur()) return;
    const step: Record<string, number> = { ArrowLeft: -5, ArrowRight: 5, PageDown: -30, PageUp: 30 };
    const to = e.key === "Home" ? 0 : e.key === "End" ? dur() - 1 : step[e.key] ? engine.currentTime + step[e.key] : null;
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation();
    usePlayer.getState().seek(Math.max(0, to));
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const own = (e.target as HTMLElement).closest(OWN);
      if (own && own !== e.currentTarget) return;
      const touch = e.pointerType !== "mouse";
      start.current = { x: e.clientX, y: e.clientY, moved: false, touch };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      // мышью — сразу показываем, куда перемотаем; пальцем — только когда поведёт вбок
      if (!touch) {
        dragRef.current = timeAt(e.clientX);
        setDrag(dragRef.current);
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s) return;
      if (!s.moved && Math.hypot(e.clientX - s.x, e.clientY - s.y) > DRAG_PX) {
        // пальцем повели вверх-вниз — это прокрутка, не перемотка
        if (s.touch && Math.abs(e.clientY - s.y) > Math.abs(e.clientX - s.x)) return end();
        s.moved = true;
      }
      if (s.touch && !s.moved) return;
      dragRef.current = timeAt(e.clientX);
      setDrag(dragRef.current);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const s = start.current;
      if (!s) return;
      if (s.touch && !s.moved) {
        if (!touchTap) return end();
        dragRef.current = timeAt(e.clientX);
      }
      if (dragRef.current != null && dur() > 0) usePlayer.getState().seek(dragRef.current);
      end();
    },
    onPointerCancel: end,
    onLostPointerCapture: end,
  };

  return { ref, dragRef, drag, duration, dur, timeAt, handlers, onKeyDown };
}
