// Импорт: файлы → группы → папки треков; плюс файлы, которые лежат не по формату.
import type { Track, TrackMeta } from "../types";
import { META_TEXT_MAX, sanitizeMeta } from "./meta";
import { sanitizeStickers, STICKERS_JSON, stickersFile } from "../stickers";
import { AUDIO_EXT, IMAGE_EXT, LYRICS_EXT, VIDEO_EXT, extOf, listEntries, uniqueDirName, writeFile, writeJSON } from "../storage/fs";
import { AUDIO_SUFFIX, NUMBER_PREFIX, SKIP_DIRS, TRACK_JSON, classify, readTags, scanTrackDir, splitFileName } from "./scan";

// ── импорт ─────────────────────────────────────────────────────────

export interface ImportGroup<T = File> {
  audio: T;
  cover?: T;
  lyrics?: T;
  background?: T;
  meta?: T;
  stickers?: T;
}

export interface LooseFile {
  path: string;
  dir: FileSystemDirectoryHandle;
  name: string;
  handle: FileSystemFileHandle;
}

type NamedFile<T> = { file: T; path: string; name: string };

function* groupDirectory<T>(dir: string, items: NamedFile<T>[]): Generator<ImportGroup<T>> {
  const audios = items.filter(
    (i) => AUDIO_EXT.includes(extOf(i.name)) && !i.name.toLowerCase().startsWith("background."),
  );
  if (!audios.length) return;
  // Папка с одним аудио — это папка трека: всё остальное в ней — его файлы.
  if (dir && audios.length === 1) {
    const names = items.map((i) => i.name);
    const c = classify(names);
    const pick = (n?: string) => (n ? items.find((i) => i.name === n)?.file : undefined);
    yield {
      audio: pick(c.audio) ?? audios[0].file,
      cover: pick(c.cover),
      lyrics: pick(c.lyrics) ?? items.find((i) => extOf(i.name) === "txt")?.file,
      background: pick(c.background),
      meta: items.find((i) => i.name.toLowerCase() === TRACK_JSON)?.file,
      stickers: items.find((i) => i.name.toLowerCase() === STICKERS_JSON)?.file,
    };
    return;
  }
  // Иначе — пачка файлов: компаньоны по совпадающему имени.
  for (const a of audios) {
    const base = a.name.replace(/\.[^.]+$/, "").toLowerCase();
    const same = (exts: string[]) =>
      items.find(
        (i) => i !== a && exts.includes(extOf(i.name)) && i.name.replace(/\.[^.]+$/, "").toLowerCase() === base,
      )?.file;
    yield { audio: a.file, cover: same(IMAGE_EXT), lyrics: same(LYRICS_EXT) ?? same(["txt"]) };
  }
}

function* groupNamedFiles<T>(files: NamedFile<T>[]): Generator<ImportGroup<T>> {
  const byDir = new Map<string, NamedFile<T>[]>();
  for (const f of files) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir)!.push(f);
  }
  for (const [dir, items] of byDir) {
    yield* groupDirectory(dir, items);
  }
}

/** Разложить набор файлов по трекам: компаньоны ищутся по имени файла или по папке. */
export function groupFiles(files: { file: File; path: string }[]): ImportGroup[] {
  return [...groupNamedFiles(files.map(({ file, path }) => ({ file, path, name: file.name })))];
}

/** Сгруппировать дескрипторы loose-файлов, не загружая содержимое файлов в память. */
export function* groupLooseFiles(files: LooseFile[]): Generator<ImportGroup<LooseFile>> {
  yield* groupNamedFiles(files.map((file) => ({ file, path: file.path, name: file.name })));
}

/**
 * Разложить один трек в свою папку.
 * isDuplicate — если такой трек уже есть в библиотеке, ничего не пишем и возвращаем "duplicate".
 */
