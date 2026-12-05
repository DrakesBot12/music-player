// Импорт плейлиста/альбома Яндекс Музыки по ссылке.
// ЯМ отдаёт список треков только из России и без CORS — поэтому запрос идёт через локального помощника
// (transcriber/server.py, GET /ym): он работает на компьютере пользователя. Берём только список треков, не аудио.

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

/** Похоже на ссылку ЯМ на плейлист или альбом. */
export function isYmLink(s: string): boolean {
  return /yandex\.[a-z]+\/(.*\/)?(playlists|album)\/[\w.-]+/i.test(s.trim());
}

export async function fetchYmList(helper: string, link: string): Promise<YmList> {
  let res: Response;
  try {
    res = await fetch(`${helper.replace(/\/$/, "")}/ym?url=${encodeURIComponent(link.trim())}`);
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
