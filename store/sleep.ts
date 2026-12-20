"use client";
// Таймер сна: через столько-то минут или в конце трека музыка останавливается сама.
import { create } from "zustand";
import { engine } from "@/lib/audio/engine";

/** Последние секунды звук тает, а не обрывается */
const FADE = 20;

interface SleepState {
  /** Открыто окно таймера */
  open: boolean;
  /** Когда остановить, мс; null — по времени не заведён */
  until: number | null;
  /** Остановить, когда доиграет трек */
  atEnd: boolean;
  /** Сколько осталось, секунд */
  left: number;
  setOpen(v: boolean): void;
  start(minutes: number): void;
  startAtEnd(): void;
  add(minutes: number): void;
  stop(): void;
}

const leftOf = (until: number) => Math.max(0, Math.ceil((until - Date.now()) / 1000));

export const useSleep = create<SleepState>((set, get) => ({
  open: false,
  until: null,
  atEnd: false,
  left: 0,
  setOpen: (open) => set({ open }),
  start: (minutes) => {
    const until = Date.now() + minutes * 60_000;
    engine.setDim(1);
    set({ until, atEnd: false, left: leftOf(until) });
  },
  startAtEnd: () => {
    engine.setDim(1);
    set({ until: null, atEnd: true, left: 0 });
  },
  add: (minutes) => {
    const was = get().until;
    if (was == null) return;
    const until = was + minutes * 60_000;
    engine.setDim(1);
    set({ until, left: leftOf(until) });
  },
  stop: () => {
    engine.setDim(1);
    set({ until: null, atEnd: false, left: 0 });
  },
}));

/** Зовёт тик плеера; true — время вышло, пора остановить музыку */
export function sleepTick(): boolean {
  const { until, left } = useSleep.getState();
  if (until == null) return false;
  const now = leftOf(until);
  if (now !== left) useSleep.setState({ left: now });
  if (now > 0) {
    if (now <= FADE) engine.setDim(now / FADE);
    return false;
  }
  return true;
}
