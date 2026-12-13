// Импорт плейлиста/альбома Яндекс Музыки по ссылке.
// ЯМ отдаёт список треков только из России и без CORS — поэтому запрос идёт через локального помощника
// (transcriber/server.py, GET /ym): он работает на компьютере пользователя. Берём только список треков, не аудио.

import { helperBase } from "../lyrics/transcribe";

export interface YmTrack {
  title: string;
  artist: string;
  duration?: number;
  cover?: string | null;
}

export interface YmList {
  kind: "playlist" | "album";
  title: string;
  owner: string;
  cover: string | null;
  tracks: YmTrack[];
  total?: number;
}

/** Ссылка именно на Яндекс Музыку, а не на что угодно со словом «yandex» внутри. */
export function ymUrl(s: string | undefined): string | null {
  const raw = (s ?? "").trim();
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    if (u.protocol === "http:") u.protocol = "https:";
    return u.protocol === "https:" && /^(music|m\.music)\.yandex\.(ru|com|by|kz|uz|com\.tr)$/i.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

/** Похоже на ссылку ЯМ на плейлист или альбом. */
export function isYmLink(s: string): boolean {
  const u = ymUrl(s);
  return !!u && /\/(playlists|album)\/[\w.-]+/i.test(new URL(u).pathname);
}

export async function fetchYmList(helper: string, link: string): Promise<YmList> {
  const base = helperBase(helper);
  let res: Response;
  try {
    res = await fetch(`${base}/ym?url=${encodeURIComponent(link.trim())}`);
  } catch {
    throw new Error("HELPER_OFF");
  }
  if (res.status === 404 && !(res.headers.get("content-type") ?? "").includes("json")) throw new Error("HELPER_OLD");
  const j = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 404 && j?.error === "не найдено") throw new Error("HELPER_OLD");
    throw new Error(j?.error ?? `Ошибка ${res.status}`);
  }
  return j as YmList;
}
