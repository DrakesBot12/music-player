"use client";
// Отложенная запись на диск: ползунок не должен писать файл 60 раз в секунду.

export const writes = {
  saveTimer: null as ReturnType<typeof setTimeout> | null,
  /** Отложенная запись library.json */
  saveRun: null as (() => void) | null,
  /** library.json есть, но не читается — не пишем в него, чтобы не затереть (аудит A-06). */
  libFileLocked: false,
  /** library.json при открытии не нашёлся: сверять с прошлым разом нельзя (lib/sync/file.ts, forgetBase) */
  libLost: false,
  /** Последняя запись library.json: удалась ли */
  saving: Promise.resolve(true),
};

export const trackWrites = new Map<string, { timer: ReturnType<typeof setTimeout>; resolve?: () => void; run: () => void; keys: Set<string> }>();

/** Записать отложенные track.json и library.json сразу — когда вкладку прячут или закрывают. */
export function flushPendingWrites() {
  for (const w of [...trackWrites.values()]) {
    clearTimeout(w.timer);
    w.run();
  }
  if (writes.saveRun) {
    if (writes.saveTimer) clearTimeout(writes.saveTimer);
    writes.saveTimer = null;
    const r = writes.saveRun;
    writes.saveRun = null;
    r();
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPendingWrites);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushPendingWrites());
}
