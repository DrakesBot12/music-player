// Работа с файлами библиотеки.
// ПК (Chrome/Edge): папка на диске через File System Access API.
// Телефон и прочие браузеры: та же структура внутри браузера (OPFS).
// Оба варианта дают один и тот же FileSystemDirectoryHandle, поэтому код дальше общий.

import { get, set, del } from "idb-keyval";
import { revive } from "../native";

export type StorageKind = "disk" | "browser" | "cloud";

const ROOT_KEY = "msc:root";
const KIND_KEY = "msc:root-kind";

/** Какую библиотеку открывали в прошлый раз (null — ещё не выбирали). */
export const getSavedKind = () => get<StorageKind>(KIND_KEY).then((k) => k ?? null);
export const saveCloudKind = () => set(KIND_KEY, "cloud");

export async function getSavedRoot(): Promise<{
  handle: FileSystemDirectoryHandle;
  kind: StorageKind;
  permission: PermissionState;
} | null> {
  const kind = (await get<StorageKind>(KIND_KEY)) ?? null;
  if (!kind || kind === "cloud") return null;
  if (kind === "browser") {
    const handle = await navigator.storage.getDirectory();
    const lib = await handle.getDirectoryHandle("library", { create: true });
    return { handle: lib, kind, permission: "granted" };
  }
  const saved = await get<FileSystemDirectoryHandle>(ROOT_KEY);
  if (!saved) return null;
  const handle = revive(saved);
  const permission = await handle.queryPermission({ mode: "readwrite" });
  return { handle, kind, permission };
}

/** Повторный запрос доступа к сохранённой папке (нужен клик пользователя). */
export async function requestSavedPermission(handle: FileSystemDirectoryHandle) {
  return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
}

export async function pickDiskRoot(): Promise<FileSystemDirectoryHandle> {
  const handle = await window.showDirectoryPicker({ id: "msc-library", mode: "readwrite" });
  await set(ROOT_KEY, handle);
  await set(KIND_KEY, "disk");
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return handle;
}

export async function openBrowserRoot(): Promise<FileSystemDirectoryHandle> {
  const opfs = await navigator.storage.getDirectory();
  const lib = await opfs.getDirectoryHandle("library", { create: true });
  await set(KIND_KEY, "browser");
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  return lib;
}

/** Открывать эту папку как свою библиотеку со следующего запуска. */
export async function adoptRoot(handle: FileSystemDirectoryHandle, kind: "disk" | "browser") {
  if (kind === "disk") await set(ROOT_KEY, handle);
  await set(KIND_KEY, kind);
}

export async function forgetRoot() {
  await del(ROOT_KEY);
  await del(KIND_KEY);
}

// ── мелкие помощники ──────────────────────────────────────────────

export async function tryGetFile(dir: FileSystemDirectoryHandle, name: string): Promise<File | null> {
  try {
    const h = await dir.getFileHandle(name);
    return await h.getFile();
  } catch {
    return null;
  }
}

export async function readText(dir: FileSystemDirectoryHandle, name: string): Promise<string | null> {
  const f = await tryGetFile(dir, name);
  return f ? await f.text() : null;
}

/**
 * Прочитать JSON и различить «файла нет» и «файл есть, но не прочитался или битый»
 * (аудит A-06): такой файл нельзя молча перезаписывать пустым.
 */
export async function readJSONChecked<T>(
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<{ state: "missing" } | { state: "ok"; value: T } | { state: "broken"; text: string | null }> {
  let file: File;
  try {
    file = await (await dir.getFileHandle(name)).getFile();
  } catch (e) {
    if ((e as DOMException)?.name === "NotFoundError") return { state: "missing" };
    return { state: "broken", text: null };
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return { state: "broken", text: null };
  }
  // файл завели, а записать не успели (страницу закрыли в этот миг): данных в нём ещё не было
  if (!text.trim()) return { state: "missing" };
  try {
    const v = JSON.parse(text);
    if (v && typeof v === "object" && !Array.isArray(v)) return { state: "ok", value: v as T };
  } catch {}
  return { state: "broken", text };
}

export async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: Blob | string) {
  const h = await dir.getFileHandle(name, { create: true });
  const w = await h.createWritable();
  await w.write(data);
  await w.close();
}

export async function writeJSON(dir: FileSystemDirectoryHandle, name: string, value: unknown) {
  await writeFile(dir, name, JSON.stringify(value, null, 2));
}

export async function removeEntry(dir: FileSystemDirectoryHandle, name: string, recursive = false) {
  try {
    await dir.removeEntry(name, { recursive });
  } catch {
    /* нет такого — и ладно */
  }
}

/** Удалить и убедиться, что удалилось. Не вышло — ошибка; а чего и так нет, то не ошибка. */
export async function deleteEntry(dir: FileSystemDirectoryHandle, name: string, recursive = false) {
  try {
    await dir.removeEntry(name, { recursive });
  } catch (e) {
    if ((e as DOMException)?.name !== "NotFoundError") throw e;
  }
}

/** Почему не удалилось — словами */
export function whyNotDeleted(e: unknown) {
  const name = (e as DOMException)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "нет доступа к папке с музыкой";
  if (name === "NoModificationAllowedError" || name === "InvalidModificationError") return "файл открыт в другой программе";
  return "папка с музыкой сейчас недоступна";
}

export async function listEntries(dir: FileSystemDirectoryHandle) {
  const out: FileSystemHandle[] = [];
  for await (const h of dir.values()) out.push(h);
  return out;
}

/** Имя папки из названия трека: убираем запрещённые в Windows символы. */
function safeName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  return (cleaned || "Без названия").slice(0, 120);
}

export async function uniqueDirName(root: FileSystemDirectoryHandle, base: string) {
  let name = safeName(base);
  for (let i = 2; i < 1000; i++) {
    try {
      await root.getDirectoryHandle(name);
      name = `${safeName(base)} (${i})`;
    } catch {
      return name;
    }
  }
  return `${safeName(base)} ${Date.now()}`;
}

export const extOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
};

export const AUDIO_EXT = ["mp3", "m4a", "aac", "flac", "ogg", "oga", "opus", "wav", "weba", "mp4", "webm"];
export const IMAGE_EXT = ["jpg", "jpeg", "png", "webp", "gif", "avif"];
export const VIDEO_EXT = ["mp4", "webm", "mov", "m4v"];
export const LYRICS_EXT = ["lrc"];
