"use client";
// Трек в общую библиотеку.
import type { Track } from "@/lib/types";
import { MemDir } from "@/lib/storage/mem";
import * as cloud from "@/lib/storage/cloud";
import { isLossless, toM4a } from "@/lib/library/compress";
import { TRACK_JSON } from "@/lib/library/scan";
import { importGroup, type ImportGroup } from "@/lib/library/import";
import { STICKERS_JSON } from "@/lib/stickers";
import { stripRuntime, CLOUD_STICKERS } from "./core";

/** Облачный импорт: раскладываем трек в памяти общим кодом, потом заливаем файлы. */
export async function importToCloud(
  g: ImportGroup,
  isDuplicate: (title: string, artist: string, duration?: number) => boolean,
  isAdmin: boolean,
): Promise<Track | "duplicate" | null> {
  const mem = new MemDir("import");
  const t = await importGroup(mem.asHandle(), g, isDuplicate);
  if (!t || t === "duplicate") return t;
  const dir = await mem.getDirectoryHandle(t.id);
  const small = isLossless(t.audioFile) ? await toM4a(g.audio) : null;
  const audioFile = small ? "audio.m4a" : t.audioFile;
  if ((small ?? g.audio).size > cloud.MAX_FILE_BYTES) throw new Error("файл больше 50 МБ");
  // Слишком большой фон или обложку пропускаем, трек всё равно добавляем.
  const files = dir
    .files()
    .filter((f) => f.name !== TRACK_JSON && f.blob.size <= cloud.MAX_FILE_BYTES)
    .map((f) => ({ name: f.name, blob: f.blob }))
    .filter((f) => !small || f.name !== t.audioFile)
    // наклейки в общую библиотеку кладёт только владелец
    .filter((f) => f.name !== STICKERS_JSON || isAdmin)
    .map((f) => (f.name === STICKERS_JSON ? { name: CLOUD_STICKERS, blob: new Blob([f.blob], { type: "text/plain" }) } : f));
  if (small) files.push({ name: audioFile, blob: small });
  const has = (n?: string) => !!n && files.some((f) => f.name === n);
  const ready: Track = {
    ...t,
    audioFile,
    coverFile: has(t.coverFile) ? t.coverFile : undefined,
    stickers: has(CLOUD_STICKERS) || undefined,
    backgroundFile: has(t.backgroundFile) ? t.backgroundFile : undefined,
    background: t.background?.kind === "file" && !has(t.backgroundFile) ? null : t.background,
  };
  return cloud.createCloudTrack(ready, files, stripRuntime(ready));
}
