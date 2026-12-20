import { create } from "zustand";

export interface Toast {
  id: number;
  text: string;
  icon?: string;
  action?: { label: string; run: () => void };
}

export type FullscreenPanel = null | "sync" | "style" | "lyrics-search" | "background" | "sound" | "track-info";

interface UIState {
  fullscreen: boolean;
  /** Телефон: в полном экране — весь текст, а не обложка */
  bigText: boolean;
  wallpaper: boolean; // режим «живые обои»
  queueOpen: boolean;
  /** На главной видна большая таблетка плеера — нижнюю таблетку прячем, чтобы не повторяться */
  heroInView: boolean;
  /** Что справа в полноэкранном плеере: текст песни или история прослушанного */
  rightView: "lyrics" | "history";
  panel: FullscreenPanel;
  /** Открыта быстрая команда (Ctrl+K) */
  palette: boolean;
  toasts: Toast[];
  dragging: boolean;
  /** Событие beforeinstallprompt — Chrome присылает его один раз при загрузке */
  installPrompt: (Event & { prompt: () => Promise<void> }) | null;
  /** text — сразу весь текст (на телефоне; на компьютере он и так рядом с обложкой) */
  setFullscreen(v: boolean, text?: boolean): void;
  setBigText(v: boolean): void;
  setWallpaper(v: boolean): void;
  setQueueOpen(v: boolean): void;
  setHeroInView(v: boolean): void;
  setRightView(v: "lyrics" | "history"): void;
  setPanel(p: FullscreenPanel): void;
  setPalette(v: boolean): void;
  /** ms — сколько держать (длинные объяснения — дольше) */
  toast(text: string, icon?: string, ms?: number, action?: Toast["action"]): void;
  dismiss(id: number): void;
  setDragging(v: boolean): void;
}

let toastId = 1;
/** Спросить, прежде чем закрыть панель с несохранёнными правками; false — не закрывать */
let panelGuard: (() => boolean) | null = null;
export function guardPanel(fn: () => boolean) {
  panelGuard = fn;
  return () => {
    if (panelGuard === fn) panelGuard = null;
  };
}
const mayClose = () => !panelGuard || panelGuard();

export const useUI = create<UIState>((set, get) => ({
  fullscreen: false,
  bigText: false,
  wallpaper: false,
  queueOpen: false,
  heroInView: false,
  rightView: "lyrics",
  panel: null,
  palette: false,
  toasts: [],
  dragging: false,
  installPrompt: null,
  setFullscreen: (v, text = false) => {
    if (!v && get().panel && !mayClose()) return;
    set({ fullscreen: v, bigText: v ? text : get().bigText, panel: v ? get().panel : null, wallpaper: v ? get().wallpaper : false });
  },
  setBigText: (v) => set({ bigText: v }),
  setWallpaper: (v) => set({ wallpaper: v }),
  setQueueOpen: (v) => set({ queueOpen: v }),
  setHeroInView: (v) => set({ heroInView: v }),
  setRightView: (v) => set({ rightView: v }),
  setPanel: (p) => {
    if (p !== get().panel && !mayClose()) return;
    set({ panel: p });
  },
  setPalette: (v) => set({ palette: v }),
  toast: (text, icon, ms, action) => {
    const id = toastId++;
    set({ toasts: [...get().toasts.slice(-2), { id, text, icon, action }] });
    setTimeout(() => get().dismiss(id), ms ?? Math.max(3200, text.length * 55));
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  setDragging: (v) => set({ dragging: v }),
}));

export const toast = (text: string, icon?: string, ms?: number, action?: Toast["action"]) => useUI.getState().toast(text, icon, ms, action);
