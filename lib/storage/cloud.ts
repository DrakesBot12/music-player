// Облако владельца в Supabase: треки — строки таблицы tracks, файлы — закрытый бакет «tracks» (папка = id трека).
// Публичные адрес и ключ проекта попадают в сборку; права решают политики RLS на стороне базы.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { BackgroundSpec, LibraryData, LyricStyle, Playlist, StylePreset, Track, TrackMeta } from "../types";
import { IMAGE_EXT, extOf } from "./fs";
import { mergeShared } from "../library/mergeShared";
import { sanitizeMeta } from "../library/meta";
import { linkTo } from "./links";

export { forgetLinks } from "./links";

const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SB_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const cloudConfigured = !!(SB_URL && SB_KEY);
const BUCKET = "tracks";
const SESSION = "msc-owner";
/** Ограничение бакета на один файл. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

let client: Promise<SupabaseClient> | null = null;
let loaded: SupabaseClient | null = null;
const waiting: ((c: SupabaseClient) => void)[] = [];
/** Код облака грузится при первом обращении: кто облаком не пользуется, тому он и не нужен */
export function sb() {
  if (!client)
    client = import("@supabase/supabase-js").then(({ createClient }) => {
      loaded = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, storageKey: SESSION } });
      for (const f of waiting.splice(0)) f(loaded);
      return loaded;
    });
  return client;
}
/** Сделать, как только облако подгрузится (а если уже — сразу) */
export function whenLoaded(f: (c: SupabaseClient) => void) {
  if (loaded) f(loaded);
  else waiting.push(f);
}

/** Есть ли на устройстве вход. Настоящий ли он, решает база (checkAdmin). */
export function signedIn() {
  try {
    return cloudConfigured && !!localStorage.getItem(SESSION);
  } catch {
    return false;
  }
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
  // проверяем типы: один «кривой» трек не должен ронять весь список
  const meta = sanitizeMeta(r.meta, { title: "Без названия" });
  let background: BackgroundSpec | null | undefined = meta.background;
  if (r.background_file && background?.kind !== "youtube") {
    background = { kind: "file", file: r.background_file, media: IMAGE_EXT.includes(extOf(r.background_file)) ? "image" : "video" };
  }
  if (background?.kind === "file" && !r.background_file) background = null;
  return {
    ...meta,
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
    const { data, error } = await (await sb())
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
  const { error } = await (await sb()).from("tracks").update(patch).eq("id", id);
  fail("Трек не сохранён", error);
}

async function sign(paths: string[], seconds: number) {
  const { data, error } = await (await sb()).storage.from(BUCKET).createSignedUrls(paths, seconds);
  fail("Облако не дало адрес файла", error);
  return new Map((data ?? []).flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl] as const] : [])));
}
/** Временный адрес файла трека; rev сбрасывает кэш после замены файла. */
export const trackFileUrl = (t: Track, name: string) => linkTo(`${t.id}/${name}`, t.rev, sign);

const MIME: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg",
  opus: "audio/ogg", wav: "audio/wav", weba: "audio/webm", webm: "video/webm", mp4: "video/mp4", mov: "video/quicktime",
  m4v: "video/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", lrc: "text/plain", txt: "text/plain",
  ttf: "font/ttf", otf: "font/otf", woff: "font/woff", woff2: "font/woff2",
};

export async function uploadObject(path: string, data: Blob | string, upsert = false) {
  const ext = extOf(path);
  const body = typeof data === "string" ? new Blob([data], { type: MIME[ext] }) : data;
  const { error } = await (await sb())
    .storage.from(BUCKET)
    .upload(path, body, { upsert, contentType: MIME[ext] || body.type || "application/octet-stream", cacheControl: "31536000" });
  fail(`Файл ${path.split("/").pop()} не загрузился`, error);
}

export async function removeObjects(paths: string[]) {
  if (!paths.length) return;
  const { error } = await (await sb()).storage.from(BUCKET).remove(paths);
  fail("Файлы не удалены", error);
}

/**
 * Удалить трек целиком: сначала строку, потом файлы.
 * Наоборот нельзя: если строка не удалится, трек останется в списке, но без звука.
 */
export async function deleteCloudTrack(id: string) {
  const { data } = await (await sb()).storage.from(BUCKET).list(id, { limit: 100 });
  const { data: gone, error } = await (await sb()).from("tracks").delete().eq("id", id).select("id");
  fail("Трек не удалён", error);
  if (!gone?.length) throw new Error("Трек не удалён: его уже нет или это может только владелец");
  await removeObjects((data ?? []).map((f) => `${id}/${f.name}`)).catch((e) => console.warn("Файлы трека остались в хранилище", id, e));
}

