"use client";
import { create } from "zustand";
import type { Lyrics } from "@/lib/types";
import { parseLRC } from "@/lib/lyrics/lrc";
import { autoFindLyrics } from "@/lib/lyrics/lrclib";
import { useLibrary } from "./library";

type Status = "idle" | "loading" | "searching" | "ready" | "none";

interface LyricsState {
  trackId: string | null;
  status: Status;
  raw: string | null;
  lyrics: Lyrics | null;
  /** Текст без таймингов, который надо расставить в редакторе синхронизации */
  draftPlain: string | null;
  setDraftPlain(text: string | null): void;
  load(id: string | null, force?: boolean): Promise<void>;
  /** Сохранить новый текст (LRC) и сразу показать */
  save(id: string, lrc: string | null): Promise<void>;
}

let token = 0;

export const useLyrics = create<LyricsState>((set, get) => ({
  trackId: null,
  status: "idle",
  raw: null,
  lyrics: null,
  draftPlain: null,
  setDraftPlain: (text) => set({ draftPlain: text }),

  async load(id, force = false) {
    if (!force && id === get().trackId && get().status !== "idle") return;
    const my = ++token;
    if (!id) return set({ trackId: null, status: "idle", raw: null, lyrics: null });
    set({ trackId: id, status: "loading", raw: null, lyrics: null, draftPlain: null });
    const lib = useLibrary.getState();
    const t = lib.byId[id];
    let raw = await lib.readLyrics(id).catch(() => null);
    if (my !== token) return;

    if (!raw && t && !t.lyricsAutoSearched && navigator.onLine) {
      set({ status: "searching" });
      raw = await autoFindLyrics(t.title, t.artist, t.duration);
      if (my !== token) return;
      lib.updateTrack(id, { lyricsAutoSearched: true }).catch(() => {});
      if (raw) await lib.writeLyrics(id, raw, { quiet: true }).catch(() => {});
    }
    if (!raw) {
      // Текст без таймингов из папки трека — его можно расставить в «Синхронизации».
      const plain = await lib.readPlainLyrics(id).catch(() => null);
      if (my !== token) return;
      return set({ status: "none", draftPlain: plain?.trim() ? plain : null });
    }
    const lyrics = parseLRC(raw, t?.duration ?? 0);
    set({ raw, lyrics, status: lyrics.lines.length ? "ready" : "none" });
  },

  async save(id, lrc) {
    await useLibrary.getState().writeLyrics(id, lrc);
    if (get().trackId === id) {
      const t = useLibrary.getState().byId[id];
      if (!lrc) set({ raw: null, lyrics: null, status: "none" });
      else {
        const lyrics = parseLRC(lrc, t?.duration ?? 0);
        set({ raw: lrc, lyrics, status: lyrics.lines.length ? "ready" : "none" });
      }
    }
  },
}));
