// Временные адреса файлов облака. Хранилище закрыто: адрес выдают только вошедшему владельцу, и живёт он неделю.
// Адреса помним между запусками — иначе браузер каждый раз качал бы одну и ту же песню заново.
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval";

const KEY = "msc:cloud-links";
const LIFE = 7 * 86400;
/** За сколько до конца берём новый адрес: песня не должна оборваться на середине */
const SPARE = 86400_000;

type Links = Record<string, [url: string, until: number]>;
type Sign = (paths: string[], seconds: number) => Promise<Map<string, string>>;

let saved: Promise<Links> | null = null;
const load = () => (saved ??= idbGet<Links>(KEY).then((l): Links => l ?? {}, (): Links => ({})));

interface Ask {
  key: string;
  path: string;
  ok: (url: string) => void;
  no: (e: Error) => void;
}
let asks: Ask[] = [];

/** Список на сотню обложек просит адреса разом — спрашиваем хранилище одним запросом */
async function answer(sign: Sign) {
  const now = asks;
  asks = [];
  const links = await load();
  for (let i = 0; i < now.length; i += 500) {
    const part = now.slice(i, i + 500);
    try {
      const got = await sign([...new Set(part.map((a) => a.path))], LIFE);
      for (const a of part) {
        const url = got.get(a.path);
        if (!url) {
          a.no(new Error(`Нет файла ${a.path}`));
          continue;
        }
        links[a.key] = [url, Date.now() + LIFE * 1000];
        a.ok(url);
      }
    } catch (e) {
      for (const a of part) {
        const old = links[a.key];
        if (old && old[1] > Date.now()) a.ok(old[0]);
        else a.no(e as Error);
      }
    }
  }
  for (const k of Object.keys(links)) if (links[k][1] < Date.now()) delete links[k];
  // пока спрашивали, владелец мог выйти — тогда запоминать нечего
  if (saved && (await saved) === links) idbSet(KEY, links).catch(() => {});
}

export async function linkTo(path: string, rev: number | undefined, sign: Sign): Promise<string> {
  const key = `${path}@${rev ?? 0}`;
  const hit = (await load())[key];
  if (hit && hit[1] - SPARE > Date.now()) return hit[0];
  return new Promise((ok, no) => {
    if (!asks.length) setTimeout(() => void answer(sign), 15);
    asks.push({ key, path, ok, no });
  });
}

export async function forgetLinks() {
  saved = null;
  await idbDel(KEY).catch(() => {});
}
