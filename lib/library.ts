// Сканирование и импорт библиотеки «папка = трек».
import type { BackgroundSpec, Track, TrackMeta } from "./types";
import { META_TEXT_MAX, sanitizeMeta } from "./meta";
import { STATS_DIR } from "./stats";
import { sanitizeStickers, STICKERS_JSON, stickersFile } from "./stickers";
import {
  AUDIO_EXT,
  IMAGE_EXT,
  LYRICS_EXT,
  VIDEO_EXT,
  extOf,
  listEntries,
  readJSONChecked,
  tryGetFile,
  uniqueDirName,
  writeFile,
  writeJSON,
} from "./storage/fs";

export const TRACK_JSON = "track.json";
export const LIBRARY_JSON = "library.json";
export const FONTS_DIR = "fonts";
const SKIP_DIRS = new Set([FONTS_DIR, STATS_DIR, ".trash"]);

interface FolderFiles {
  audio?: string;
  cover?: string;
  lyrics?: string;
  background?: string;
  backgroundMedia?: "video" | "image";
  hasMeta: boolean;
  audioCount: number;
}

function classify(names: string[]): FolderFiles {
  const lower = names.map((n) => n.toLowerCase());
  const res: FolderFiles = { hasMeta: lower.includes(TRACK_JSON), audioCount: 0 };
  const bg = names.find((n) => n.toLowerCase().startsWith("background."));
  if (bg) {
    res.background = bg;
    res.backgroundMedia = IMAGE_EXT.includes(extOf(bg)) ? "image" : "video";
  }
  const rest = names.filter((n) => n !== bg);
  const audios = rest.filter((n) => AUDIO_EXT.includes(extOf(n)));
  res.audioCount = audios.length;
  res.audio =
    audios.find((n) => /^(audio|music|track)\./i.test(n)) ??
    audios.find((n) => !VIDEO_EXT.includes(extOf(n))) ??
    audios[0];
  const images = rest.filter((n) => IMAGE_EXT.includes(extOf(n)));
  res.cover = images.find((n) => /^(cover|folder|front|art)/i.test(n)) ?? images[0];
  const lrcs = rest.filter((n) => LYRICS_EXT.includes(extOf(n)));
  res.lyrics = lrcs.find((n) => /^lyrics\./i.test(n)) ?? lrcs[0];
  // Если видео одно и аудио нет — значит это аудио в mp4, фон не трогаем.
  return res;
}

/** Номер в начале имени («001. », «12 - », «7) ») — так выгружают плейлисты. */
const NUMBER_PREFIX = /^\s*(\d{1,4})\s*[.)_\-–]\s*/;
/** Лишнее расширение в конце: «песня.mp3.mp3», тег «песня.mp3». */
const AUDIO_SUFFIX = new RegExp(`\\.(${AUDIO_EXT.join("|")})$`, "i");

function splitFileName(name: string) {
  const base = name
    .replace(/\.[^.]+$/, "")
    .replace(AUDIO_SUFFIX, "")
    .replace(NUMBER_PREFIX, "");
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: "", title: base.trim() };
}

async function readTags(file: File) {
  try {
    // теги читаем только при импорте — библиотеку грузим по требованию, а не при открытии сайта
    const { parseBlob, selectCover } = await import("music-metadata");
    const md = await parseBlob(file, { duration: true, skipPostHeaders: true });
    const pic = selectCover(md.common.picture);
    return {
      title: md.common.title?.trim(),
      artist: (md.common.artists?.join(", ") || md.common.artist || "").trim(),
      album: md.common.album?.trim(),
      duration: md.format.duration,
      cover: pic ? new Blob([new Uint8Array(pic.data)], { type: pic.format || "image/jpeg" }) : null,
    };
  } catch {
    return { title: undefined, artist: "", album: undefined, duration: undefined, cover: null };
  }
}

