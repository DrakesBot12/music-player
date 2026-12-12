"use client";
import { create } from "zustand";
import type { Lyrics } from "@/lib/types";
import { parseLRC } from "@/lib/lyrics/lrc";
import { autoFindLyrics } from "@/lib/lyrics/lrclib";
import { useLibrary } from "./library";
import { toast } from "./ui";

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
  /** Сохранить новый текст (LRC) и сразу показать. false — не сохранилось (об ошибке уже сказали) или передумали. */
  save(id: string, lrc: string | null): Promise<boolean>;
}

let token = 0;
/** Идущий автопоиск — при смене трека обрываем, чтобы запросы не копились */
let searching: AbortController | null = null;

const linesKey = (l: Lyrics | null) => (l ? JSON.stringify(l.lines.map((x) => x.text)) : "");

/** Стили отдельных строк и слов привязаны к номерам: сменился текст — они уедут на чужие строки. */
async function stylesWillShift(id: string, lrc: string | null): Promise<boolean> {
  const o = useLibrary.getState().byId[id]?.overrides;
  if (!Object.keys(o?.lines ?? {}).length && !Object.keys(o?.words ?? {}).length) return false;
  if (!lrc) return true;
  const st = useLyrics.getState();
  const was = st.trackId === id && st.lyrics ? st.lyrics : parseLRC((await useLibrary.getState().readLyrics(id).catch(() => null)) ?? "");
  return linesKey(was) !== linesKey(parseLRC(lrc));
}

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
    searching?.abort();
    searching = null;
    if (!id) return set({ trackId: null, status: "idle", raw: null, lyrics: null });
    set({ trackId: id, status: "loading", raw: null, lyrics: null, draftPlain: null });
    const lib = useLibrary.getState();
    const t = lib.byId[id];
    let raw = await lib.readLyrics(id).catch(() => null);
    if (my !== token) return;

    // без длительности не проверить, тот ли это трек, — тогда только ручной поиск
    if (!raw && t?.duration && !t.lyricsAutoSearched && navigator.onLine) {
      set({ status: "searching" });
      let failed = false;
      const ctl = (searching = new AbortController());
      raw = await autoFindLyrics(t.title, t.artist, t.duration, ctl.signal).catch(() => {
        failed = true;
        return null;
      });
      if (my !== token) return;
      // Сеть подвела — флаг не ставим, поищем в следующий раз (аудит C-06).
      if (!failed) lib.updateTrack(id, { lyricsAutoSearched: true }).catch(() => {});
      if (raw) await lib.writeLyrics(id, raw, { quiet: true }).catch(() => {});
      // Пока писали файл, могли переключить трек (аудит C-02).
      if (my !== token) return;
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
    const shift = await stylesWillShift(id, lrc);
    if (
      shift &&
      lrc &&
      !confirm("У отдельных строк или слов этого трека есть своё оформление. Текст меняется, номера строк съедут, поэтому это оформление сбросится. Сохранить новый текст?")
    )
      return false;
    // Ручное сохранение отменяет идущий автопоиск этого трека, иначе он
    // перезапишет выбранный текст своим (аудит C-03).
    if (get().trackId === id) {
      ++token;
      if (get().status === "searching" || get().status === "loading") set({ status: get().lyrics ? "ready" : "none" });
    }
    searching?.abort();
    try {
      await useLibrary.getState().writeLyrics(id, lrc);
    } catch (e) {
      toast(`Текст не сохранился: ${(e as Error).message || "нет доступа к папке или сети"}`);
      return false;
    }
    if (shift) await useLibrary.getState().updateTrack(id, { overrides: undefined }).catch(() => {});
    if (get().trackId === id) {
      const t = useLibrary.getState().byId[id];
      if (!lrc) set({ raw: null, lyrics: null, status: "none" });
      else {
        const lyrics = parseLRC(lrc, t?.duration ?? 0);
        set({ raw: lrc, lyrics, status: lyrics.lines.length ? "ready" : "none" });
      }
    }
    return true;
  },
}));
