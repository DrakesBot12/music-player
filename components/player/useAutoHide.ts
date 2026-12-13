"use client";
import { useEffect, useRef, useState } from "react";

/** Кнопки и курсор прячутся, пока ничего не трогают; возвращает, видны ли они */
export function useAutoHide(autoHide: boolean, wallpaper: boolean) {
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!autoHide) return;
    const show = () => {
      setChrome(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setChrome(false), wallpaper ? 2500 : 3000);
    };
    show();
    const evs = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, show, { passive: true }));
    return () => {
      evs.forEach((e) => window.removeEventListener(e, show));
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setChrome(true);
    };
  }, [autoHide, wallpaper]);
  return chrome;
}
