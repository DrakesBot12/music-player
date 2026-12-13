import { create } from "zustand";

/** Стекло на плавающих частях: матовое, «жидкое» (с преломлением) или без стекла. */
export type Glass = "frosted" | "liquid" | "off";
/** Цвет сайта: фирменный, из обложки играющего трека (без трека — фирменный) или свой. */
export type ThemeMode = "brand" | "cover" | "custom";
/** Вид жидкого стекла: матовое (по умолчанию), прозрачное или тёмное. */
export type LiquidKind = "frosted" | "clear" | "dark";

interface Prefs {
  sidebarCollapsed: boolean;
  glass: Glass;
  liquidKind: LiquidKind;
  themeMode: ThemeMode;
  themeColor: string;
  /** На главной под плеером — большая пластинка */
  homeVinyl: boolean;
  /** Последняя версия, для которой показан экран «Лира 2.0» */
  introSeen: string | null;
  setSidebarCollapsed(v: boolean): void;
  setGlass(v: Glass): void;
  setLiquidKind(v: LiquidKind): void;
  setThemeMode(v: ThemeMode): void;
  setThemeColor(v: string): void;
  setHomeVinyl(v: boolean): void;
  setIntroSeen(v: string): void;
}

// Настройки этого устройства (не библиотеки): на телефоне и компьютере могут быть разными.
const KEY = "lira:prefs";
function load(): Partial<Prefs> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}");
  } catch {
    return {};
  }
}
const saved = load();
const HEX = /^#[0-9a-f]{6}$/i;

export const usePrefs = create<Prefs>((set, get) => {
  const save = () => {
    const { sidebarCollapsed, glass, liquidKind, themeMode, themeColor, homeVinyl, introSeen } = get();
    try {
      localStorage.setItem(KEY, JSON.stringify({ sidebarCollapsed, glass, liquidKind, themeMode, themeColor, homeVinyl, introSeen }));
    } catch {} // хранилище переполнено или запрещено — настройка просто не переживёт перезагрузку
  };
  const put = (p: Partial<Prefs>) => {
    set(p);
    save();
  };
  return {
    sidebarCollapsed: saved.sidebarCollapsed ?? false,
    glass: saved.glass === "liquid" || saved.glass === "off" ? saved.glass : "frosted",
    liquidKind: saved.liquidKind === "clear" || saved.liquidKind === "dark" ? saved.liquidKind : "frosted",
    themeMode: saved.themeMode === "brand" || saved.themeMode === "custom" ? saved.themeMode : "cover",
    themeColor: saved.themeColor && HEX.test(saved.themeColor) ? saved.themeColor.toLowerCase() : "#f02acb",
    homeVinyl: saved.homeVinyl !== false,
    introSeen: saved.introSeen ?? null,
    setSidebarCollapsed: (v) => put({ sidebarCollapsed: v }),
    setGlass: (v) => put({ glass: v }),
    setLiquidKind: (v) => put({ liquidKind: v }),
    setThemeMode: (v) => put({ themeMode: v }),
    setThemeColor: (v) => HEX.test(v) && put({ themeColor: v.toLowerCase() }),
    setHomeVinyl: (v) => put({ homeVinyl: v }),
    setIntroSeen: (v) => put({ introSeen: v }),
  };
});
