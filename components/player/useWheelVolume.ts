"use client";
import { type RefObject, useEffect } from "react";
import { usePlayer } from "@/store/player";

/** Столько пикселей прокрутки — один шаг громкости в 1 % (щелчок колеса мыши ≈ 100 px, то есть 5 %) */
const PX = 20;

/**
 * Громкость колёсиком. Сдвиг копим: тачпад шлёт десятки мелких событий, и раньше каждое
 * меняло громкость на 5 %. Слушатель не пассивный — страница при этом не прокручивается.
 */
export function useWheelVolume(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let acc = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return; // масштаб страницы
      e.preventDefault();
      acc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      const steps = Math.trunc(acc / PX);
      if (!steps) return;
      acc -= steps * PX;
      const { volume, muted, setVolume } = usePlayer.getState();
      setVolume(Math.max(0, Math.min(1, Math.round((muted ? 0 : volume) * 100 - steps) / 100)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref]);
}
