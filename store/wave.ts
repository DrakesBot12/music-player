"use client";
import { create } from "zustand";
import { readStats, statsHere } from "@/lib/stats/base";
import { contextOf, learnTaste, NO_SETTINGS, pickNext, type Taste, type WaveSettings } from "@/lib/wave/pick";
import { isTag, TAGS, type TagGroup } from "@/lib/wave/tags";
import { useLibrary } from "./library";

interface WaveState {
  settings: WaveSettings;
  /** Спрашивать в конце трека, верны ли его метки */
  ask: boolean;
  /** Открыто окно «Настроить волну» */
  open: boolean;
  tune(p: Partial<WaveSettings>): void;
  reset(): void;
  setAsk(v: boolean): void;
  setOpen(v: boolean): void;
}

// Настройки этого устройства: на телефоне в дороге и на компьютере дома волна разная.
const KEY = "lira:wave";
function load(): { settings: WaveSettings; ask: boolean } {
  let raw: { settings?: Partial<Record<keyof WaveSettings, unknown>>; ask?: unknown } = {};
  try {
    raw = (typeof window !== "undefined" && JSON.parse(localStorage.getItem(KEY) || "null")) || {};
  } catch {}
  const s = raw.settings ?? {};
  const tag = (v: unknown, g: TagGroup) => (isTag(v) && TAGS[v].group === g ? v : null);
  return {
    settings: {
      when: tag(s.when, "when"),
      mood: tag(s.mood, "mood"),
      genre: tag(s.genre, "genre"),
      lang: tag(s.lang, "lang"),
      character: s.character === "loved" || s.character === "fresh" || s.character === "forgotten" ? s.character : null,
    },
    ask: raw.ask !== false,
  };
}

export const useWave = create<WaveState>((set, get) => {
  const put = (p: Partial<WaveState>) => {
    set(p);
    const { settings, ask } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ settings, ask }));
    } catch {}
  };
  return {
    ...load(),
    open: false,
    tune: (p) => put({ settings: { ...get().settings, ...p } }),
    reset: () => put({ settings: NO_SETTINGS }),
    setAsk: (v) => put({ ask: v }),
    setOpen: (v) => set({ open: v }),
  };
});

// ── подбор ────────────────────────────────────────────────────────

/** Журнал прослушиваний читаем не на каждый трек */
let log: { at: number; lib: string | null; events: Awaited<ReturnType<typeof readStats>> } | null = null;
let reading = false;
function events() {
  const lib = useLibrary.getState().kind;
  if (statsHere() && !reading && (!log || log.lib !== lib || Date.now() - log.at > 60_000)) {
    reading = true;
    readStats()
      .then((e) => (log = { at: Date.now(), lib, events: e }))
      .catch(() => {})
      .finally(() => (reading = false));
  }
  // первый трек подберём без журнала, со второго он уже прочитан
  return log?.lib === lib ? log.events : [];
}

/** Следующий трек. tuned: false — просто «похожее», без настроек волны (список доиграл). */
export function waveNext(recent: string[], tuned = true): string | null {
  const { tracks, data } = useLibrary.getState();
  const disliked = new Set(data.disliked);
  const available = tracks.filter((track) => !disliked.has(track.id));
  const settings = tuned ? useWave.getState().settings : NO_SETTINGS;
  const taste: Taste = learnTaste(events(), data.history, settings);
  return pickNext({ tracks: available, liked: data.liked, settings, taste, recent });
}

export const waveContext = () => contextOf(useWave.getState().settings);
/** Прочитать журнал заранее, пока волну ещё не включили */
export const warmWave = () => void events();
