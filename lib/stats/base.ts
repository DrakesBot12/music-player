// Журнал прослушиваний и действий: что, когда и сколько. Пишем «сырые» события, а не готовые
// счётчики, — тогда любые итоги потом можно посчитать и за прошлое.
//
// Лежит в отдельной базе браузера (не в library.json: тот целиком копируется при каждой правке).
// У библиотеки-папки есть ещё копия в самой папке (folder.ts): переживает чистку
// браузера и переезжает вместе с музыкой. Наружу ничего не отправляется.
import type { Track } from "../types";
import type { Base, StatEvent, TrackRef } from "./events";

/** Чья библиотека открыта */
export const here = {
  lib: null as string | null,
  folder: null as FileSystemDirectoryHandle | null,
  /** Месяцы, которые изменились и ещё не записаны в папку */
  dirty: new Set<string>(),
};
export const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);

/** Статистику собираем только на компьютере. */
export const statsHere = () => typeof window !== "undefined" && matchMedia("(pointer: fine)").matches;

let dbp: Promise<IDBDatabase> | null = null;
export function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("lira-stats", 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore("events", { keyPath: "id" }).createIndex("lib", ["lib", "at"]);
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => {
        r.result.close();
        dbp = null;
      };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  }).catch((e) => {
    dbp = null;
    throw e;
  }));
}

export async function put(events: StatEvent[]) {
  if (!events.length) return;
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction("events", "readwrite");
    const st = tx.objectStore("events");
    for (const e of events) st.put(e);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  for (const e of events) if (here.folder && e.lib === here.lib) here.dirty.add(monthOf(e.at));
}

/** События библиотеки по порядку времени. */
export async function readStats(from = 0, to = Number.MAX_SAFE_INTEGER, of = here.lib): Promise<StatEvent[]> {
  if (!of) return [];
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction("events").objectStore("events").index("lib").getAll(IDBKeyRange.bound([of, from], [of, to]));
    r.onsuccess = () => resolve(r.result as StatEvent[]);
    r.onerror = () => reject(r.error);
  });
}

export const quiet = (p: Promise<unknown>) => void p.catch((e) => console.warn("Статистика не записалась", e));

/** По одному на все вкладки: файлы в папке общие */
export async function alone(run: () => Promise<void>) {
  if (navigator.locks) await navigator.locks.request("lira-stats", run);
  else await run();
}

export function stamp(at = Date.now()): Omit<Base, "lib"> {
  return {
    id: crypto.randomUUID(),
    at,
    tz: -new Date(at).getTimezoneOffset(),
    dev: matchMedia("(pointer: coarse)").matches ? "phone" : "pc",
  };
}

export function ref(t: Track): TrackRef {
  return { track: t.id, title: t.title, artist: t.artist, ...(t.album ? { album: t.album } : null) };
}
