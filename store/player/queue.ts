"use client";
// Очередь: перемешивание, следующий круг и что сыграет дальше.
import { type PlayerState } from "./types";
import { run } from "./run";

export function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Новый круг перемешанного списка: не начинаем с трека, который только что доиграл. */
export function newRound(queue: string[], last: string | undefined): string[] {
  const ids = shuffled(queue);
  if (ids[0] === last) {
    const j = 1 + Math.floor(Math.random() * (ids.length - 1));
    [ids[0], ids[j]] = [ids[j], ids[0]];
  }
  return ids;
}

type Upcoming = Pick<PlayerState, "queue" | "index" | "repeat" | "shuffle" | "nextRound">;

/** Список кончится, а порядок следующего круга ещё не выбран? */
export const needsRound = (s: Upcoming) => s.repeat === "all" && s.shuffle && s.queue.length > 2 && s.nextRound?.of !== s.queue;

/**
 * Что сыграет дальше: место и очередь, в которой оно (у нового круга очередь другая).
 * null — ещё не выбрано, это делает ensureNext().
 */
export function upNext(s: Upcoming, from = s.index): { index: number; queue: string[]; id: string } | null {
  if (from < s.queue.length - 1) return { index: from + 1, queue: s.queue, id: s.queue[from + 1] };
  if (s.repeat !== "all" || !s.queue.length || needsRound(s)) return null;
  const queue = s.shuffle && s.nextRound?.of === s.queue ? s.nextRound.ids : s.queue;
  return { index: 0, queue, id: queue[0] };
}

export function fromContext(ids: string[], base: string[]): boolean {
  if (!run.contextIds) return sameContext(ids, base); // очередь восстановлена с прошлого раза
  const a = new Set(run.contextIds);
  return a.size === new Set(ids).size && ids.every((x) => a.has(x));
}

/** Тот же список, что играет сейчас (порядок и добавленные в конец случайные треки не важны)? */
export function sameContext(ids: string[], base: string[]): boolean {
  if (!base.length || ids.length > base.length) return false;
  const a = new Set(ids);
  const b = base.slice(0, ids.length);
  return a.size === new Set(b).size && b.every((x) => a.has(x));
}