/** Прочитать одну папку трека. Если track.json нет — создаём его из тегов. */
export async function scanTrackDir(dir: FileSystemDirectoryHandle): Promise<Track | null> {
  const entries = await listEntries(dir);
  const names = entries.filter((e) => e.kind === "file").map((e) => e.name);
  const files = classify(names);
  if (!files.audio) return null;
  // Папка с кучей треков без track.json — это не папка трека, её предложим разложить.
  if (!files.hasMeta && files.audioCount > 1) return null;

  const got = await readJSONChecked<unknown>(dir, TRACK_JSON);
  // Битый track.json откладываем рядом и только потом пишем новый. Не прочитался
  // (облачная папка без сети) — показываем трек по тегам, но файл не трогаем.
  let canWrite = true;
  if (got.state === "broken") {
    if (got.text == null) canWrite = false;
    else if (got.text.trim())
      await writeFile(dir, "track.json.broken", got.text).catch(() => {
        canWrite = false;
      });
  }
  // track.json правят руками и приносят из чужих папок — приводим поля к своим типам
  let meta: TrackMeta | null = got.state === "ok" ? sanitizeMeta(got.value, { title: dir.name }) : null;
  let coverFile = files.cover;

  if (!meta) {
    const audio = await tryGetFile(dir, files.audio);
    if (!audio) return null;
    const tags = await readTags(audio);
    const fromName = splitFileName(dir.name);
    meta = {
      version: 1,
      title: tags.title || fromName.title || dir.name,
      artist: tags.artist || fromName.artist || "Неизвестный исполнитель",
      album: tags.album,
      duration: tags.duration,
      addedAt: Date.now(),
      lyricsMode: "line",
      lyricsOffset: 0,
    };
    if (!coverFile && tags.cover) {
      coverFile = tags.cover.type.includes("png") ? "cover.png" : "cover.jpg";
      await writeFile(dir, coverFile, tags.cover);
    }
    if (canWrite) await writeJSON(dir, TRACK_JSON, meta);
  }

  let background: BackgroundSpec | null | undefined = meta.background;
  if (files.background && (!background || background.kind !== "youtube")) {
    background = { kind: "file", file: files.background, media: files.backgroundMedia! };
  }
  if (background?.kind === "file" && !files.background) background = null;

  return {
    ...meta,
    background,
    id: dir.name,
    audioFile: files.audio,
    coverFile,
    hasLyrics: !!files.lyrics,
    stickers: names.includes(STICKERS_JSON) || undefined,
    backgroundFile: files.background,
  };
}

