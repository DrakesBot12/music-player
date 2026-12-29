import type { BackgroundSpec, Track, TrackMeta } from "../types";
import { sanitizeMeta } from "./meta";
import { STATS_DIR } from "../stats/folder";
import { STICKERS_JSON } from "../stickers";
import { AUDIO_EXT, IMAGE_EXT, LYRICS_EXT, VIDEO_EXT, extOf, listEntries, readJSONChecked, tryGetFile, writeFile, writeJSON } from "../storage/fs";

export const TRACK_JSON = "track.json";
export const LIBRARY_JSON = "library.json";
export const FONTS_DIR = "fonts";
export const SKIP_DIRS = new Set([FONTS_DIR, STATS_DIR, ".trash"]);

interface FolderFiles {
  audio?: string;
  cover?: string;
  lyrics?: string;
  background?: string;
  backgroundMedia?: "video" | "image";
  hasMeta: boolean;
  audioCount: number;
}

export function classify(names: string[]): FolderFiles {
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
export const NUMBER_PREFIX = /^\s*(\d{1,4})\s*[.)_\-–]\s*/;
/** Лишнее расширение в конце: «песня.mp3.mp3», тег «песня.mp3». */
export const AUDIO_SUFFIX = new RegExp(`\\.(${AUDIO_EXT.join("|")})$`, "i");

export function splitFileName(name: string) {
  const base = name
    .replace(/\.[^.]+$/, "")
    .replace(AUDIO_SUFFIX, "")
    .replace(NUMBER_PREFIX, "");
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), title: m[2].trim() };
  return { artist: "", title: base.trim() };
}

export async function readTags(file: File, needCover = true) {
  try {
    const { parseBlob, selectCover } = await import("music-metadata");
    const md = await parseBlob(file, {
      duration: true,
      skipPostHeaders: true,
      skipCovers: !needCover, // <-- не парсим и не достаём картинку
    });
    const pic = needCover ? selectCover(md.common.picture) : null;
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
  /** Сюда — папки, которые не прочитались */
  failed?: string[],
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
        failed?.push(d.name);
      }
      onProgress?.(++done, dirs.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out.sort((a, b) => b.addedAt - a.addedAt);
}
