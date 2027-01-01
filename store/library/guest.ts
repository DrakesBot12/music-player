"use client";
// Облако: что у каждого устройства своё. Пока база не подтвердила вход («гость»: нет сети), правки живут только здесь.
import type { LibraryData, Track, TrackMeta } from "@/lib/types";
import { emptyLibraryData } from "@/lib/defaults";
import * as cloud from "@/lib/storage/cloud";
import { toast } from "../ui";
import { mergeShared, same } from "@/lib/library/mergeShared";

/** Лайки, история и настройки воспроизведения — свои у каждого. */
export const CLOUD_LOCAL_KEY = "msc:cloud-local";

/** Свои правки треков у гостя: скрыт ли текст, кэш цветов, а также оформление — видны только ему. */
export const CLOUD_OVERLAY_KEY = "msc:cloud-overlay";

/** Мелочи, которые у каждого свои и о которых не надо предупреждать. */
export const OVERLAY_FIELDS = ["color", "palette", "lyricsAutoSearched", "lyricsHidden", "tags"] as const;

export type Overlay = Record<string, Partial<TrackMeta>>;

export const own = {
  /** Правки треков у гостя, поверх общих */
  overlay: {} as Overlay,
  /** Гость поменял общие стили/плейлисты — его версия живёт только у него. */
  guestShared: {} as Partial<cloud.SharedData>,
  /** Какими были общие данные, когда гость начал их менять, — чтобы видеть и его правки, и новое от владельца. */
  guestBase: {} as Partial<cloud.SharedData>,
  /** Общие данные как в базе, без правок гостя. */
  pristine: {} as Partial<cloud.SharedData>,
  /** Общие данные облака не загрузились — не пишем их, чтобы не затереть пустыми (аудит A-07). */
  sharedMissing: false,
};

/** Тексты, найденные у гостя автопоиском: видны ему до перезагрузки. */
export const guestLyrics = new Map<string, string | null>();

let deniedAt = 0;
export function denied() {
  if (Date.now() - deniedAt < 4000) return;
  deniedAt = Date.now();
  toast("Облако ещё не подтвердило вход — проверьте интернет и попробуйте снова");
}

const TOLD_KEY = "lira:local-edits-told";
/** Один раз: гостю объясняем, что его правки — только у него. */
export function toldLocal() {
  try {
    if (localStorage.getItem(TOLD_KEY)) return;
    localStorage.setItem(TOLD_KEY, "1");
  } catch {
    return;
  }
  toast("Нет связи с облаком: изменения пока сохранятся только на этом устройстве", undefined, 9000);
}

export function localPart(d: LibraryData) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultStyle, ...settings } = d.settings;
  return { liked: d.liked, disliked: d.disliked, history: d.history, settings, guestShared: own.guestShared, guestBase: own.guestBase };
}

export function composeCloudData(shared: Partial<cloud.SharedData> | null, local: Partial<ReturnType<typeof localPart>> | null): LibraryData {
  const e = emptyLibraryData();
  own.guestShared = { ...local?.guestShared };
  own.guestBase = { ...local?.guestBase };
  if (shared) {
    own.pristine = shared;
    // Правки гостя — поверх свежих общих: новые плейлисты владельца видны, свои не теряются.
    const merged = mergeShared(own.guestBase, own.guestShared, shared);
    for (const k of Object.keys(own.guestShared) as (keyof cloud.SharedData)[]) {
      if (same(merged[k], shared[k])) {
        delete own.guestShared[k];
        delete own.guestBase[k];
      } else {
        (own.guestShared as Record<string, unknown>)[k] = merged[k];
        (own.guestBase as Record<string, unknown>)[k] = shared[k];
      }
    }
  }
  shared = { ...shared, ...own.guestShared };
  return {
    ...e,
    playlists: shared?.playlists ?? [],
    presets: shared?.presets ?? [],
    artistStyles: shared?.artistStyles ?? {},
    googleFonts: shared?.googleFonts ?? [],
    liked: local?.liked ?? [],
    disliked: local?.disliked ?? [],
    history: local?.history ?? [],
    settings: { ...e.settings, ...local?.settings, defaultStyle: shared?.defaultStyle ?? e.settings.defaultStyle },
  };
}

export const withOverlay = (t: Track): Track => (own.overlay[t.id] ? { ...t, ...own.overlay[t.id] } : t);