export async function scanLibrary(
  root: FileSystemDirectoryHandle,
  onProgress?: (done: number, total: number) => void,
): Promise<Track[]> {
  const dirs = (await listEntries(root)).filter(
    (e): e is FileSystemDirectoryHandle => e.kind === "directory" && !SKIP_DIRS.has(e.name),
  );
  const out: Track[] = [];
  let done = 0;
  // Параллельно, но не все сразу.
  const queue = [...dirs];
  const worker = async () => {
    while (queue.length) {
      const d = queue.shift()!;
      try {
        const t = await scanTrackDir(d);
        if (t) out.push(t);
      } catch (e) {
        console.warn("Не удалось прочитать папку", d.name, e);
      }
      onProgress?.(++done, dirs.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out.sort((a, b) => b.addedAt - a.addedAt);
}

// ── импорт ─────────────────────────────────────────────────────────

export interface ImportGroup {
  audio: File;
  cover?: File;
  lyrics?: File;
  background?: File;
  meta?: File;
  stickers?: File;
}

/** Разложить набор файлов по трекам: компаньоны ищутся по имени файла или по папке. */
export function groupFiles(files: { file: File; path: string }[]): ImportGroup[] {
  const byDir = new Map<string, { file: File; path: string }[]>();
  for (const f of files) {
    const dir = f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) : "";
    if (!byDir.has(dir)) byDir.set(dir, []);
    byDir.get(dir)!.push(f);
  }
  const groups: ImportGroup[] = [];
  for (const [dir, items] of byDir) {
    const audios = items.filter((i) => {
      const e = extOf(i.file.name);
      return AUDIO_EXT.includes(e) && !i.file.name.toLowerCase().startsWith("background.");
    });
    if (!audios.length) continue;
    // Папка с одним аудио — это папка трека: всё остальное в ней — его файлы.
    if (dir && audios.length === 1) {
      const names = items.map((i) => i.file.name);
      const c = classify(names);
      const pick = (n?: string) => (n ? items.find((i) => i.file.name === n)?.file : undefined);
      groups.push({
        audio: pick(c.audio) ?? audios[0].file,
        cover: pick(c.cover),
        lyrics: pick(c.lyrics) ?? items.find((i) => extOf(i.file.name) === "txt")?.file,
        background: pick(c.background),
        meta: items.find((i) => i.file.name.toLowerCase() === TRACK_JSON)?.file,
        stickers: items.find((i) => i.file.name.toLowerCase() === STICKERS_JSON)?.file,
      });
      continue;
    }
    // Иначе — пачка файлов: компаньоны по совпадающему имени.
    for (const a of audios) {
      const base = a.file.name.replace(/\.[^.]+$/, "").toLowerCase();
      const same = (exts: string[]) =>
        items.find(
          (i) => i !== a && exts.includes(extOf(i.file.name)) && i.file.name.replace(/\.[^.]+$/, "").toLowerCase() === base,
        )?.file;
      groups.push({ audio: a.file, cover: same(IMAGE_EXT), lyrics: same(LYRICS_EXT) ?? same(["txt"]) });
    }
  }
  return groups;
}

/**
 * Разложить один трек в свою папку.
 * isDuplicate — если такой трек уже есть в библиотеке, ничего не пишем и возвращаем "duplicate".
 */
export async function importGroup(
  root: FileSystemDirectoryHandle,
  g: ImportGroup,
  isDuplicate?: (title: string, artist: string, duration?: number) => boolean,
): Promise<Track | "duplicate" | null> {
  const tags = await readTags(g.audio);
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
  // В тегах выгрузок бывает «песня.mp3» — расширение в названии не нужно.
  const title = ((meta?.title || tags.title || fromName.title).replace(AUDIO_SUFFIX, "").trim() || fromName.title).slice(0, META_TEXT_MAX);
  const artist = (meta?.artist || tags.artist || fromName.artist || "Неизвестный исполнитель").slice(0, META_TEXT_MAX);
  if (isDuplicate?.(title, artist, tags.duration)) return "duplicate";
  const dirName = await uniqueDirName(root, title);
  const dir = await root.getDirectoryHandle(dirName, { create: true });

  const ext = extOf(g.audio.name) || "mp3";
  await writeFile(dir, `audio.${ext}`, g.audio);
  if (g.cover) await writeFile(dir, `cover.${extOf(g.cover.name) || "jpg"}`, g.cover);
  else if (tags.cover) await writeFile(dir, tags.cover.type.includes("png") ? "cover.png" : "cover.jpg", tags.cover);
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

export interface LooseFile {
  file: File;
  path: string;
  dir: FileSystemDirectoryHandle;
  name: string;
}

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
            items.push({ file: await h.getFile(), path: prefix + h.name, dir, name: h.name });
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
  const audioCount = items.filter((i) => AUDIO_EXT.includes(extOf(i.name))).length;
  return { items: audioCount ? items : [], audioCount };
}

/** Собрать файлы из перетаскивания: поддерживаются и папки. */
export async function collectDropped(dt: DataTransfer, onError?: (msg: string) => void): Promise<{ file: File; path: string }[]> {
  const out: { file: File; path: string }[] = [];
  const items = Array.from(dt.items).filter((i) => i.kind === "file");
  const handles = await Promise.all(items.map((i) => i.getAsFileSystemHandle?.() ?? Promise.resolve(null)));
  if (handles.some(Boolean)) {
    for (const h of handles) if (h) await walkHandle(h, "", out);
    return expandZips(out, onError);
  }
  // Запасной путь: webkitGetAsEntry
  const entries = items.map((i) => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
  for (const e of entries) await walkEntry(e, "", out);
  return expandZips(out, onError);
}

async function walkHandle(h: FileSystemHandle, prefix: string, out: { file: File; path: string }[]) {
  if (h.kind === "file") {
    out.push({ file: await (h as FileSystemFileHandle).getFile(), path: prefix + h.name });
  } else {
    for await (const c of (h as FileSystemDirectoryHandle).values()) await walkHandle(c, `${prefix}${h.name}/`, out);
  }
}

function walkEntry(e: FileSystemEntry, prefix: string, out: { file: File; path: string }[]): Promise<void> {
  return new Promise((resolve) => {
    if (e.isFile) {
      (e as FileSystemFileEntry).file(
        (f) => {
          out.push({ file: f, path: prefix + f.name });
          resolve();
        },
        () => resolve(),
      );
    } else {
      const reader = (e as FileSystemDirectoryEntry).createReader();
      const all: FileSystemEntry[] = [];
      const read = () =>
        reader.readEntries(async (batch) => {
          if (!batch.length) {
            for (const c of all) await walkEntry(c, `${prefix}${e.name}/`, out);
            resolve();
          } else {
            all.push(...batch);
            read();
          }
        }, () => resolve());
      read();
    }
  });
}

/** Файлы из <input webkitdirectory> или обычного выбора. */
export function fromFileList(list: FileList | File[]): { file: File; path: string }[] {
  return Array.from(list).map((f) => ({ file: f, path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name }));
}

/** Распакованное держим в памяти — больше этого вкладка может не пережить. */
const ZIP_MAX = 2 * 1024 ** 3;
const ZIP_EXT = new Set([...AUDIO_EXT, ...IMAGE_EXT, ...VIDEO_EXT, ...LYRICS_EXT, "txt", "json"]);

/** Архивы → их файлы. Битый или слишком большой архив пропускаем и говорим об этом через onError. */
export async function expandZips(files: { file: File; path: string }[], onError?: (msg: string) => void) {
  const out: { file: File; path: string }[] = [];
  for (const f of files) {
    if (extOf(f.file.name) !== "zip") {
      out.push(f);
      continue;
    }
    let data: Record<string, Uint8Array>;
    try {
      const { unzipSync } = await import("fflate");
      let total = 0;
      data = unzipSync(new Uint8Array(await f.file.arrayBuffer()), {
        filter: (x) => {
          if (!ZIP_EXT.has(extOf(x.name)) || x.name.startsWith("__MACOSX/")) return false;
          total += x.originalSize;
          if (total > ZIP_MAX) throw new Error("TOO_BIG");
          return true;
        },
      });
    } catch (e) {
      console.warn("zip", f.file.name, e);
      onError?.(
        (e as Error).message === "TOO_BIG"
          ? `«${f.file.name}» слишком большой — распакуйте его и добавьте папкой`
          : `«${f.file.name}» не открылся — архив повреждён или слишком большой`,
      );
      continue;
    }
    for (const [p, bytes] of Object.entries(data)) {
      if (p.endsWith("/") || !bytes.length) continue;
      const name = p.split("/").pop()!;
      out.push({ file: new File([bytes as BlobPart], name), path: `${f.file.name}/${p}` });
    }
  }
  return out;
}
