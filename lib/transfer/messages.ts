// Что устройства говорят друг другу и что при этом видит человек.
import type { Offer } from "./offer";

export type FromHost =
  | { offer: Offer }
  /** дальше идут байты файла file; of — как он назван в списке (звук после сжатия меняет имя) */
  | { file: string; of: string; size: number }
  | { miss: string }
  /** папка целиком */
  | { end: number }
  | { all: true }
  /** начинаю отвечать на список run: всё, что пришло до этого, — хвост прошлой попытки */
  | { start: string }
  /** остановили кнопкой */
  | { halt: true };
export type FromGuest = { need: [number, string[]][]; run: string } | { ok: number } | { bye: true } | { halt: true };

export interface Run {
  /** ask — Chrome на компьютере спрашивает про домашнюю сеть */
  phase: "wait" | "offline" | "ask" | "ready" | "run" | "lost" | "stopped" | "done" | "failed";
  done: number;
  total: number;
  /** 0–1 */
  share: number;
  /** Сколько осталось, секунды; null — ещё не ясно */
  left: number | null;
  got: number;
  size: number;
  /** Байт в секунду; 0 — ещё не ясно */
  speed: number;
  /** Что едет прямо сейчас */
  now: string | null;
}
export const idle = (phase: Run["phase"]): Run => ({ phase, done: 0, total: 0, share: 0, left: null, got: 0, size: 0, speed: 0, now: null });

/** Доля, скорость и оставшееся время. at — сколько уже прошло из текущего файла. */
export function meter(size: number) {
  let past = 0;
  // Скорость — по последним секундам: в начале связь разгоняется, и среднее с самого начала врёт.
  const WINDOW = 12_000;
  let marks: [number, number][] = [[performance.now(), 0]];
  return {
    add: (n: number) => void (past += n),
    at(now: number): Pick<Run, "share" | "left" | "got" | "size" | "speed"> {
      const got = Math.min(size, past + now);
      const t = performance.now();
      marks.push([t, got]);
      const from = marks.findLast(([x]) => t - x >= WINDOW) ?? marks[0];
      marks = marks.filter(([x]) => x >= from[0]);
      const sec = (t - from[0]) / 1000;
      const speed = sec > 3 ? (got - from[1]) / sec : 0;
      return { share: size ? got / size : 1, got, size, speed, left: speed > 0 && sec > 8 ? (size - got) / speed : null };
    },
  };
}

/** «около 6 минут», «меньше минуты» */
export function leftText(sec: number): string {
  if (sec < 60) return "меньше минуты";
  const m = Math.round(sec / 60);
  return m < 60 ? `около ${m} мин` : `около ${Math.floor(m / 60)} ч ${m % 60} мин`;
}
export const sizeText = (b: number) =>
  b >= 1e9 ? `${(b / 1e9).toLocaleString("ru", { maximumFractionDigits: 1 })} ГБ` : `${Math.max(1, Math.round(b / 1e6))} МБ`;
