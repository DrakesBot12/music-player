// Что устройства говорят друг другу и что при этом видит человек.
import type { Offer } from "./offer";

export type FromHost =
  | { offer: Offer }
  /** дальше идут байты файла file; of — как он назван в списке (звук после сжатия меняет имя) */
  | { file: string; of: string; size: number }
  | { miss: string }
  /** папка целиком */
  | { end: number }
  | { all: true };
export type FromGuest = { need: [number, string[]][] } | { ok: number } | { bye: true };

export interface Run {
  phase: "wait" | "offline" | "ready" | "run" | "lost" | "done" | "failed";
  done: number;
  total: number;
  /** 0–1 */
  share: number;
  /** Сколько осталось, секунды; null — ещё не ясно */
  left: number | null;
}
export const idle = (phase: Run["phase"]): Run => ({ phase, done: 0, total: 0, share: 0, left: null });

/** Доля и оставшееся время. at — сколько уже прошло из текущего файла. */
export function meter(total: number) {
  const t0 = performance.now();
  let past = 0;
  return {
    add: (n: number) => void (past += n),
    at(now: number): Pick<Run, "share" | "left"> {
      const share = total ? Math.min(1, (past + now) / total) : 1;
      const sec = (performance.now() - t0) / 1000;
      return { share, left: sec > 4 && share > 0.005 ? (sec / share) * (1 - share) : null };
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
