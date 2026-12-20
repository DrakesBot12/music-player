"use client";
// Отложенная запись на диск: ползунок не должен писать файл 60 раз в секунду.

export const writes = {
  saveTimer: null as ReturnType<typeof setTimeout> | null,
  /** Отложенная запись library.json */
  saveRun: null as ((() => void) & { keep?: () => void }) | null,
  /** library.json есть, но не читается — не пишем в него, чтобы не затереть (аудит A-06). */
  libFileLocked: false,
  /** library.json при открытии не нашёлся: сверять с прошлым разом нельзя (lib/sync/file.ts, forgetBase) */
  libLost: false,
  /** Последняя запись library.json: удалась ли */
  saving: Promise.resolve(true),
};

/**
 * Запасное место для library.json. Запись на диск отложена на миг, и закрытая в этот миг Лира её не закончит:
 * при закрытии кладём несохранённое сюда — это мгновенно, а при следующем открытии сверяем с файлом.
 */
const UNSAVED = "lira:unsaved";
export function keepUnsaved(tag: string, data: unknown) {
  try {
    localStorage.setItem(UNSAVED, JSON.stringify({ tag, at: Date.now(), data }));
  } catch {
    // не влезло — остаётся только запись на диск
  }
}
export function takeUnsaved<T>(tag: string): { at: number; data: T } | null {
  try {
    const v = JSON.parse(localStorage.getItem(UNSAVED) ?? "null");
    return v?.tag === tag && v.data && typeof v.at === "number" ? v : null;
  } catch {
    return null;
  }
}
/** Файл записан: запас больше не нужен (если он про эту же библиотеку и не новее записанного) */
export function dropUnsaved(tag: string, upTo = Infinity) {
  const v = takeUnsaved(tag);
  if (v && v.at <= upTo) localStorage.removeItem(UNSAVED);
}

/** Запись track.json, что идёт сейчас: следующая для той же песни ждёт её */
export const trackQueue = new Map<string, Promise<void>>();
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
    r.keep?.();
    r();
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPendingWrites);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushPendingWrites());
}
