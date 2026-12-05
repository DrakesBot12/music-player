import type { BratTheme } from "../types";

export interface BratThemeDef {
  name: string;
  bg: string;
  color: string;
  /** CSS-переменная или имена шрифтов */
  font: string;
  weight: number;
  upper: boolean;
  layout: "justify" | "diamond" | "center" | "stack";
  mirror?: boolean;
  strike?: boolean;
  glow?: boolean;
  /** Пары фон/текст, которые меняются в бит */
  cycle?: [string, string][];
  lineHeight: number;
}

export const BRAT_THEMES: Record<BratTheme, BratThemeDef> = {
  green: {
    name: "brat",
    bg: "#8ACF00",
    color: "#000000",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 400,
    upper: false,
    layout: "justify",
    lineHeight: 0.95,
  },
  white: {
    name: "white",
    bg: "#FFFFFF",
    color: "#000000",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 400,
    upper: false,
    layout: "justify",
    lineHeight: 0.95,
  },
  black: {
    name: "ромб",
    bg: "#FFFFFF",
    color: "#000000",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 400,
    upper: false,
    layout: "diamond",
    mirror: true,
    lineHeight: 0.98,
  },
  strike: {
    name: "strike",
    bg: "#8ACF00",
    color: "#000000",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 400,
    upper: false,
    layout: "center",
    strike: true,
    lineHeight: 1,
  },
  red: {
    name: "red",
    bg: "#0000FF",
    color: "#00FF00",
    font: "var(--font-condensed), var(--cjk), 'Impact', sans-serif",
    weight: 700,
    upper: true,
    layout: "center",
    cycle: [
      ["#0000FF", "#00FF00"],
      ["#000000", "#FFFFFF"],
      ["#FF0000", "#0000FF"],
      ["#00FF00", "#FF0000"],
    ],
    lineHeight: 0.92,
  },
  blue: {
    name: "blue",
    bg: "#0A00AD",
    color: "#DE0100",
    font: "var(--font-condensed), var(--cjk), 'Impact', sans-serif",
    weight: 700,
    upper: true,
    layout: "center",
    lineHeight: 0.9,
  },
  neon: {
    name: "neon",
    bg: "#050505",
    color: "#B8FF2C",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 700,
    upper: false,
    layout: "justify",
    glow: true,
    lineHeight: 0.95,
  },
  stack: {
    name: "stack",
    bg: "#8ACF00",
    color: "#000000",
    font: "'Arial Narrow', var(--font-narrow), var(--cjk), sans-serif",
    weight: 700,
    upper: false,
    layout: "stack",
    lineHeight: 0.86,
  },
};

export const BRAT_ORDER: BratTheme[] = ["green", "white", "black", "strike", "red", "blue", "neon", "stack"];
