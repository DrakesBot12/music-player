"use client";
import { useEffect, useState } from "react";

/** Как в ЯМ: если пару секунд ничего не трогают, уже спетые строки прячутся. */
export function useIdle() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3500);
    };
    const evs = ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    timer = setTimeout(() => setIdle(true), 3500);
    return () => {
      clearTimeout(timer);
      evs.forEach((e) => window.removeEventListener(e, wake));
    };
  }, []);
  return idle;
}
