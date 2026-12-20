import type { LibraryData } from "../types";
import { readJSONChecked, writeJSON } from "../storage/fs";
import { isKey } from "./box";
import type { Drops } from "./drops";

/** Лежит рядом с музыкой: ключ и то, какими данные были при прошлой сверке */
export const SYNC_JSON = "lira-sync.json";
export interface SyncFile {
  version: 1;
  key: string;
  rev: number;
  base: Partial<LibraryData> | null;
  at?: number;
  /** Удалили везде, а в облако ещё не записали */
  drops?: Drops;
  /** Что было до подключения: копия лежит рядом. in — подключались мы, out — подключились к нам */
  before?: { file: string; at: number; way: "in" | "out"; id: string; name: string };
}

export async function readSync(dir: FileSystemDirectoryHandle): Promise<SyncFile | null> {
  const got = await readJSONChecked<SyncFile>(dir, SYNC_JSON);
  return got.state === "ok" && isKey(got.value.key) ? got.value : null;
}

/**
 * library.json потерялся. Забываем, какими лайки были при прошлой сверке: иначе пустота сойдёт за «всё убрал»
 * и сотрёт лайки на остальных устройствах. Без прошлой сверки списки только складываются.
 */
export async function forgetBase(dir: FileSystemDirectoryHandle) {
  const f = await readSync(dir);
  if (f?.base) await writeJSON(dir, SYNC_JSON, { ...f, rev: 0, base: null });
}
