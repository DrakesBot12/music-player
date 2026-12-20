"use client";
// Общие для всех частей библиотеки помощники: где мы, кто мы и как заменить трек в списке.
import { set as idbSet } from "idb-keyval";
import type { Track, TrackMeta } from "@/lib/types";
import { type StorageKind } from "@/lib/storage/fs";
import { type SetLib, type GetLib } from "./types";

export const indexKey = (kind: StorageKind) => `msc:index:${kind}`;

/** Уменьшенная обложка в IndexedDB */
export const thumbKey = (t: Track) => `thumb:${t.id}${t.rev ? `:${t.rev}` : ""}`;

/** В облаке разрешён только текст, поэтому .txt */
export const CLOUD_STICKERS = "stickers.txt";

export function stripRuntime(t: Track): TrackMeta {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, audioFile, coverFile, hasLyrics, backgroundFile, hasPlainLyrics, rev, ...meta } = t;
  return meta;
}

export async function fetchText(url: string): Promise<string | null> {
  const r = await fetch(url);
  return r.ok ? r.text() : null;
}

export function makeCore(set: SetLib, get: GetLib) {
  const trackDir = async (id: string) => {
    const root = get().root;
    if (!root) throw new Error("Библиотека не открыта");
    return root.getDirectoryHandle(id);
  };

  const setTracks = (tracks: Track[]) => {
    const byId: Record<string, Track> = {};
    for (const t of tracks) byId[t.id] = t;
    set({ tracks, byId });
    const kind = get().kind;
    if (kind) idbSet(indexKey(kind), tracks).catch(() => {});
  };

  const replaceTrack = (t: Track) => {
    const tracks = get().tracks.some((x) => x.id === t.id)
      ? get().tracks.map((x) => (x.id === t.id ? t : x))
      : [t, ...get().tracks];
    setTracks(tracks);
  };

  const isCloud = () => get().kind === "cloud";

  /** Облако, но вход ещё не подтверждён: менять его нельзя. */
  const guest = () => isCloud() && !get().isAdmin;

  return { set, get, trackDir, setTracks, replaceTrack, isCloud, guest };
}
export type Core = ReturnType<typeof makeCore>;
