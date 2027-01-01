import { getOnlineCache, setOnlineCache } from "./cache";

export type CatalogKind = "track" | "artist" | "album" | "playlist";

export interface CatalogHit {
  source: "deezer" | "itunes";
  kind: CatalogKind;
  id: string;
  title: string;
  artist?: string;
  album?: string;
  cover?: string;
  preview?: string;
  url?: string;
  releaseDate?: string;
}

const CACHE_AGE = 12 * 60 * 60 * 1000;
const inflight = new Map<string, Promise<CatalogHit[]>>();
const CATALOG_KINDS = new Set<CatalogKind>(["track", "artist", "album", "playlist"]);
const HEALTH_KEY = "lira:catalog-health:v1";
type Provider = "deezer" | "itunes";
type Health = Record<Provider, { ok: number; fail: number }>;

function isCatalogHit(value: unknown): value is CatalogHit {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<CatalogHit>;
  const https = (value: unknown) => {
    if (typeof value !== "string") return false;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && [/(^|\.)deezer\.com$/, /(^|\.)dzcdn\.net$/, /(^|\.)apple\.com$/, /(^|\.)mzstatic\.com$/].some((pattern) => pattern.test(url.hostname));
    } catch {
      return false;
    }
  };
  return (
    (item.source === "deezer" || item.source === "itunes") &&
    typeof item.kind === "string" && CATALOG_KINDS.has(item.kind as CatalogKind) &&
    typeof item.id === "string" && typeof item.title === "string" &&
    (!item.cover || https(item.cover)) &&
    (!item.preview || https(item.preview)) &&
    (!item.url || https(item.url))
  );
}

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const allowed = [/(^|\.)deezer\.com$/, /(^|\.)dzcdn\.net$/, /(^|\.)apple\.com$/, /(^|\.)mzstatic\.com$/];
    return url.protocol === "https:" && allowed.some((pattern) => pattern.test(host)) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

async function json<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Сервис ответил ${response.status}`);
    const body: unknown = await response.json();
    if (!body || typeof body !== "object") throw new Error("Сервис прислал некорректный ответ");
    return body as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("Сервис слишком долго не отвечает");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function deezerHits(kind: CatalogKind, value: unknown): CatalogHit[] {
  if (!value || typeof value !== "object") return [];
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "number" || typeof row.id === "string" ? String(row.id) : "";
  const artist = row.artist && typeof row.artist === "object" ? (row.artist as Record<string, unknown>) : undefined;
  const album = row.album && typeof row.album === "object" ? (row.album as Record<string, unknown>) : undefined;
  const user = row.user && typeof row.user === "object" ? (row.user as Record<string, unknown>) : undefined;
  const name = kind === "track" ? row.title : row.name ?? row.title;
  const title = typeof name === "string" ? name.trim() : "";
  if (!id || !title) return [];
  const artistName = typeof artist?.name === "string" ? artist.name : undefined;
  const albumName = typeof album?.title === "string" ? album.title : undefined;
  const image = row.picture_medium ?? row.cover_medium ?? row.cover;
  return [{
    source: "deezer",
    kind,
    id,
    title,
    artist: artistName ?? (typeof user?.name === "string" ? user.name : undefined),
    album: albumName,
    cover: safeUrl(image),
    preview: safeUrl(row.preview),
    url: safeUrl(row.link),
    releaseDate: typeof row.release_date === "string" ? row.release_date : undefined,
  }];
}

async function searchDeezer(kind: CatalogKind, query: string): Promise<CatalogHit[]> {
  const endpoint = kind === "track" ? "track" : kind;
  const response = await json<{ data?: unknown[]; error?: { message?: string } }>(
    `/api/deezer/search/${endpoint}?limit=20&q=${encodeURIComponent(query)}`,
  );
  if (response.error) throw new Error(response.error.message || "Deezer не выполнил поиск");
  return (Array.isArray(response.data) ? response.data : []).flatMap((item) => deezerHits(kind, item));
}

const ITUNES_ENTITY: Partial<Record<CatalogKind, string>> = {
  track: "song",
  artist: "musicArtist",
  album: "album",
};

async function searchItunes(kind: CatalogKind, query: string): Promise<CatalogHit[]> {
  const entity = ITUNES_ENTITY[kind];
  if (!entity) return [];
  const url = `https://itunes.apple.com/search?media=music&entity=${entity}&limit=20&term=${encodeURIComponent(query)}`;
  const response = await json<{ results?: unknown[] }>(url);
  return (Array.isArray(response.results) ? response.results : []).flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const titleValue = kind === "track" ? row.trackName : kind === "album" ? row.collectionName : row.artistName;
    const title = typeof titleValue === "string" ? titleValue.trim() : "";
    const rawId = kind === "track" ? row.trackId : kind === "album" ? row.collectionId : row.artistId;
    const id = typeof rawId === "number" || typeof rawId === "string" ? String(rawId) : "";
    if (!title || !id) return [];
    const artwork = typeof row.artworkUrl100 === "string" ? row.artworkUrl100.replace(/\/\d+x\d+bb\./, "/600x600bb.") : undefined;
    return [{
      source: "itunes" as const,
      kind,
      id,
      title,
      artist: typeof row.artistName === "string" ? row.artistName : undefined,
      album: typeof row.collectionName === "string" ? row.collectionName : undefined,
      cover: safeUrl(artwork),
      preview: safeUrl(row.previewUrl),
      url: safeUrl(kind === "artist" ? row.artistLinkUrl : kind === "album" ? row.collectionViewUrl : row.trackViewUrl),
      releaseDate: typeof row.releaseDate === "string" ? row.releaseDate.slice(0, 10) : undefined,
    }];
  });
}

