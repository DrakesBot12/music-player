import type { LibraryData, LyricStyle, Settings, Track, BratOptions } from "./types";

const DEFAULT_BRAT: BratOptions = { theme: "green", stretch: 1, blur: 1.6 };

/** Стиль текста по умолчанию — похож на ЯМ: жирный, белый, соседние строки серые. */
const BASE_STYLE: Required<Omit<LyricStyle, "brat" | "backgroundColor">> & {
  brat: BratOptions;
  backgroundColor: string;
} = {
  display: "lyrics",
  fontFamily: "var(--font-ui)",
  fontWeight: 800,
  italic: false,
  fontSize: 70,
  letterSpacing: -0.01,
  lineHeight: 1.22,
  textCase: "none",
  align: "center",
  color: "#ffffff",
  dimColor: "#ffffff",
  dimOpacity: 0.34,
  activeScale: 1.12,
  inactiveBlur: 0.8,
  shadow: 0,
  shadowColor: "#000000",
  strokeWidth: 0,
  strokeColor: "#000000",
  transition: "scale",
  transitionMs: 520,
  karaoke: "sweep",
  beatPulse: false,
  speed: 1,
  keepPitch: false,
  fx: "off",
  fxLevel: 0.6,
  background: "cover",
  backgroundColor: "#202024",
  visualizer: true,
  brat: DEFAULT_BRAT,
};

export type ResolvedStyle = typeof BASE_STYLE;

const without = <T extends object>(o: T): T | undefined => {
  const kept = Object.entries(o).filter(([, v]) => v !== undefined);
  return kept.length ? (Object.fromEntries(kept) as T) : undefined;
};

/** Слой оформления — это и текст, и фон, и звук. Делим: text меняют готовые стили и «Сбросить», rest — вкладки «Фон» и «Звук» */
export function splitStyle(style: LyricStyle): { text: LyricStyle; rest: LyricStyle } {
  const { background, backgroundColor, visualizer, speed, keepPitch, fx, fxLevel, brat, ...own } = style;
  const { bgMode, bg, live, ...look } = brat ?? {};
  const bratLook = without(look) as BratOptions | undefined;
  const bratBack = without({ bgMode, bg, live }) as BratOptions | undefined;
  return {
    text: without({ ...own, brat: bratLook }) ?? {},
    rest: without({ background, backgroundColor, visualizer, speed, keepPitch, fx, fxLevel, brat: bratBack }) ?? {},
  };
}

/** Новый текст поверх прежних фона и звука */
export function withText(style: LyricStyle, text: LyricStyle): LyricStyle {
  const { text: next } = splitStyle(text);
  const { rest } = splitStyle(style);
  return { ...rest, ...next, ...(next.brat || rest.brat ? { brat: { ...next.brat, ...rest.brat } as BratOptions } : {}) };
}

/** Цепочка: общий стиль → стиль исполнителя → стиль трека. */
export function resolveStyle(
  track: Track | null | undefined,
  data: Pick<LibraryData, "artistStyles" | "settings"> | null | undefined,
): ResolvedStyle {
  const out: ResolvedStyle = { ...BASE_STYLE, brat: { ...BASE_STYLE.brat } };
  const layers: (LyricStyle | undefined)[] = [
    data?.settings.defaultStyle,
    track ? data?.artistStyles[primaryArtist(track.artist)] : undefined,
    track?.style,
  ];
  for (const layer of layers) {
    if (!layer) continue;
    for (const [k, v] of Object.entries(layer)) {
      if (v === undefined || v === null) continue;
      if (k === "brat") out.brat = { ...out.brat, ...(v as BratOptions) };
      else (out as Record<string, unknown>)[k] = v;
    }
  }
  return out;
}

export function primaryArtist(artist: string): string {
  return (artist || "").split(/,|&| feat\.? | ft\.? /i)[0].trim().toLowerCase();
}

export const DEFAULT_SETTINGS: Settings = {
  gapSeconds: 0.6,
  crossfadeSeconds: 0,
  eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  eqEnabled: false,
  volume: 0.8,
  transcriberUrl: "http://127.0.0.1:8765",
  defaultStyle: {},
};

export function emptyLibraryData(): LibraryData {
  return {
    version: 1,
    playlists: [],
    liked: [],
    disliked: [],
    history: [],
    presets: [],
    artistStyles: {},
    googleFonts: [],
    settings: { ...DEFAULT_SETTINGS, eq: [...DEFAULT_SETTINGS.eq] },
  };
}

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS: Record<string, number[]> = {
  "Ровно": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Бас": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  "Бас + верх": [5, 4, 2, 0, -1, 0, 1, 3, 4, 4],
  "Вокал": [-2, -1, 0, 2, 4, 4, 3, 1, 0, -1],
  "Электроника": [5, 4, 1, 0, -2, 1, 0, 2, 4, 5],
  "Поп": [-1, 1, 3, 4, 3, 0, -1, -1, 0, 1],
  "Рок": [4, 3, -1, -2, -1, 1, 3, 4, 4, 4],
  "Тихо ночью": [-3, -2, 0, 1, 2, 2, 1, -1, -3, -4],
};
