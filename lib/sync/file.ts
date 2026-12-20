import type { LibraryData } from "../types";
import { readJSONChecked } from "../storage/fs";
import { isKey } from "./box";

/** Лежит рядом с музыкой: ключ и то, какими данные были при прошлой сверке */
export const SYNC_JSON = "lira-sync.json";
export interface SyncFile {
  version: 1;
  key: string;
  rev: number;
  base: Partial<LibraryData> | null;
  at?: number;
}

export async function readSync(dir: FileSystemDirectoryHandle): Promise<SyncFile | null> {
  const got = await readJSONChecked<SyncFile>(dir, SYNC_JSON);
  return got.state === "ok" && isKey(got.value.key) ? got.value : null;
}
