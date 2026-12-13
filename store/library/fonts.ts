"use client";
// Свои шрифты из папки fonts/ (или из общей библиотеки).
//
// Семейство, жирность и курсив берём из самого файла (lib/fonts/info): вариативный шрифт
// регистрируется с диапазоном жирности, а статичные файлы одного семейства
// (Inter-Thin, Inter-Bold…) собираются в одно семейство с разными начертаниями.
import { writeFile, removeEntry, extOf, listEntries } from "@/lib/storage/fs";
import { parseFontInfo, type FontInfo } from "@/lib/fonts/info";
import * as cloud from "@/lib/storage/cloud";
import { FONTS_DIR } from "@/lib/library/scan";
import { useLibrary } from "./store";
import { inCloud } from "./files";
import { denied } from "./guest";

export interface LibraryFont {
  family: string;
  /** «вариативный 100–900», «3 начертания» */
  note: string;
}

interface FontFile {
  key: string;
  name: string;
  info: FontInfo;
  faces: FontFace[];
}
const fontFiles = new Map<string, FontFile>();

function forgetFontFile(key: string) {
  const f = fontFiles.get(key);
  if (!f) return;
  for (const face of f.faces) document.fonts.delete(face);
  fontFiles.delete(key);
}

async function registerFontFile(key: string, name: string, buf: ArrayBuffer) {
  const info = await parseFontInfo(name, buf);
  const desc: FontFaceDescriptors = { weight: info.weight, style: info.style, display: "swap" };
  const faces: FontFace[] = [];
  // Под старым именем (имя файла) тоже: так выбирались свои шрифты раньше, стили не слетят.
  const stem = name.replace(/\.[^.]+$/, "");
  for (const fam of new Set([info.family, stem])) {
    const face = new FontFace(fam, buf, desc);
    await face.load();
    faces.push(face);
  }
  // Подключаем, когда загрузились оба: иначе при ошибке второго первый остался бы без учёта и подключился ещё раз.
  for (const face of faces) document.fonts.add(face);
  fontFiles.set(key, { key, name, info, faces });
}

function summarizeFonts(): LibraryFont[] {
  const fams = new Map<string, FontInfo[]>();
  for (const f of fontFiles.values()) fams.set(f.info.family, [...(fams.get(f.info.family) ?? []), f.info]);
  return [...fams.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([family, infos]) => {
      const v = infos.find((i) => i.variable);
      const range = v ? v.weight.replace(" ", "–") : "";
      const note = v
        ? `вариативный${range && range !== "1–1000" ? ` ${range}` : ""}`
        : infos.length > 1
          ? `начертаний: ${infos.length}`
          : `жирность ${infos[0].weight}${infos[0].style === "italic" ? ", курсив" : ""}`;
      return { family, note };
    });
}

let fontsBusy: Promise<LibraryFont[]> | null = null;

/** Зарегистрировать все свои шрифты и вернуть список семейств. */
export function listLibraryFonts(): Promise<LibraryFont[]> {
  // Параллельные вызовы (оболочка и панель) не должны регистрировать файл дважды.
  fontsBusy ??= scanLibraryFonts().finally(() => (fontsBusy = null));
  return fontsBusy;
}

async function scanLibraryFonts(): Promise<LibraryFont[]> {
  const sources: { key: string; name: string; load: () => Promise<ArrayBuffer> }[] = [];
  if (inCloud()) {
    for (const f of await cloud.listCloudFonts())
      sources.push({ key: f.path, name: f.name, load: () => fetch(f.url).then((r) => r.arrayBuffer()) });
  } else {
    const root = useLibrary.getState().root;
    if (!root) return [];
    const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
    for (const e of await listEntries(dir)) {
      if (e.kind !== "file" || !["ttf", "otf", "woff", "woff2"].includes(extOf(e.name))) continue;
      sources.push({ key: e.name, name: e.name, load: async () => (await (e as FileSystemFileHandle).getFile()).arrayBuffer() });
    }
  }
  const keys = new Set(sources.map((s) => s.key));
  for (const k of [...fontFiles.keys()]) if (!keys.has(k)) forgetFontFile(k);
  for (const src of sources) {
    if (fontFiles.has(src.key)) continue;
    try {
      await registerFontFile(src.key, src.name, await src.load());
    } catch (err) {
      console.warn("Шрифт не загрузился", src.name, err);
    }
  }
  return summarizeFonts();
}

export async function addLibraryFont(file: File) {
  if (inCloud()) {
    if (!useLibrary.getState().canEdit()) return denied();
    forgetFontFile(await cloud.uploadCloudFont(file));
    return;
  }
  const root = useLibrary.getState().root;
  if (!root) return;
  const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
  await writeFile(dir, file.name, file);
  forgetFontFile(file.name); // файл с тем же именем заменён — перечитать
}

/** Удалить своё семейство целиком: все его файлы (вариативный и статичные). */
export async function removeLibraryFont(family: string): Promise<boolean> {
  const files = [...fontFiles.values()].filter((f) => f.info.family === family);
  if (!files.length) return false;
  if (inCloud()) {
    if (!useLibrary.getState().canEdit()) {
      denied();
      return false;
    }
    await cloud.removeObjects(files.map((f) => f.key));
  } else {
    const root = useLibrary.getState().root;
    if (!root) return false;
    const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
    for (const f of files) await removeEntry(dir, f.name);
  }
  for (const f of files) forgetFontFile(f.key);
  return true;
}
