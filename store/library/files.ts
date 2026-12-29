"use client";
// Файлы трека как адреса для плеера и картинок; цвета обложки.
import { engine } from "@/lib/audio/engine";
import { get as idbGet, set as idbSet } from "idb-keyval";
import { FastAverageColor } from "fast-average-color";
import type { Track } from "@/lib/types";
import { tryGetFile } from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { useLibrary } from "./store";
import { thumbKey } from "./core";
import { coverUrls, thumbUrls, bgUrls, audioUrl } from "./urlCache";
import { paletteOf } from "@/lib/theme/palette";

export const inCloud = () => useLibrary.getState().kind === "cloud";

const fac = typeof window !== "undefined" ? new FastAverageColor() : null;

/** Файл аудио целиком (для авторасшифровки). */
export async function getAudioFile(t: Track): Promise<File | null> {
  if (useLibrary.getState().kind === "cloud") {
    const r = await fetch(await cloud.trackFileUrl(t, t.audioFile));
    return r.ok ? new File([await r.blob()], t.audioFile) : null;
  }
  return fileOf(t.id, t.audioFile);
}

async function fileOf(id: string, name: string | undefined) {
  if (!name) return null;
  const root = useLibrary.getState().root;
  if (!root) return null;
  try {
    const dir = await root.getDirectoryHandle(id);
    return await tryGetFile(dir, name);
  } catch {
    return null;
  }
}

export async function getCoverUrl(t: Track): Promise<string | null> {
  if (!t.coverFile) return null;
  if (inCloud()) return cloud.trackFileUrl(t, t.coverFile).catch(() => null);
  const hit = coverUrls.get(t.id);
  if (hit) return hit;
  const f = await fileOf(t.id, t.coverFile);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  coverUrls.set(t.id, url);
  return url;
}

/** Уменьшенная обложка для списков (кэш в IndexedDB). */
export async function getThumbUrl(t: Track): Promise<string | null> {
  if (!t.coverFile) return null;
  const key = thumbKey(t);
  const hit = thumbUrls.get(key);
  if (hit) return hit;
  let blob = await idbGet<Blob>(key);
  if (!blob) {
    const f = inCloud()
      ? await cloud.trackFileUrl(t, t.coverFile).then(fetch).then((r) => (r.ok ? r.blob() : null)).catch(() => null)
      : await fileOf(t.id, t.coverFile);
    if (!f) return null;
    try {
      const bmp = await createImageBitmap(f, { resizeWidth: 160, resizeHeight: 160, resizeQuality: "high" });
      try {
        const c = new OffscreenCanvas(160, 160);
        c.getContext("2d")!.drawImage(bmp, 0, 0);
        blob = await c.convertToBlob({ type: "image/webp", quality: 0.85 });
        idbSet(key, blob).catch(() => {});
      } finally {
        bmp.close?.();
      }
    } catch {
      blob = f;
    }
  }
  const url = URL.createObjectURL(blob);
  thumbUrls.set(key, url);
  return url;
}

export async function getBackgroundUrl(t: Track): Promise<string | null> {
  if (t.background?.kind !== "file") return null;
  if (inCloud()) return t.backgroundFile ? cloud.trackFileUrl(t, t.backgroundFile).catch(() => null) : null;
  const hit = bgUrls.get(t.id);
  if (hit) return hit;
  const f = await fileOf(t.id, t.backgroundFile ?? t.background.file);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  bgUrls.set(t.id, url);
  return url;
}

/** URL аудио. Держим не больше трёх (текущий, следующий при кроссфейде, запас). */
export async function getAudioUrl(t: Track): Promise<string | null> {
  // облако: отдаём адрес — браузер качает и играет по кусочкам
  if (inCloud()) return cloud.trackFileUrl(t, t.audioFile);
  const k = audioUrl.findIndex((a) => a.id === t.id);
  if (k >= 0) {
    // Пригодился — в конец списка: выкидываем давно не нужные, а не давно созданные.
    const [hit] = audioUrl.splice(k, 1);
    audioUrl.push(hit);
    return hit.url;
  }
  const f = await fileOf(t.id, t.audioFile);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  audioUrl.push({ id: t.id, url });
  // 4: прошлый, текущий, следующий (предзагрузка) и запас
  if (audioUrl.length > 4) {
    const old = audioUrl.shift()!;
    const drop = () => {
      // ещё играет или стоит в предзагрузке — отзовём позже
      if (engine.inUse(old.url)) setTimeout(drop, 15000);
      else URL.revokeObjectURL(old.url);
    };
    setTimeout(drop, 15000);
  }
  return url;
}

/** Средний цвет обложки; считаем один раз и сохраняем в track.json. */
export async function getTrackColor(t: Track): Promise<string> {
  if (t.color) return t.color;
  const url = await getThumbUrl(t);
  if (!url || !fac) return "#2a2a2e";
  try {
    const c = await fac.getColorAsync(url, { algorithm: "dominant", ignoredColor: [[255, 255, 255, 255, 30], [0, 0, 0, 255, 30]] });
    const hex = c.hex;
    useLibrary.getState().updateTrack(t.id, { color: hex }).catch(() => {});
    return hex;
  } catch {
    return "#2a2a2e";
  }
}

/** Три разных цвета обложки для живого фона. Считаем один раз и сохраняем в track.json. */
export async function getTrackPalette(t: Track): Promise<string[]> {
  if (t.palette?.length) return t.palette;
  const fallback = [t.color ?? "#4d7cff"];
  const url = await getThumbUrl(t);
  if (!url) return fallback;
  const out = await paletteOf(url).catch(() => null);
  if (!out) return fallback;
  useLibrary.getState().updateTrack(t.id, { palette: out }).catch(() => {});
  return out;
}
