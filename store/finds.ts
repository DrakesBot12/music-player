"use client";
import { create } from "zustand";
import { artistKey } from "@/lib/artists";
import { discover, ownedSongs, type Find } from "@/lib/wave/discover";
import type { Track } from "@/lib/types";
import { useLibrary } from "./library";

interface FindsState {
  at: number;
  items: Find[];
  /** Понравившиеся находки — список «хочу добавить» */
  kept: Find[];
  /** Что больше не предлагать: номера треков и ключи исполнителей */
  hidden: string[];
  loading: boolean;
  failed: boolean;
  load(force?: boolean): Promise<void>;
  keep(f: Find): void;
  hide(f: Find): void;
  /** Эти треки добавили в библиотеку — убрать их из обоих списков насовсем */
  added(tracks: Track[]): void;
}

const KEY = "lira:finds";
const DAY = 86_400_000;
type Saved = Pick<FindsState, "at" | "items" | "kept" | "hidden">;

const isFind = (x: unknown): x is Find => {
  const f = x as Find;
  return !!f && typeof f.id === "number" && [f.title, f.artist, f.cover, f.because].every((v) => typeof v === "string");
};
function load(): Saved {
  let raw: Partial<Saved> = {};
  try {
    raw = (typeof window !== "undefined" && JSON.parse(localStorage.getItem(KEY) || "null")) || {};
  } catch {}
  const finds = (v: unknown) => (Array.isArray(v) ? v.filter(isFind) : []);
  return {
    at: typeof raw.at === "number" ? raw.at : 0,
    items: finds(raw.items),
    kept: finds(raw.kept),
    hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((x) => typeof x === "string") : [],
  };
}

export const useFinds = create<FindsState>((set, get) => {
  const put = (p: Partial<FindsState>) => {
    set(p);
    const { at, items, kept, hidden } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ at, items, kept, hidden }));
    } catch {}
  };
  return {
    ...load(),
    loading: false,
    failed: false,
    async load(force = false) {
      const s = get();
      if (s.loading || (!force && s.items.length && Date.now() - s.at < DAY)) return;
      const { tracks, data } = useLibrary.getState();
      const available = tracks.filter((track) => !data.disliked.includes(track.id));
      if (!available.length) {
        put({ items: [], at: Date.now() });
        return;
      }
      set({ loading: true, failed: false });
      const liked = new Set(data.liked);
      const recent = new Map(data.history.map((h, i) => [h.id, i]));
      const score = (t: { id: string }) => 0.2 + (liked.has(t.id) ? 4 : 0) + (recent.has(t.id) ? 2 * Math.exp(-recent.get(t.id)! / 60) : 0);
      try {
        // при обновлении не показываем то же самое
        const hidden = new Set([...s.hidden, ...s.kept.map((f) => String(f.id)), ...(force ? s.items.map((f) => String(f.id)) : [])]);
        const items = await discover(available, score, hidden, s.kept.map((f) => f.artist));
        put({ items, at: Date.now() });
      } catch (e) {
        console.warn("Новую музыку подобрать не вышло", e);
        set({ failed: true });
      } finally {
        set({ loading: false });
      }
    },
    keep(f) {
      const on = get().kept.some((x) => x.id === f.id);
      put({ kept: on ? get().kept.filter((x) => x.id !== f.id) : [f, ...get().kept] });
    },
    hide(f) {
      put({
        items: get().items.filter((x) => x.id !== f.id),
        kept: get().kept.filter((x) => x.id !== f.id),
        hidden: [...get().hidden, String(f.id), artistKey(f.artist)].slice(-1000),
      });
    },
    added(tracks) {
      const { items, kept } = get();
      if (!tracks.length || !(items.length + kept.length)) return;
      const owned = ownedSongs(tracks);
      const left = [items, kept].map((list) => list.filter((f) => !owned(f)));
      if (left[0].length + left[1].length < items.length + kept.length) put({ items: left[0], kept: left[1] });
    },
  };
});

// Смотрим только на новые треки: при открытии библиотеки — один раз на все, потом — на добавленные.
if (typeof window !== "undefined") {
  useFinds.getState().added(useLibrary.getState().tracks);
  useLibrary.subscribe((l, was) => {
    if (l.tracks === was.tracks || l.tracks.length <= was.tracks.length) return;
    const old = new Set(was.tracks.map((t) => t.id));
    useFinds.getState().added(l.tracks.filter((t) => !old.has(t.id)));
  });
}
