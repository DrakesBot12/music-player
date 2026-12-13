// Что играет сейчас: сколько секунд звук шёл на самом деле.
import type { Track } from "../types";
import { here, put, quiet, ref, stamp } from "./base";
import type { PlayEvent, PlayHow } from "./events";
import { pushFolder } from "./folder";

let cur: { ev: PlayEvent; t: number; wall: number; saved: number } | null = null;

export const playLogged = () => cur?.ev.track ?? null;

/** Трек загружен. В журнал он попадёт, только когда действительно зазвучит. */
export function playStarted(track: Track, how: PlayHow, from = 0, src?: string) {
  // Тот же файл загрузили заново с того же места (сбой сети) — это всё то же прослушивание.
  if (cur && from > 0 && cur.ev.track === track.id) {
    cur.t = from;
    return;
  }
  playEnded("skip");
  if (!here.lib) return;
  cur = {
    ev: { ...stamp(), lib: here.lib, e: "play", ...ref(track), how, sec: 0, dur: track.duration ?? 0, from, pos: from, ...(src ? { src } : null) },
    t: from,
    wall: performance.now(),
    saved: 0,
  };
}

/** Тик плеера: t — место в треке, sounding — идёт ли звук. */
export function playTick(t: number, sounding: boolean, rate: number, duration: number) {
  if (!cur) return;
  const now = performance.now();
  const dt = (now - cur.wall) / 1000;
  const heard = (t - cur.t) / (rate || 1);
  const ev = cur.ev;
  // Место ушло вперёд примерно на прошедшее время — это звук; скачок больше или назад — перемотка.
  if (heard > 0 && heard <= dt + 1) {
    if (!ev.sec) ev.at = Date.now();
    ev.sec += heard;
  }
  ev.pos = Math.round(t);
  if (duration) ev.dur = Math.round(duration);
  if (rate !== 1) ev.speed = rate;
  cur.t = t;
  cur.wall = now;
  // С первой секунды, потом раз в 10 с и на паузе: закроют вкладку внезапно — потеряем немного.
  if ((!cur.saved && ev.sec >= 1) || ev.sec - cur.saved >= 10 || (!sounding && ev.sec > cur.saved)) savePlay();
}

export function playEnded(end: NonNullable<PlayEvent["end"]>) {
  if (!cur) return;
  cur.ev.end = end;
  savePlay();
  cur = null;
}

export function savePlay() {
  if (!cur || cur.ev.sec < 1) return; // пролистнули — не прослушивание
  cur.saved = cur.ev.sec;
  quiet(put([{ ...cur.ev, sec: Math.round(cur.ev.sec * 10) / 10 }]));
}

/** Журнал стирают: то, что играет, тоже забываем */
export const forgetPlay = () => {
  cur = null;
};

if (typeof window !== "undefined") {
  const flush = () => {
    savePlay();
    quiet(pushFolder());
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  setInterval(() => quiet(pushFolder()), 5 * 60_000);
}
