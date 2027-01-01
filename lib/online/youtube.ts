import { getOnlineCache, setOnlineCache } from "./cache";

export interface YouTubeClip {
  id: string;
  title: string;
  channel: string;
  description: string;
  thumbnail: string;
}

export type YouTubeIssue = "missing-key" | "quota" | "invalid-key" | "network" | "service";

export class YouTubeSearchError extends Error {
  constructor(message: string, readonly issue: YouTubeIssue) {
    super(message);
    this.name = "YouTubeSearchError";
  }
}

const KEY = process.env.NEXT_PUBLIC_YOUTUBE_API_KEY?.trim() ?? "";
const KEY_STORAGE = "lira:youtube-api-key";
const CACHE_AGE = 24 * 60 * 60 * 1000;
const inflight = new Map<string, Promise<YouTubeClip[]>>();
const ID = /^[\w-]{11}$/;
const isClip = (value: unknown): value is YouTubeClip => {
  if (!value || typeof value !== "object") return false;
  const clip = value as Partial<YouTubeClip>;
  return typeof clip.id === "string" && ID.test(clip.id) && typeof clip.title === "string" &&
    typeof clip.channel === "string" && typeof clip.description === "string" &&
    typeof clip.thumbnail === "string" && /^https:\/\/(?:[\w-]+\.)?ytimg\.com\//.test(clip.thumbnail);
};

function currentKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE)?.trim() || KEY;
  } catch (error) {
    console.warn("Ключ YouTube не прочитан из настроек браузера", error);
    return KEY;
  }
}

export const hasYouTubeKey = () => (typeof window !== "undefined" ? currentKey().length > 0 : KEY.length > 0);

export function saveYouTubeKey(value: string): boolean {
  const key = value.trim();
  if (!/^[\w-]{20,128}$/.test(key)) return false;
  try {
    localStorage.setItem(KEY_STORAGE, key);
    return true;
  } catch (error) {
    throw new Error(`Ключ не сохранился в этом браузере: ${error instanceof Error ? error.message : "ошибка хранилища"}`);
  }
}

/** Search results are cached for a day because YouTube search uses a substantial quota. */
export function searchYouTubeClips(input: string): Promise<YouTubeClip[]> {
  const query = input.trim().replace(/\s+/g, " ");
  const apiKey = currentKey();
  if (!apiKey) return Promise.reject(new YouTubeSearchError("Добавьте ключ YouTube Data API v3 в настройках поиска.", "missing-key"));
  if (query.length < 2) return Promise.resolve([]);
  const key = `youtube:${query.toLowerCase()}`;
  const cached = getOnlineCache<unknown>(key, CACHE_AGE);
  if (Array.isArray(cached)) {
    const valid = cached.filter(isClip);
    if (valid.length) return Promise.resolve(valid);
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const params = new URLSearchParams({
      part: "snippet",
      type: "video",
      videoEmbeddable: "true",
      safeSearch: "moderate",
      maxResults: "10",
      q: query,
      key: apiKey,
    });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let response: Response;
    try {
      response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, { signal: controller.signal });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new YouTubeSearchError("YouTube не ответил за 10 секунд. Проверьте соединение и повторите поиск.", "network");
      }
      throw new YouTubeSearchError("Не удалось подключиться к YouTube. Проверьте соединение и повторите поиск.", "network");
    } finally {
      clearTimeout(timeout);
    }

    const body = (await response.json().catch(() => null)) as {
      items?: {
        id?: { videoId?: unknown };
        snippet?: {
          title?: unknown;
          channelTitle?: unknown;
          description?: unknown;
          thumbnails?: {
            high?: { url?: unknown };
            medium?: { url?: unknown };
            default?: { url?: unknown };
          };
        };
      }[];
      error?: { errors?: { reason?: string }[] };
    } | null;
    if (!response.ok) {
      const reason = body?.error?.errors?.[0]?.reason;
      if (response.status === 403 && ["quotaExceeded", "dailyLimitExceeded", "dailyLimitExceededUnreg"].includes(reason ?? "")) {
        throw new YouTubeSearchError("Квота YouTube-поиска на сегодня закончилась. Результаты уже сохранены в кэше; попробуйте завтра.", "quota");
      }
      if (response.status === 403 && ["keyInvalid", "accessNotConfigured", "ipRefererBlocked"].includes(reason ?? "")) {
        throw new YouTubeSearchError("YouTube API отклонил ключ. Проверьте ограничения ключа и включение YouTube Data API v3.", "invalid-key");
      }
      throw new YouTubeSearchError(`YouTube не выполнил поиск (ошибка ${response.status}).`, "service");
    }
    const results = (body?.items ?? []).flatMap((item) => {
      const id = typeof item.id?.videoId === "string" ? item.id.videoId : "";
      const snippet = item.snippet;
      if (!ID.test(id) || !snippet || typeof snippet.title !== "string") return [];
      const thumbnail = [snippet.thumbnails?.high?.url, snippet.thumbnails?.medium?.url, snippet.thumbnails?.default?.url].find(
        (url): url is string => typeof url === "string" && url.startsWith("https://"),
      );
      return [{
        id,
        title: snippet.title,
        channel: typeof snippet.channelTitle === "string" ? snippet.channelTitle : "",
        description: typeof snippet.description === "string" ? snippet.description : "",
        thumbnail: thumbnail ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      }];
    });
    setOnlineCache(key, results);
    return results;
  })().finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}
