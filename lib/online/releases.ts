import { artistKey, splitArtists } from "../artists";
import type { Track } from "../types";
import { getOnlineCache, setOnlineCache } from "./cache";

export interface RecentRelease {
  id: string;
  title: string;
  artist: string;
  cover?: string;
  releaseDate: string;
  url?: string;
}

export interface PremiereTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover?: string;
  preview?: string;
  url?: string;
}

export interface ReleaseBundle {
  releases: RecentRelease[];
  premiere: PremiereTrack[];
}

const CACHE_KEY = "releases:library";
const CACHE_AGE = 24 * 60 * 60 * 1000;
const DAYS_45 = 45 * 24 * 60 * 60 * 1000;

function secureUrl(value: unknown): string | undefined {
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

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Сервис ответил ${response.status}`);
  const value: unknown = await response.json();
  if (!value || typeof value !== "object") throw new Error("Сервис прислал некорректный ответ");
  return value as T;
}

function artistsInLibrary(tracks: Track[], liked: string[], history: { id: string; at: number }[]) {
  const likes = new Set(liked);
  const recent = new Map(history.map(({ id, at }, index) => [id, { at, index }]));
  const scores = new Map<string, { name: string; score: number }>();
  for (const track of tracks) {
    const listen = recent.get(track.id);
    const score = 1 + (likes.has(track.id) ? 3 : 0) + (listen ? 2 / (1 + listen.index / 10) : 0);
    for (const name of splitArtists(track.artist)) {
      const key = artistKey(name);
      if (!key) continue;
      const current = scores.get(key) ?? { name, score: 0 };
      current.score += score;
      scores.set(key, current);
    }
  }
  return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, 8).map((x) => x.name);
}

function recentDate(value: unknown, cutoff: number): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const at = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(at) && at <= Date.now() && at >= cutoff ? value : null;
}

async function getDeezerReleases(names: string[], cutoff: number): Promise<RecentRelease[]> {
  const output: RecentRelease[] = [];
  for (const name of names) {
    const found = await getJson<{ data?: { id: number; name: string }[] }>(
      `/api/deezer/search/artist?limit=5&q=${encodeURIComponent(name)}`,
    );
    const artist = found.data?.find((item) => artistKey(item.name) === artistKey(name));
    if (!artist) continue;
    const albums = await getJson<{ data?: Record<string, unknown>[] }>(`/api/deezer/artist/${artist.id}/albums?limit=20&order=RANKING`);
    for (const album of albums.data ?? []) {
      const releaseDate = recentDate(album.release_date, cutoff);
      const id = typeof album.id === "number" || typeof album.id === "string" ? String(album.id) : "";
      const title = typeof album.title === "string" ? album.title : "";
      if (!releaseDate || !id || !title) continue;
      const artistInfo = album.artist && typeof album.artist === "object" ? (album.artist as Record<string, unknown>) : null;
      output.push({
        id: `dz-${id}`,
        title,
        artist: typeof artistInfo?.name === "string" ? artistInfo.name : name,
        cover: secureUrl(album.cover_medium ?? album.cover),
        releaseDate,
        url: secureUrl(album.link),
      });
    }
  }
  return output;
}

async function getAppleReleases(names: string[], cutoff: number): Promise<RecentRelease[]> {
  const output: RecentRelease[] = [];
  for (const name of names) {
    const url = `https://itunes.apple.com/search?media=music&entity=album&limit=20&term=${encodeURIComponent(name)}`;
    const result = await getJson<{ results?: Record<string, unknown>[] }>(url);
    for (const album of result.results ?? []) {
      if (typeof album.artistName !== "string" || artistKey(album.artistName) !== artistKey(name)) continue;
      const releaseDate = typeof album.releaseDate === "string" ? recentDate(album.releaseDate.slice(0, 10), cutoff) : null;
      const id = typeof album.collectionId === "number" ? String(album.collectionId) : "";
      const title = typeof album.collectionName === "string" ? album.collectionName : "";
      if (!releaseDate || !id || !title) continue;
      output.push({
        id: `it-${id}`,
        title,
        artist: album.artistName,
        cover: secureUrl(typeof album.artworkUrl100 === "string" ? album.artworkUrl100.replace(/\/\d+x\d+bb\./, "/600x600bb.") : undefined),
        releaseDate,
        url: secureUrl(album.collectionViewUrl),
      });
    }
  }
  return output;
}

