// Копия журнала в папке с музыкой: lira-stats/ГГГГ-ММ.json.
import type { LibraryData, Track } from "../types";
import { type StorageKind, listEntries, readJSONChecked, writeFile } from "../storage/fs";
import { alone, here, monthOf, put, readStats, ref, stamp, statsHere } from "./base";
import type { StatEvent } from "./events";

export const STATS_DIR = "lira-stats";

/** Открыли библиотеку. Папку узнаём по номеру внутри неё: имя «music» бывает у двух разных. */
export async function openStats(kind: StorageKind | null, root: FileSystemDirectoryHandle | null) {
  here.lib = statsHere() ? kind : null;
  here.folder = null;
  here.dirty.clear();
  if (!here.lib) return;
  // Облако само ничего не хранит — просим браузер не чистить журнал при нехватке места.
  // (Только Chromium: он решает молча, а Firefox показал бы вопрос.)
  if (kind === "cloud" && "userAgentData" in navigator) navigator.storage?.persist?.().catch(() => {});
  if (kind !== "disk" || !root) return;
  here.lib = `disk:${root.name}`;
  try {
    const dir = await root.getDirectoryHandle(STATS_DIR, { create: true });
    const got = await readJSONChecked<{ id?: string }>(dir, "id.json");
    let id = got.state === "ok" ? got.value.id : undefined;
    if (!id) {
      if (got.state === "broken" && got.text == null) return; // сейчас не читается — не затираем
      id = crypto.randomUUID();
      await writeFile(dir, "id.json", JSON.stringify({ id }));
    }
    here.lib = `disk:${id}`;
    here.folder = dir;
  } catch (e) {
    console.warn("Папка статистики недоступна", e);
  }
}

/** После открытия: свести базу с копией в папке и перенести то, что помнит старая история. */
export async function settleStats(history: LibraryData["history"], byId: Record<string, Track>) {
  const of = here.lib;
  if (!of) return;
  try {
    if (here.folder) await pullFolder(here.folder, of);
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
export const markSeeded = (of: string) => {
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
  if (here.lib !== of) return;
  here.dirty.clear(); // это из файлов же и пришло
  for (const e of mine.values()) if (!inFiles.has(e.id)) here.dirty.add(monthOf(e.at));
}

/** Дописать изменившиеся месяцы в папку. Чужие записи в файле (другой браузер) не теряем. */
export async function pushFolder() {
  const dir = here.folder;
  const of = here.lib;
  if (!dir || !of || !here.dirty.size) return;
  const months = [...here.dirty];
  here.dirty.clear();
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
        if (here.folder === dir) here.dirty.add(m);
      }
    }
  };
  await alone(run);
}
