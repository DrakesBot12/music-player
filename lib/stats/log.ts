// Журнал прослушиваний и действий: что, когда и сколько. Пишем «сырые» события, а не готовые
// счётчики, — тогда любые итоги потом можно посчитать и за прошлое.
//
// Лежит в отдельной базе браузера (не в library.json: тот целиком копируется при каждой правке).
// У библиотеки-папки есть ещё копия в самой папке, lira-stats/ГГГГ-ММ.json: переживает чистку
// браузера и переезжает вместе с музыкой. Наружу ничего не отправляется.
import type { LibraryData, Track } from "../types";
import { type StorageKind, listEntries, readJSONChecked, writeFile } from "../storage/fs";

export const STATS_DIR = "lira-stats";

interface Base {
  id: string;
  /** Чья библиотека: cloud, browser или disk:<номер папки> */
  lib: string;
  /** Когда, мс */
  at: number;
  /** Смещение местного времени от UTC, минуты (+180 — Москва): «ночью» должно остаться ночью и после переезда */
  tz: number;
  dev: "phone" | "pc";
}

/** Название и исполнитель — на момент события: удалённый трек останется в итогах с именем. */
interface TrackRef {
  track: string;
  title: string;
  artist: string;
  album?: string;
}

/** Как трек попал в плеер: выбрали сами, сам пошёл следующим, кнопки, повтор, продолжение с прошлого раза */
export type PlayHow = "pick" | "auto" | "next" | "prev" | "repeat" | "resume";

export interface PlayEvent extends Base, TrackRef {
  e: "play";
  how: PlayHow;
  /** Сколько секунд звук шёл на самом деле: без пауз, перемоток и загрузки */
  sec: number;
  /** Длина трека, с */
  dur: number;
  /** С какого места начали и где остановились, с */
  from: number;
  pos: number;
  /** Доиграл, переключили или закрыли; пусто — ещё играет (или вкладку убили) */
  end?: "done" | "skip" | "stop";
  /** С какой страницы включили */
  src?: string;
  speed?: number;
}

export type ActionEvent = Base &
  (
    | ({ e: "add" | "delete" | "like" | "unlike" | "last" } & TrackRef)
    | { e: "playlist" | "playlist-delete" | "playlist-add" | "playlist-remove"; playlist: string; name: string; tracks: string[] }
  );

export type StatEvent = PlayEvent | ActionEvent;
type NewAction = ActionEvent extends infer T ? (T extends ActionEvent ? Omit<T, keyof Base> : never) : never;

// ── база ──────────────────────────────────────────────────────────

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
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

async function put(events: StatEvent[]) {
  if (!events.length) return;
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction("events", "readwrite");
    const st = tx.objectStore("events");
    for (const e of events) st.put(e);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
  for (const e of events) if (folder && e.lib === lib) dirty.add(monthOf(e.at));
}

/** События библиотеки по порядку времени. */
export async function readStats(from = 0, to = Number.MAX_SAFE_INTEGER, of = lib): Promise<StatEvent[]> {
  if (!of) return [];
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction("events").objectStore("events").index("lib").getAll(IDBKeyRange.bound([of, from], [of, to]));
    r.onsuccess = () => resolve(r.result as StatEvent[]);
    r.onerror = () => reject(r.error);
  });
}

const quiet = (p: Promise<unknown>) => void p.catch((e) => console.warn("Статистика не записалась", e));

/** Статистику собираем только на компьютере. */
export const statsHere = () => typeof window !== "undefined" && matchMedia("(pointer: fine)").matches;

// ── чья библиотека открыта ────────────────────────────────────────

let lib: string | null = null;
let folder: FileSystemDirectoryHandle | null = null;
/** Месяцы, которые изменились и ещё не записаны в папку */
const dirty = new Set<string>();
const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);

/** Открыли библиотеку. Папку узнаём по номеру внутри неё: имя «music» бывает у двух разных. */
export async function openStats(kind: StorageKind | null, root: FileSystemDirectoryHandle | null) {
  lib = statsHere() ? kind : null;
  folder = null;
  dirty.clear();
  if (!lib) return;
  // Облако само ничего не хранит — просим браузер не чистить журнал при нехватке места.
  // (Только Chromium: он решает молча, а Firefox показал бы вопрос.)
  if (kind === "cloud" && "userAgentData" in navigator) navigator.storage?.persist?.().catch(() => {});
  if (kind !== "disk" || !root) return;
  lib = `disk:${root.name}`;
  try {
    const dir = await root.getDirectoryHandle(STATS_DIR, { create: true });
    const got = await readJSONChecked<{ id?: string }>(dir, "id.json");
    let id = got.state === "ok" ? got.value.id : undefined;
    if (!id) {
      if (got.state === "broken" && got.text == null) return; // сейчас не читается — не затираем
      id = crypto.randomUUID();
      await writeFile(dir, "id.json", JSON.stringify({ id }));
    }
    lib = `disk:${id}`;
    folder = dir;
  } catch (e) {
    console.warn("Папка статистики недоступна", e);
  }
}