/** Новый трек: строка → файлы → «готово». Пока не готов, в списке его нет. */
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
  const ins = await (await sb()).from("tracks").insert(row);
  fail("Трек не добавлен", ins.error);
  for (const f of files) await uploadObject(`${id}/${f.name}`, f.blob);
  const { data: ok, error } = await (await sb()).rpc("finish_track", { track_id: id });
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

// Аудит A-07: общие данные пишем, только если знаем, с какой версии начинали
// (updated_at). Если другое устройство успело записать раньше — перечитываем
// и сливаем: чужие правки остаются, наши ложатся поверх (lib/library/mergeShared.ts).
let sharedSeen: string | null = null;
let sharedBase: Partial<SharedData> = {};

export async function fetchShared(): Promise<Partial<SharedData> | null> {
  const { data, error } = await (await sb()).from("shared").select("data, updated_at").eq("id", 1).maybeSingle();
  fail("Общие данные не загрузились", error);
  // строка есть всегда; не видна — значит, вход не подтвердился, и пустое за настоящее не принимаем
  if (!data) throw new Error("Общие данные не загрузились: нужен вход владельца");
  sharedSeen = (data?.updated_at as string | undefined) ?? null;
  sharedBase = (data?.data as Partial<SharedData>) ?? {};
  return (data?.data as Partial<SharedData>) ?? null;
}

/** Записать общие данные. Возвращает то, что в итоге лежит в базе (после слияния). */
export async function saveShared(s: SharedData): Promise<SharedData> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const stamp = new Date().toISOString();
    let q = (await sb()).from("shared").update({ data: s, updated_at: stamp }).eq("id", 1);
    if (sharedSeen) q = q.eq("updated_at", sharedSeen);
    const { data, error } = await q.select("updated_at");
    fail("Плейлисты и стили не сохранены", error);
    if (data?.length) {
      sharedSeen = data[0].updated_at as string;
      sharedBase = s;
      return s;
    }
    // Версия устарела: кто-то записал раньше нас.
    const base = sharedBase;
    const fresh = (await fetchShared()) ?? {};
    s = mergeShared(base, s, fresh) as SharedData;
  }
  throw new Error("Плейлисты и стили не сохранены: их одновременно меняют на другом устройстве — попробуйте ещё раз");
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
}

export async function listCloudFonts(): Promise<CloudFont[]> {
  const { data, error } = await (await sb()).storage.from(BUCKET).list("fonts", { limit: 500 });
  fail("Шрифты не загрузились", error);
  const out: CloudFont[] = [];
  for (const f of data ?? []) {
    const m = f.name.match(/^f_([A-Za-z0-9_-]+)\.(ttf|otf|woff2?)$/);
    if (!m) continue;
    try {
      out.push({ path: `fonts/${f.name}`, name: `${unb64url(m[1])}.${m[2]}` });
    } catch {
      /* чужой файл — пропускаем */
    }
  }
  return out;
}

export async function readCloudFont(path: string): Promise<ArrayBuffer> {
  const { data, error } = await (await sb()).storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Шрифт не скачался: ${error?.message ?? path}`);
  return data.arrayBuffer();
}

/** Загрузить файл шрифта; возвращает его путь в хранилище. */
export async function uploadCloudFont(file: File): Promise<string> {
  const stem = file.name.replace(/\.[^.]+$/, "");
  const path = `fonts/f_${b64url(stem)}.${extOf(file.name)}`;
  await uploadObject(path, file, true);
  return path;
}

// ── владелец ──────────────────────────────────────────────────────

export async function signIn(email: string, password: string) {
  const { error } = await (await sb()).auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "Неверная почта или пароль" : error.message);
  // войти может и не владелец (если регистрация в Supabase открыта) — такой сессии не держим
  const owner = await checkAdmin();
  if (!owner) {
    await (await sb()).auth.signOut();
    throw new Error(owner === null ? "Нет связи с облаком, попробуйте ещё раз" : "Этот аккаунт не владелец библиотеки");
  }
}
export const signOut = async () => (await sb()).auth.signOut();

/** Владелец ли текущая сессия — решает база (public.is_admin: id в таблице admins), не клиент. null — спросить не вышло (нет сети). */
export async function checkAdmin(): Promise<boolean | null> {
  const { data, error } = await (await sb()).rpc("is_admin");
  return error ? null : data === true;
}

/** Загрузки, которые бросили на полпути (старше часа и не готовы). */
export async function fetchStaleUploads(): Promise<string[]> {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { data, error } = await (await sb()).from("tracks").select("id").eq("ready", false).lt("created_at", hourAgo);
  fail("Не получилось проверить загрузки", error);
  return (data ?? []).map((r) => r.id as string);
}
