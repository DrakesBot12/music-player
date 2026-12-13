import { create } from "zustand";

/** Стекло на плавающих частях: матовое, «жидкое» (с преломлением) или без стекла. */
export type Glass = "frosted" | "liquid" | "off";
/** Цвет сайта: фирменный, из обложки играющего трека (без трека — фирменный) или свой. */
export type ThemeMode = "brand" | "cover" | "custom";
/** Вид жидкого стекла: матовое (по умолчанию), прозрачное или тёмное. */
export type LiquidKind = "frosted" | "clear" | "dark";

/** Винил и корпус кассеты: чёрный, в цвет обложки или прозрачный. Брызги — отдельно, поверх любого. */
export type VinylColor = "black" | "cover" | "clear";
const VINYL: VinylColor[] = ["black", "cover", "clear"];

/** Что на главной: пластинка, кассета или ничего */
export type Deck = "vinyl" | "cassette" | "none";
/** Оборотов в минуту: сколько по умолчанию и больше чего не разогнать */
export const RPM = { min: 1, usual: 4, max: 45 };

interface Prefs {
  sidebarCollapsed: boolean;
  glass: Glass;
  liquidKind: LiquidKind;
  themeMode: ThemeMode;
  themeColor: string;
  /** На главной под плеером — большая пластинка */
  deck: Deck;
  /** Скорость пластинки и катушек кассеты, об/мин */
  rpm: number;
  /** Плейлисты стоят на полке, а не лежат сеткой */
  shelf: boolean;
  vinylColor: VinylColor;
  cassetteColor: VinylColor;
  /** Брызги краски на пластинке и на кассете */
  vinylDrops: boolean;
  cassetteDrops: boolean;
  /** Треск пластинки поверх музыки и его громкость, 0–1 */
  crackle: boolean;
  crackleLevel: number;
  /** Слышно, как крутят пластинку рукой */
  scratchSound: boolean;
  /** Последняя версия, для которой показан экран «Лира 2.0» */
  introSeen: string | null;
  setSidebarCollapsed(v: boolean): void;
  setGlass(v: Glass): void;
  setLiquidKind(v: LiquidKind): void;
  setThemeMode(v: ThemeMode): void;
  setThemeColor(v: string): void;
  setVinyl(v: Partial<Pick<Prefs, "deck" | "rpm" | "shelf" | "vinylColor" | "cassetteColor" | "vinylDrops" | "cassetteDrops" | "crackle" | "crackleLevel" | "scratchSound">>): void;
  setIntroSeen(v: string): void;
}

// Настройки этого устройства (не библиотеки): на телефоне и компьютере могут быть разными.
const KEY = "lira:prefs";
function load(): Partial<Prefs> & { homeVinyl?: boolean } {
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
    const { sidebarCollapsed, glass, liquidKind, themeMode, themeColor, deck, rpm, shelf, vinylColor, cassetteColor, vinylDrops, cassetteDrops, crackle, crackleLevel, scratchSound, introSeen } = get();
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ sidebarCollapsed, glass, liquidKind, themeMode, themeColor, deck, rpm, shelf, vinylColor, cassetteColor, vinylDrops, cassetteDrops, crackle, crackleLevel, scratchSound, introSeen }),
      );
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
    deck: saved.deck === "cassette" || saved.deck === "none" || saved.deck === "vinyl" ? saved.deck : saved.homeVinyl === false ? "none" : "vinyl",
    rpm: typeof saved.rpm === "number" ? Math.max(RPM.min, Math.min(RPM.max, saved.rpm)) : RPM.usual,
    shelf: saved.shelf === true,
    vinylColor: saved.vinylColor && VINYL.includes(saved.vinylColor) ? saved.vinylColor : "black",
    cassetteColor: saved.cassetteColor && VINYL.includes(saved.cassetteColor) ? saved.cassetteColor : "clear",
    vinylDrops: saved.vinylDrops === true,
    cassetteDrops: saved.cassetteDrops === true,
    crackle: saved.crackle === true,
    crackleLevel: typeof saved.crackleLevel === "number" ? Math.max(0, Math.min(1, saved.crackleLevel)) : 0.4,
    scratchSound: saved.scratchSound !== false,
    introSeen: saved.introSeen ?? null,
    setSidebarCollapsed: (v) => put({ sidebarCollapsed: v }),
    setGlass: (v) => put({ glass: v }),
    setLiquidKind: (v) => put({ liquidKind: v }),
    setThemeMode: (v) => put({ themeMode: v }),
    setThemeColor: (v) => HEX.test(v) && put({ themeColor: v.toLowerCase() }),
    setVinyl: (v) => put(v),
    setIntroSeen: (v) => put({ introSeen: v }),
  };
});
