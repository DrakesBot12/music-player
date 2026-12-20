// Что передаём на другое устройство: список треков с файлами. Лайки и плейлисты идут отдельно, через сверку (store/sync.ts).
import type { LibraryData, Track } from "../types";
import { markOf } from "../devices/marks";
import type { Edits } from "../library/mergeMeta";
import { isLossless } from "../library/compress";
import { FONTS_DIR, TRACK_JSON } from "../library/scan";
import { AUDIO_EXT, extOf, listEntries } from "../storage/fs";

export type Quality = "original" | "high" | "low";
export const BITRATE: Record<Exclude<Quality, "original">, number> = { high: 320_000, low: 128_000 };

export interface FileInfo {
  name: string;
  /** Для сжатого звука — примерно: точный станет известен после сжатия */
  size: number;
  /** Отпечаток: не изменился — второй раз не передаём */
  stamp: string;
  /** Это сам звук; on — во что сжать перед отправкой */
  audio?: true;
  bitrate?: number;
}
/** Одна папка: трек или шрифты */
export interface Parcel {
  dir: string;
  title: string;
  files: FileInfo[];
  /** Приметы песни (lib/devices/marks.ts): под тем же именем на другом устройстве может лежать другая */
  mark?: string;
  /** Что и когда здесь меняли руками */
  edits?: Edits;
}
export interface Offer {
  /** Вся библиотека, а не выбранные плейлисты */
  full: boolean;
  parcels: Parcel[];
}
export interface Choice {
  what: "all" | "liked" | "playlists";
  /** для playlists — какие */
  ids: string[];
  quality: Quality;
}
export const ALL: Choice = { what: "all", ids: [], quality: "high" };

export const parcelSize = (p: Parcel) => p.files.reduce((n, f) => n + f.size, 0);
export const isTrack = (p: Parcel) => p.dir !== FONTS_DIR;

/** null — всё */
export function chosenIds(data: LibraryData, choice: Choice): Set<string> | null {
  if (choice.what === "all") return null;
  return new Set(choice.what === "liked" ? data.liked : data.playlists.filter((p) => choice.ids.includes(p.id)).flatMap((p) => p.trackIds));
}

const LEFTOVER = /\.(broken|crswap|tmp)$|\.bak/i;

async function trackParcel(root: FileSystemDirectoryHandle, t: Track, quality: Quality): Promise<Parcel> {
  const dir = await root.getDirectoryHandle(t.id);
  const files: FileInfo[] = [];
  let audio: FileInfo | null = null;
  for (const h of await listEntries(dir)) {
    if (h.kind !== "file" || LEFTOVER.test(h.name)) continue;
    const f = await (h as FileSystemFileHandle).getFile();
    const stamp = `${f.size}:${f.lastModified}`;
    if (h.name !== t.audioFile) {
      // второй звуковой файл в папке Лира не играет; фон-видео при этом нужен
      if (!AUDIO_EXT.includes(extOf(h.name)) || h.name === t.backgroundFile) files.push({ name: h.name, size: f.size, stamp });
      continue;
    }
    const rate = t.duration ? (f.size * 8) / t.duration : 0;
    const squeeze = quality !== "original" && (isLossless(h.name) || rate > BITRATE[quality] * 1.25);
    audio = squeeze
      ? { name: h.name, size: Math.min(f.size, t.duration ? (t.duration * BITRATE[quality]) / 8 : f.size / 3), stamp: `${stamp}:${quality}`, audio: true, bitrate: BITRATE[quality] }
      : { name: h.name, size: f.size, stamp, audio: true };
  }
  // Описание первым, звук последним: оборвётся посередине — половина папки не притворится треком.
  files.sort((a, b) => Number(b.name === TRACK_JSON) - Number(a.name === TRACK_JSON));
  return { dir: t.id, title: t.artist ? `${t.artist} — ${t.title}` : t.title, files: audio ? [...files, audio] : files, mark: markOf(t), edits: t.edits };
}

async function fontsParcel(root: FileSystemDirectoryHandle): Promise<Parcel | null> {
  try {
    const dir = await root.getDirectoryHandle(FONTS_DIR);
    const files: FileInfo[] = [];
    for (const h of await listEntries(dir)) {
      if (h.kind !== "file") continue;
      const f = await (h as FileSystemFileHandle).getFile();
      files.push({ name: h.name, size: f.size, stamp: `${f.size}:${f.lastModified}` });
    }
    return files.length ? { dir: FONTS_DIR, title: "Шрифты", files } : null;
  } catch {
    return null;
  }
}

export async function makeOffer(
  root: FileSystemDirectoryHandle,
  all: Track[],
  data: LibraryData,
  choice: Choice,
  onProgress: (done: number, total: number) => void,
): Promise<Offer> {
  const ids = chosenIds(data, choice);
  const tracks = ids ? all.filter((t) => ids.has(t.id)) : all;
  const { quality } = choice;
  const out: (Parcel | null)[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < tracks.length) {
      const i = next++;
      out[i] = await trackParcel(root, tracks[i], quality).catch((e) => {
        console.warn("Папка не прочиталась", tracks[i].id, e);
        return null;
      });
      onProgress(++done, tracks.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const fonts = await fontsParcel(root);
  const parcels = [...(fonts ? [fonts] : []), ...out.filter((p): p is Parcel => !!p?.files.some((f) => f.audio))];
  return { full: choice.what === "all", parcels };
}