export async function importGroup(
  root: FileSystemDirectoryHandle,
  g: ImportGroup,
  isDuplicate?: (title: string, artist: string) => boolean,
): Promise<Track | "duplicate" | null> {
  let meta: TrackMeta | null = null;
  if (g.meta) {
    try {
      // поля проверяем; пустые title/artist — значит, возьмём из тегов или имени файла
      meta = sanitizeMeta(JSON.parse(await g.meta.text()), { title: "", artist: "" });
    } catch {
      meta = null;
    }
  }
  const fromName = splitFileName(g.audio.name);
  const quickTitle = ((meta?.title || fromName.title).replace(AUDIO_SUFFIX, "").trim() || fromName.title).slice(0, META_TEXT_MAX);
  const quickArtist = (meta?.artist || fromName.artist).slice(0, META_TEXT_MAX);
  if (quickArtist && isDuplicate?.(quickTitle, quickArtist)) return "duplicate";

  const tags = await readTags(g.audio, !g.cover);
  // В тегах выгрузок бывает «песня.mp3» — расширение в названии не нужно.
  const title = ((meta?.title || tags.title || fromName.title).replace(AUDIO_SUFFIX, "").trim() || fromName.title).slice(0, META_TEXT_MAX);
  const artist = (meta?.artist || tags.artist || fromName.artist || "Неизвестный исполнитель").slice(0, META_TEXT_MAX);
  if (isDuplicate?.(title, artist)) return "duplicate";
  const cover = tags.cover;

  const dirName = await uniqueDirName(root, title);
  const dir = await root.getDirectoryHandle(dirName, { create: true });

  const ext = extOf(g.audio.name) || "mp3";
  await writeFile(dir, `audio.${ext}`, g.audio);
  if (g.cover) await writeFile(dir, `cover.${extOf(g.cover.name) || "jpg"}`, g.cover);
  else if (cover) await writeFile(dir, cover.type.includes("png") ? "cover.png" : "cover.jpg", cover);
  if (g.lyrics) {
    const ly = await normalizeLyrics(g.lyrics);
    if (ly) await writeFile(dir, ly.name, ly.text);
  }
  if (g.background && [...IMAGE_EXT, ...VIDEO_EXT].includes(extOf(g.background.name)))
    await writeFile(dir, `background.${extOf(g.background.name)}`, g.background);

  if (g.stickers) {
    try {
      const items = sanitizeStickers(JSON.parse(await g.stickers.text()));
      if (items.cassette.length || items.vinyl.length) await writeFile(dir, STICKERS_JSON, stickersFile(items));
    } catch {
      // наклейки не прочитались — трек добавляем без них
    }
  }

  const finalMeta: TrackMeta = {
    lyricsMode: "line",
    lyricsOffset: 0,
    ...(meta ?? {}),
    version: 1,
    title,
    artist,
    album: (meta?.album ?? tags.album)?.replace(AUDIO_SUFFIX, ""),
    duration: meta?.duration ?? tags.duration,
    // «001. …» — первый в выгрузке считаем самым новым, чтобы «Сначала новые» сохраняло порядок
    addedAt: Date.now() - Number(g.audio.name.match(NUMBER_PREFIX)?.[1] ?? 0) * 1000,
  };
  if (finalMeta.background?.kind === "file") finalMeta.background = null;
  await writeJSON(dir, TRACK_JSON, finalMeta);
  return scanTrackDir(dir);
}

/** Прочитать текст в любой кодировке: UTF-8, а если не похоже — Windows-1251. */
export async function decodeText(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder("windows-1251").decode(buf);
  }
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim() + "\n";
}

/**
 * Привести файл текста к нашему формату: с таймингами → lyrics.lrc (UTF-8),
 * без таймингов → lyrics.txt (из него расставляются тайминги в «Синхронизации»).
 */
async function normalizeLyrics(file: Blob): Promise<{ name: string; text: string } | null> {
  const text = await decodeText(file);
  if (!text.trim()) return null;
  return /\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/.test(text) ? { name: "lyrics.lrc", text } : { name: "lyrics.txt", text };
}

// ── файлы «не по формату» ─────────────────────────────────────────

/**
 * Найти треки, которые лежат в библиотеке не по формату «папка = трек»:
 * аудио прямо в корне или папки, где треков несколько. Заходим до 3 уровней.
 */
export async function findLooseFiles(root: FileSystemDirectoryHandle): Promise<{ items: LooseFile[]; audioCount: number }> {
  const items: LooseFile[] = [];
  const COMPANION = [...LYRICS_EXT, "txt", ...IMAGE_EXT];
  const visit = async (dir: FileSystemDirectoryHandle, prefix: string, depth: number) => {
    const entries = await listEntries(dir);
    const files = entries.filter((e): e is FileSystemFileHandle => e.kind === "file");
    const names = files.map((f) => f.name);
    const c = classify(names);
    const isTrackDir = depth > 0 && (c.hasMeta || c.audioCount === 1);
    if (!isTrackDir) {
      if (c.audioCount > 0) {
        for (const h of files) {
          const e = extOf(h.name);
          if (AUDIO_EXT.includes(e) || COMPANION.includes(e)) {
            items.push({ path: prefix + h.name, dir, name: h.name, handle: h });
          }
        }
      }
      if (depth < 3) {
        for (const d of entries) {
          if (d.kind === "directory" && !SKIP_DIRS.has(d.name)) await visit(d as FileSystemDirectoryHandle, `${prefix}${d.name}/`, depth + 1);
        }
      }
    }
  };
  await visit(root, "", 0);
  const audioCount = items.filter(
    (i) => AUDIO_EXT.includes(extOf(i.name)) && !i.name.toLowerCase().startsWith("background."),
  ).length;
  return { items: audioCount ? items : [], audioCount };
}
