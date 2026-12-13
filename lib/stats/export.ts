// Журнал: скачать таблицей и стереть.
import { listEntries } from "../storage/fs";
import { alone, db, here, readStats } from "./base";
import type { StatEvent } from "./events";
import { markSeeded } from "./folder";
import { forgetPlay, savePlay } from "./play";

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
  const of = here.lib;
  const dir = here.folder;
  if (!of) return;
  forgetPlay();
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
    here.dirty.clear();
    if (dir) for (const h of await listEntries(dir)) if (h.name !== "id.json") await dir.removeEntry(h.name);
  };
  await alone(run);
}
