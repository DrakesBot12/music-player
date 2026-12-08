// Общая библиотека в Supabase: треки — строки таблицы tracks, файлы — бакет «tracks» (папка = id трека).
// Публичные адрес и ключ проекта попадают в сборку; права решают политики RLS на стороне базы.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { BackgroundSpec, LibraryData, LyricStyle, Playlist, StylePreset, Track, TrackMeta } from "./types";
import { IMAGE_EXT, extOf } from "./storage/fs";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const cloudConfigured = !!(SB_URL && SB_KEY);
const BUCKET = "tracks";
/** Ограничение бакета на один файл. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

let client: SupabaseClient | null = null;
export function sb() {
  if (!client) client = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, storageKey: "msc-owner" } });
  return client;
}

export interface TrackRow {
  id: string;
  meta: TrackMeta;
  audio_file: string;
  cover_file: string | null;
  background_file: string | null;
  has_lyrics: boolean;
  has_plain: boolean;
  rev: number;
  ready?: boolean;
  created_at?: string;
}

function rowToTrack(r: TrackRow): Track {
  let background: BackgroundSpec | null | undefined = r.meta.background;
  if (r.background_file && background?.kind !== "youtube") {
    background = { kind: "file", file: r.background_file, media: IMAGE_EXT.includes(extOf(r.background_file)) ? "image" : "video" };
  }
  if (background?.kind === "file" && !r.background_file) background = null;
  return {
    ...r.meta,
    background,
    id: r.id,
    audioFile: r.audio_file,
    coverFile: r.cover_file ?? undefined,
    backgroundFile: r.background_file ?? undefined,
    hasLyrics: r.has_lyrics,
    hasPlainLyrics: r.has_plain,
    rev: Number(r.rev) || 0,
  };
}

const fail = (what: string, e: { message: string } | null) => {
  if (e) throw new Error(`${what}: ${e.message}`);
};

export async function fetchTracks(): Promise<Track[]> {
  const out: Track[] = [];
  // PostgREST отдаёт не больше 1000 строк за раз
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb()
      .from("tracks")
      .select("id, meta, audio_file, cover_file, background_file, has_lyrics, has_plain, rev")
      .eq("ready", true)
      .order("created_at", { ascending: false })
      .range(from, from + 999);
    fail("Треки не загрузились", error);
    out.push(...(data as TrackRow[]).map(rowToTrack));
    if (!data || data.length < 1000) break;
  }
  return out.sort((a, b) => b.addedAt - a.addedAt);
}

export async function patchTrackRow(id: string, patch: Partial<TrackRow>) {
  const { error } = await sb().from("tracks").update(patch).eq("id", id);
  fail("Трек не сохранён", error);
}

/** Публичный адрес файла трека; rev сбрасывает кэш после замены файла. */
function objectUrl(path: string, rev?: number) {
  const enc = path.split("/").map(encodeURIComponent).join("/");
  return `${SB_URL}/storage/v1/object/public/${BUCKET}/${enc}${rev ? `?v=${rev}` : ""}`;
}
export const trackFileUrl = (t: Track, name: string) => objectUrl(`${t.id}/${name}`, t.rev);

const MIME: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg",
  opus: "audio/ogg", wav: "audio/wav", weba: "audio/webm", webm: "video/webm", mp4: "video/mp4", mov: "video/quicktime",
  m4v: "video/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", lrc: "text/plain;charset=utf-8", txt: "text/plain;charset=utf-8",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
};

export async function uploadObject(path: string, data: Blob | string, upsert = false) {
  const ext = extOf(path);
  const body = typeof data === "string" ? new Blob([data], { type: MIME[ext] }) : data;
  const { error } = await sb()
    .storage.from(BUCKET)
    .upload(path, body, { upsert, contentType: MIME[ext] || body.type || "application/octet-stream", cacheControl: "31536000" });
  fail(`Файл ${path.split("/").pop()} не загрузился`, error);
}

export async function removeObjects(paths: string[]) {
  if (!paths.length) return;
  const { error } = await sb().storage.from(BUCKET).remove(paths);
  fail("Файлы не удалены", error);
}

/** Удалить трек целиком: файлы и строку (запросы на удаление уходят каскадом). */
export async function deleteCloudTrack(id: string) {
  const { data } = await sb().storage.from(BUCKET).list(id, { limit: 100 });
  await removeObjects((data ?? []).map((f) => `${id}/${f.name}`));
  const { error } = await sb().from("tracks").delete().eq("id", id);
  fail("Трек не удалён", error);
}

