"use client";
import { useEffect, useRef } from "react";

/** Открылся — фокус сюда (страница под ним отключена), закрылся — туда, откуда открыли. */
export function useReturnFocus(open: boolean) {
  const fsRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const el = fsRoot.current;
    const opener = document.activeElement as HTMLElement | null;
    el?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (opener?.isConnected && opener !== document.body && (!now || now === document.body || el?.contains(now))) opener.focus({ preventScroll: true });
    };
  }, [open]);
  return fsRoot;
}