/** После открытия: свести базу с копией в папке и перенести то, что помнит старая история. */
export async function settleStats(history: LibraryData["history"], byId: Record<string, Track>) {
  const of = lib;
  if (!of) return;
  try {
    if (folder) await pullFolder(folder, of);
    if (!localStorage.getItem(seededKey(of)) && !(await readStats(0, undefined, of)).length) {
      // Раньше Лира помнила только последний раз для каждого трека — сохраняем хотя бы его.
      await put(
        history.flatMap(({ id, at }): StatEvent[] =>
          byId[id] ? [{ ...stamp(at), id: `last:${of}:${id}`, lib: of, e: "last", ...ref(byId[id]) }] : [],
        ),
      );
    }
    markSeeded(of);
    await pushFolder();
  } catch (e) {
    console.warn("Статистика не сверилась", e);
  }
}

/** Старую историю переносим один раз: стёртая статистика не должна из неё вернуться. */
const seededKey = (of: string) => `lira:stats-seeded:${of}`;
const markSeeded = (of: string) => {
  try {
    localStorage.setItem(seededKey(of), "1");
  } catch {}
};

const monthFile = /^(\d{4}-\d{2})\.json$/;
const secOf = (e: StatEvent) => (e.e === "play" ? e.sec : 0);

async function pullFolder(dir: FileSystemDirectoryHandle, of: string) {
  const mine = new Map((await readStats(0, undefined, of)).map((e) => [e.id, e]));
  const inFiles = new Set<string>();
  const fresh: StatEvent[] = [];
  for (const h of await listEntries(dir)) {
    if (h.kind !== "file" || !monthFile.test(h.name)) continue;
    const got = await readJSONChecked<{ events?: StatEvent[] }>(dir, h.name);
    if (got.state !== "ok" || !Array.isArray(got.value.events)) continue;
    for (const e of got.value.events) {
      if (!e || typeof e.id !== "string" || typeof e.at !== "number") continue;
      inFiles.add(e.id);
      const own = mine.get(e.id);
      if (!own || secOf(e) > secOf(own)) fresh.push({ ...e, lib: of });
    }
  }
  await put(fresh);
  if (lib !== of) return;
  dirty.clear(); // это из файлов же и пришло
  for (const e of mine.values()) if (!inFiles.has(e.id)) dirty.add(monthOf(e.at));
}

/** Дописать изменившиеся месяцы в папку. Чужие записи в файле (другой браузер) не теряем. */
async function pushFolder() {
  const dir = folder;
  const of = lib;
  if (!dir || !of || !dirty.size) return;
  const months = [...dirty];
  dirty.clear();
  const run = async () => {
    for (const m of months) {
      try {
        const name = `${m}.json`;
        const got = await readJSONChecked<{ events?: StatEvent[] }>(dir, name);
        if (got.state === "broken") {
          if (got.text == null) throw new Error("файл сейчас не читается");
          if (got.text.trim()) await writeFile(dir, `${name}.broken`, got.text);
        }
        const all = new Map<string, StatEvent>();
        if (got.state === "ok") for (const e of got.value.events ?? []) all.set(e.id, e);
        const start = Date.parse(`${m}-01T00:00:00Z`);
        const next = new Date(start);
        next.setUTCMonth(next.getUTCMonth() + 1);
        for (const e of await readStats(start, +next - 1, of)) {
          const there = all.get(e.id);
          if (!there || secOf(e) >= secOf(there)) all.set(e.id, e);
        }
        const events = [...all.values()].sort((a, b) => a.at - b.at);
        await writeFile(dir, name, JSON.stringify({ version: 1, events }));
      } catch (e) {
        console.warn("Статистика не записалась в папку", m, e);
        if (folder === dir) dirty.add(m);
      }
    }
  };
  if (navigator.locks) await navigator.locks.request("lira-stats", run);
  else await run();
}