async function getDeezerPremiere(releases: RecentRelease[]): Promise<PremiereTrack[]> {
  const albums = releases.filter((item) => item.id.startsWith("dz-")).slice(0, 5);
  const tracks: PremiereTrack[] = [];
  for (const album of albums) {
    const id = album.id.slice(3);
    const result = await getJson<{ data?: Record<string, unknown>[] }>(`/api/deezer/album/${id}/tracks?limit=100`);
    for (const item of result.data ?? []) {
      const title = typeof item.title === "string" ? item.title : "";
      const trackId = typeof item.id === "number" || typeof item.id === "string" ? String(item.id) : "";
      const artist = item.artist && typeof item.artist === "object" ? (item.artist as Record<string, unknown>) : null;
      if (!title || !trackId) continue;
      tracks.push({
        id: `dz-${trackId}`,
        title,
        artist: typeof artist?.name === "string" ? artist.name : album.artist,
        album: album.title,
        cover: album.cover,
        preview: secureUrl(item.preview),
        url: secureUrl(item.link),
      });
      if (tracks.length >= 25) return tracks;
    }
  }
  return tracks;
}

async function getApplePremiere(releases: RecentRelease[]): Promise<PremiereTrack[]> {
  const albums = releases.filter((item) => item.id.startsWith("it-")).slice(0, 5);
  const tracks: PremiereTrack[] = [];
  for (const album of albums) {
    const result = await getJson<{ results?: Record<string, unknown>[] }>(
      `https://itunes.apple.com/lookup?id=${encodeURIComponent(album.id.slice(3))}&entity=song`,
    );
    for (const item of (result.results ?? []).filter((row) => typeof row.wrapperType === "string" && row.wrapperType === "track")) {
      if (typeof item.trackName !== "string") continue;
      tracks.push({
        id: `it-${String(item.trackId ?? tracks.length)}`,
        title: item.trackName,
        artist: typeof item.artistName === "string" ? item.artistName : album.artist,
        album: album.title,
        cover: album.cover,
        preview: secureUrl(item.previewUrl),
        url: secureUrl(item.trackViewUrl),
      });
      if (tracks.length >= 25) return tracks;
    }
  }
  return tracks;
}

export function getCachedReleaseBundle(): ReleaseBundle | null {
  const cached = getOnlineCache<unknown>(CACHE_KEY, CACHE_AGE);
  if (!cached || typeof cached !== "object") return null;
  const value = cached as Partial<ReleaseBundle>;
  const https = (url: unknown) => url === undefined || (typeof url === "string" && url.startsWith("https://"));
  const releases = Array.isArray(value.releases) ? value.releases.filter((item): item is RecentRelease =>
    !!item && typeof item.id === "string" && typeof item.title === "string" && typeof item.artist === "string" &&
    typeof item.releaseDate === "string" && https(item.cover) && https(item.url),
  ) : [];
  const premiere = Array.isArray(value.premiere) ? value.premiere.filter((item): item is PremiereTrack =>
    !!item && typeof item.id === "string" && typeof item.title === "string" && typeof item.artist === "string" &&
    typeof item.album === "string" && https(item.cover) && https(item.preview) && https(item.url),
  ) : [];
  return { releases, premiere };
}

export async function refreshReleaseBundle(tracks: Track[], liked: string[], history: { id: string; at: number }[]): Promise<ReleaseBundle> {
  const names = artistsInLibrary(tracks, liked, history);
  if (!names.length) return { releases: [], premiere: [] };
  const cutoff = Date.now() - DAYS_45;
  let releases: RecentRelease[];
  let deezerFailure: Error | null = null;
  try {
    releases = await getDeezerReleases(names, cutoff);
    if (!releases.length) releases = await getAppleReleases(names, cutoff);
  } catch (error) {
    deezerFailure = error instanceof Error ? error : new Error("Deezer недоступен");
    try {
      releases = await getAppleReleases(names, cutoff);
    } catch (fallbackError) {
      throw new Error(`Не удалось загрузить новые релизы. Deezer: ${deezerFailure.message}. Apple Music: ${fallbackError instanceof Error ? fallbackError.message : "ошибка запроса"}`);
    }
  }

  releases = [...new Map(releases.map((item) => [item.id, item])).values()]
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
    .slice(0, 20);

  let premiere: PremiereTrack[] = [];
  try {
    premiere = releases.some((item) => item.id.startsWith("dz-")) ? await getDeezerPremiere(releases) : await getApplePremiere(releases);
  } catch (error) {
    console.warn("Премьера не загрузилась", error);
    if (releases.some((item) => item.id.startsWith("it-"))) {
      premiere = await getApplePremiere(releases);
    }
  }
  const bundle = { releases, premiere: premiere.slice(0, 25) };
  setOnlineCache(CACHE_KEY, bundle);
  return bundle;
}
