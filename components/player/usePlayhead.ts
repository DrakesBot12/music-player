"use client";
import { useEffect, useRef } from "react";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { fmt } from "./seek";

/**
 * Цикл кадров для полос прогресса. Крутится только пока играет музыка, тянут ползунок
 * и вкладка видна; на паузе рисует по одному кадру, когда время поменялось.
 */
export function usePlayhead(draw: () => void, dragging: boolean) {
  const playing = usePlayer((p) => p.playing);
  const fn = useRef(draw);
  useEffect(() => {
    fn.current = draw;
    draw();
  });
  useEffect(() => {
    if (!playing && !dragging) {
      // перемотка и смена трека на паузе
      return usePlayer.subscribe((s, prev) => {
        if (s.time !== prev.time || s.duration !== prev.duration || s.index !== prev.index) fn.current();
      });
    }
    let raf = 0;
    const loop = () => {
      fn.current();
      raf = document.hidden ? 0 : requestAnimationFrame(loop);
    };
    const wake = () => {
      if (!document.hidden && !raf) raf = requestAnimationFrame(loop);
    };
    wake();
    document.addEventListener("visibilitychange", wake);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [playing, dragging]);
}

/** Текущее время в aria-атрибутах полосы: пишем прямо в элемент, раз в секунду, без перерисовки. */
export function setSliderTime(el: HTMLElement | null, t: number, d: number) {
  if (!el) return;
  const now = String(Math.round(t));
  if (el.getAttribute("aria-valuenow") === now) return;
  el.setAttribute("aria-valuenow", now);
  el.setAttribute("aria-valuetext", `${fmt(t)} из ${fmt(d)}`);
}

export const playheadTime = (drag: number | null) => drag ?? engine.time();