function providerOrder(kind: CatalogKind): Provider[] {
  const providers: Provider[] = kind === "playlist" ? ["deezer"] : ["deezer", "itunes"];
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(HEALTH_KEY) ?? "null");
    if (saved && typeof saved === "object") {
      const health = saved as Partial<Health>;
      const score = (provider: Provider) => {
        const item = health[provider];
        return item && Number.isFinite(item.ok) && Number.isFinite(item.fail) ? (item.ok + 2) / (item.ok + item.fail + 3) : 0.667;
      };
      return providers.sort((a, b) => score(b) - score(a));
    }
  } catch (error) {
    console.warn("Приоритет интернет-каталогов не прочитан", error);
  }
  return providers;
}

function markProvider(provider: Provider, ok: boolean): void {
  try {
    const saved = JSON.parse(localStorage.getItem(HEALTH_KEY) ?? "null") as Partial<Health> | null;
    const health: Health = {
      deezer: { ok: Number(saved?.deezer?.ok) || 0, fail: Number(saved?.deezer?.fail) || 0 },
      itunes: { ok: Number(saved?.itunes?.ok) || 0, fail: Number(saved?.itunes?.fail) || 0 },
    };
    const total = health[provider].ok + health[provider].fail;
    if (total >= 100) {
      health[provider].ok = Math.round(health[provider].ok / 2);
      health[provider].fail = Math.round(health[provider].fail / 2);
    }
    health[provider][ok ? "ok" : "fail"]++;
    localStorage.setItem(HEALTH_KEY, JSON.stringify(health));
  } catch (error) {
    console.warn("Надёжность интернет-каталогов не сохранена", error);
  }
}

/** Deezer is tried first; Apple's public catalog is a fallback for music metadata. */
export function searchCatalog(kind: CatalogKind, input: string): Promise<CatalogHit[]> {
  const query = input.trim().replace(/\s+/g, " ");
  const key = `catalog:${kind}:${query.toLowerCase()}`;
  if (query.length < 2) return Promise.resolve([]);
  const cached = getOnlineCache<unknown>(key, CACHE_AGE);
  if (Array.isArray(cached)) {
    const valid = cached.filter(isCatalogHit);
    if (valid.length) return Promise.resolve(valid);
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const request = (async () => {
    const failures: string[] = [];
    for (const provider of providerOrder(kind)) {
      try {
        const result = provider === "deezer" ? await searchDeezer(kind, query) : await searchItunes(kind, query);
        markProvider(provider, true);
        if (result.length) {
          setOnlineCache(key, result);
          return result;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "ошибка запроса";
        failures.push(`${provider === "deezer" ? "Deezer" : "Apple Music"}: ${message}`);
        markProvider(provider, false);
      }
    }
    if (failures.length === providerOrder(kind).length) throw new Error(`Музыкальные каталоги не ответили. ${failures.join(". ")}`);
    setOnlineCache(key, []);
    return [];
  })().finally(() => inflight.delete(key));
  inflight.set(key, request);
  return request;
}