/** Новый трек: строка → файлы → «готово». Пока не готов, его никто не видит. */
export async function createCloudTrack(
  t: Track,
  files: { name: string; blob: Blob }[],
  meta: TrackMeta,
): Promise<Track> {
  const id = crypto.randomUUID();
  const rev = Date.now();
  const row: TrackRow = {
    id,
    meta,
    audio_file: t.audioFile,
    cover_file: t.coverFile ?? null,
    background_file: t.backgroundFile ?? null,
    has_lyrics: t.hasLyrics,
    has_plain: files.some((f) => f.name === "lyrics.txt"),
    rev,
  };
  const ins = await sb().from("tracks").insert(row);
  fail("Трек не добавлен", ins.error);
  for (const f of files) await uploadObject(`${id}/${f.name}`, f.blob);
  const { data: ok, error } = await sb().rpc("finish_track", { track_id: id });
  fail("Трек не завершён", error);
  if (!ok) throw new Error("Аудио не загрузилось");
  return rowToTrack(row);
}

// ── общие данные (плейлисты, стили, шрифты) ───────────────────────

export interface SharedData {
  playlists: Playlist[];
  presets: StylePreset[];
  artistStyles: Record<string, LyricStyle>;
  googleFonts: string[];
  defaultStyle?: LyricStyle;
}
export const sharedPart = (d: LibraryData): SharedData => ({
  playlists: d.playlists,
  presets: d.presets,
  artistStyles: d.artistStyles,
  googleFonts: d.googleFonts,
  defaultStyle: d.settings.defaultStyle,
});

export async function fetchShared(): Promise<Partial<SharedData> | null> {
  const { data, error } = await sb().from("shared").select("data").eq("id", 1).maybeSingle();
  fail("Общие данные не загрузились", error);
  return (data?.data as Partial<SharedData>) ?? null;
}

export async function saveShared(s: SharedData) {
  const { error } = await sb().from("shared").update({ data: s }).eq("id", 1);
  fail("Плейлисты и стили не сохранены", error);
}

// ── шрифты ────────────────────────────────────────────────────────

const b64url = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

export interface CloudFont {
  /** путь в хранилище, по нему же удаляем */
  path: string;
  /** исходное имя файла */
  name: string;
  url: string;
}

export async function listCloudFonts(): Promise<CloudFont[]> {
  const { data, error } = await sb().storage.from(BUCKET).list("fonts", { limit: 500 });
  fail("Шрифты не загрузились", error);
  const out: CloudFont[] = [];
  for (const f of data ?? []) {
    const m = f.name.match(/^f_([A-Za-z0-9_-]+)\.(ttf|otf|woff2?)$/);
    if (!m) continue;
    try {
      out.push({ path: `fonts/${f.name}`, name: `${unb64url(m[1])}.${m[2]}`, url: objectUrl(`fonts/${f.name}`) });
    } catch {
      /* чужой файл — пропускаем */
    }
  }
  return out;
}

/** Загрузить файл шрифта; возвращает его путь в хранилище. */
export async function uploadCloudFont(file: File): Promise<string> {
  const stem = file.name.replace(/\.[^.]+$/, "");
  const path = `fonts/f_${b64url(stem)}.${extOf(file.name)}`;
  await uploadObject(path, file, true);
  return path;
}

// ── владелец и запросы на удаление ────────────────────────────────

export async function signIn(email: string, password: string) {
  const { error } = await sb().auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "Неверная почта или пароль" : error.message);
}
export const signOut = () => sb().auth.signOut();

export async function requestDeletion(trackId: string, reason: string) {
  const { error } = await sb().from("delete_requests").insert({ track_id: trackId, reason: reason.trim() });
  fail("Запрос не отправлен", error);
}

export interface DeleteRequest {
  id: number;
  track_id: string;
  reason: string;
  created_at: string;
  tracks: { meta: TrackMeta } | null;
}
export async function fetchRequests(): Promise<DeleteRequest[]> {
  const { data, error } = await sb()
    .from("delete_requests")
    .select("id, track_id, reason, created_at, tracks(meta)")
    .order("created_at", { ascending: false });
  fail("Запросы не загрузились", error);
  return (data ?? []) as unknown as DeleteRequest[];
}
export async function dismissRequest(id: number) {
  const { error } = await sb().from("delete_requests").delete().eq("id", id);
  fail("Запрос не удалён", error);
}

/** Загрузки, которые бросили на полпути (старше часа и не готовы). */
export async function fetchStaleUploads(): Promise<string[]> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { data, error } = await sb().from("tracks").select("id").eq("ready", false).lt("created_at", hourAgo);
  fail("Не получилось проверить загрузки", error);
  return (data ?? []).map((r) => r.id as string);
}
