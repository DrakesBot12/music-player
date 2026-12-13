"use client";
// Приближение и сдвиг в редакторе наклеек.
import { useEffect, useRef, useState, type RefObject } from "react";
import { CLOSEST, FLAT, type View } from "./kit";

/** stage и room — место под редактор, size — настоящий размер кассеты или пластинки */
export function useView(stage: RefObject<HTMLDivElement | null>, room: { w: number; h: number } | null, size: { w: number; h: number }, busy: () => boolean) {
  const fit = room ? Math.min((room.w - 24) / size.w, (room.h - 40) / size.h, 1.5) : 0;
  const [seen, setSeen] = useState(FLAT);
  /** Сдвигать можно, пока точка под курсором держится на месте и край не ушёл внутрь экрана дальше 80 px */
  const held = (v: View): View => {
    const k = Math.min(CLOSEST, Math.max(1, v.k));
    if (!room || k < 1.01) return FLAT;
    const far = (full: number, see: number) => Math.max((full * fit * (k - 1)) / 2, (full * fit * k - see) / 2 + 80);
    const [mx, my] = [far(size.w, room.w), far(size.h, room.h)];
    return { k, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  const view = held(seen);
  const setView = (v: View) => setSeen(held(v));
  /** Приблизить до k так, чтобы точка под курсором осталась на месте; без неё — к середине экрана */
  const zoomTo = (k: number, on?: { clientX: number; clientY: number }) => {
    const r = stage.current?.getBoundingClientRect();
    const [cx, cy] = on && r ? [on.clientX - r.left - r.width / 2, on.clientY - r.top - r.height / 2] : [0, 0];
    const next = Math.min(CLOSEST, Math.max(1, k));
    setView({ k: next, x: cx - ((cx - view.x) * next) / view.k, y: cy - ((cy - view.y) * next) / view.k });
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (busy()) return;
    if (e.shiftKey || (e.deltaX && !e.ctrlKey)) return setView({ ...view, x: view.x - (e.deltaX || e.deltaY), y: view.y - (e.deltaX ? e.deltaY : 0) });
    // щипок на тачпаде приходит колесом с Ctrl и мелким шагом
    zoomTo(view.k * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.002)), e);
  };
  const wheel = useRef(onWheel);
  useEffect(() => {
    wheel.current = onWheel;
  });
  useEffect(() => {
    const el = stage.current;
    const on = (e: WheelEvent) => wheel.current(e);
    // React вешает колесо пассивно, а странице под редактором листаться нельзя
    el?.addEventListener("wheel", on, { passive: false });
    return () => el?.removeEventListener("wheel", on);
  }, [stage]);

  return { fit, view, setView, zoomTo };
}