if (typeof window !== "undefined") {
  const flush = () => {
    savePlay();
    quiet(pushFolder());
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  setInterval(() => quiet(pushFolder()), 5 * 60_000);
}

// ── запись ────────────────────────────────────────────────────────

function stamp(at = Date.now()): Omit<Base, "lib"> {
  return {
    id: crypto.randomUUID(),
    at,
    tz: -new Date(at).getTimezoneOffset(),
    dev: matchMedia("(pointer: coarse)").matches ? "phone" : "pc",
  };
}

function ref(t: Track): TrackRef {
  return { track: t.id, title: t.title, artist: t.artist, ...(t.album ? { album: t.album } : null) };
}

function log(actions: NewAction[]) {
  const of = lib;
  if (!of || !actions.length) return;
  quiet(put(actions.map((a) => ({ ...stamp(), lib: of, ...a }) as ActionEvent)));
}

export function logTracks(e: "add" | "delete", tracks: (Track | undefined)[]) {
  log(tracks.flatMap((t) => (t ? [{ e, ...ref(t) }] : [])));
}

/** Что изменилось в лайках и плейлистах — откуда бы их ни меняли. */
export function logDataDiff(a: LibraryData, b: LibraryData, byId: Record<string, Track>) {
  const out: NewAction[] = [];
  const minus = (x: string[], y: string[]) => {
    const s = new Set(y);
    return x.filter((id) => !s.has(id));
  };
  for (const id of minus(b.liked, a.liked)) if (byId[id]) out.push({ e: "like", ...ref(byId[id]) });
  for (const id of minus(a.liked, b.liked)) if (byId[id]) out.push({ e: "unlike", ...ref(byId[id]) });
  const was = new Map(a.playlists.map((p) => [p.id, p]));
  for (const p of b.playlists) {
    const old = was.get(p.id);
    was.delete(p.id);
    const own = { playlist: p.id, name: p.name };
    if (!old) {
      out.push({ e: "playlist", ...own, tracks: p.trackIds });
      continue;
    }
    const plus = minus(p.trackIds, old.trackIds);
    const gone = minus(old.trackIds, p.trackIds);
    if (plus.length) out.push({ e: "playlist-add", ...own, tracks: plus });
    if (gone.length) out.push({ e: "playlist-remove", ...own, tracks: gone });
  }
  for (const p of was.values()) out.push({ e: "playlist-delete", playlist: p.id, name: p.name, tracks: p.trackIds });
  log(out);
}

/** Дубликаты слили: прослушивания копий переходят на оставленный трек. */
export async function remapStats(to: Map<string, string>) {
  try {
    savePlay();
    const changed = (await readStats()).flatMap((e): StatEvent[] => {
      if (e.e === "add" || e.e === "delete") return []; // копию правда добавляли и удалили
      if ("track" in e) return to.has(e.track) ? [{ ...e, track: to.get(e.track)! }] : [];
      return e.tracks.some((id) => to.has(id)) ? [{ ...e, tracks: e.tracks.map((id) => to.get(id) ?? id) }] : [];
    });
    await put(changed);
    await pushFolder();
  } catch (e) {
    console.warn("Статистика дубликатов не перенеслась", e);
  }
}

// ── что играет сейчас ─────────────────────────────────────────────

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
  if (!lib) return;
  cur = {
    ev: { ...stamp(), lib, e: "play", ...ref(track), how, sec: 0, dur: track.duration ?? 0, from, pos: from, ...(src ? { src } : null) },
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

function savePlay() {
  if (!cur || cur.ev.sec < 1) return; // пролистнули — не прослушивание
  cur.saved = cur.ev.sec;
  quiet(put([{ ...cur.ev, sec: Math.round(cur.ev.sec * 10) / 10 }]));
}

// ── скачать и стереть ─────────────────────────────────────────────

const WORDS: Record<StatEvent["e"], string> = {
  play: "слушал",
  last: "слушал раньше (последний раз)",
  add: "добавил трек",
  delete: "удалил трек",
  like: "лайк",
  unlike: "снял лайк",
  playlist: "создал плейлист",
  "playlist-delete": "удалил плейлист",
  "playlist-add": "добавил в плейлист",
  "playlist-remove": "убрал из плейлиста",
};
const ENDS = { done: "дослушал", skip: "переключил", stop: "закрыл" };

/** Таблица для Excel: точка с запятой и BOM — так её правильно открывает русский Excel. */
export async function statsCsv(): Promise<Blob> {
  savePlay();
  // Название, начинающееся с «=», Excel принял бы за формулу.
  const cell = (v: string | number | undefined) => `"${String(v ?? "").replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
  const rows = (await readStats()).map((e) => {
    const [date, time] = new Date(e.at + e.tz * 60_000).toISOString().split("T");
    const what =
      "track" in e ? [e.title, e.artist, e.album] : [`${e.name}${e.tracks.length ? ` (треков: ${e.tracks.length})` : ""}`, "", ""];
    const heard = e.e === "play" ? [Math.round(e.sec), e.dur, e.end ? ENDS[e.end] : ""] : ["", "", ""];
    return [date, time.slice(0, 5), WORDS[e.e], ...what, ...heard];
  });
  const head = ["Дата", "Время", "Что", "Название", "Исполнитель", "Альбом", "Слушал, с", "Длина, с", "Чем кончилось"];
  return new Blob(["\ufeff" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
}

/** Стереть всё собранное для открытой библиотеки — и здесь, и в её папке. */
export async function eraseStats() {
  const of = lib;
  const dir = folder;
  if (!of) return;
  cur = null;
  markSeeded(of);
  const run = async () => {
    const d = await db();
    const ids = (await readStats(0, undefined, of)).map((e) => e.id);
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction("events", "readwrite");
      for (const id of ids) tx.objectStore("events").delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
    dirty.clear();
    if (dir) for (const h of await listEntries(dir)) if (h.name !== "id.json") await dir.removeEntry(h.name);
  };
  if (navigator.locks) await navigator.locks.request("lira-stats", run);
  else await run();
}
