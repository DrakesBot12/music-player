import type { LyricStyle } from "./types";

/** Готовые стили — отправная точка, дальше всё можно подкрутить. */
export const BUILTIN_PRESETS: { id: string; name: string; style: LyricStyle; preview: { bg: string; color: string; font?: string; weight?: number; italic?: boolean; upper?: boolean } }[] = [
  {
    id: "classic",
    name: "Классика",
    style: {},
    preview: { bg: "#3a3836", color: "#fff", weight: 800 },
  },
  {
    id: "light",
    name: "Тонкий",
    style: { fontWeight: 300, fontSize: 67, letterSpacing: 0, dimOpacity: 0.28, activeScale: 1.08 },
    preview: { bg: "#2b2f3a", color: "#fff", weight: 300 },
  },
  {
    id: "caps",
    name: "КАПС",
    style: { textCase: "uppercase", fontWeight: 900, letterSpacing: 0.02, fontSize: 61, lineHeight: 1.1 },
    preview: { bg: "#1e1e22", color: "#fff", weight: 900, upper: true },
  },
  {
    id: "neon",
    name: "Неон",
    style: { color: "#b8ff2c", dimColor: "#e6ffd0", shadow: 1, shadowColor: "#7dff00", fontWeight: 700, background: "color", backgroundColor: "#0b0d08" },
    preview: { bg: "#0b0d08", color: "#b8ff2c", weight: 700 },
  },
  {
    id: "serif",
    name: "Книжный",
    style: { fontFamily: "'Playfair Display'", fontWeight: 600, italic: true, fontSize: 76, letterSpacing: 0, align: "left" },
    preview: { bg: "#2e2722", color: "#f5ead8", font: "'Playfair Display'", weight: 600, italic: true },
  },
  {
    id: "hand",
    name: "От руки",
    style: { fontFamily: "'Caveat'", fontWeight: 700, fontSize: 91, letterSpacing: 0, lineHeight: 1.05 },
    preview: { bg: "#24303a", color: "#fff", font: "'Caveat'", weight: 700 },
  },
  {
    id: "outline",
    name: "Контур",
    style: { color: "transparent", dimColor: "#ffffff", strokeWidth: 1.5, strokeColor: "#ffffff", fontWeight: 900, fontSize: 79 },
    preview: { bg: "#20202a", color: "#fff", weight: 900 },
  },
  {
    id: "brat",
    name: "brat",
    style: { display: "brat", brat: { theme: "green", stretch: 1, blur: 1.6 } },
    preview: { bg: "#8ACF00", color: "#000", font: "'Arial Narrow', var(--font-narrow)", weight: 400 },
  },
];

/** Google-шрифты, которые используют встроенные пресеты. */
export const PRESET_GOOGLE_FONTS = ["Playfair Display", "Caveat"];
