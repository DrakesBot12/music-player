// Бегущий текст: слова строки и её вид — CSS из настроек оформления.
import type { CSSProperties } from "react";
import type { LyricLine, LyricWord, PartStyle } from "@/lib/types";
import type { ResolvedStyle } from "@/lib/defaults";
import { splitWords } from "@/lib/lyrics/lrc";

/** Слова с таймингом: из файла или оценкой по длине слов. */
export function wordsFor(line: LyricLine): LyricWord[] {
  if (line.words?.length) return line.words;
  const parts = splitWords(line.text);
  const sing = Math.max(0.8, Math.min(line.end - line.time, line.text.length * 0.075 + 0.5));
  const total = parts.reduce((a, p) => a + p.trim().length + 1, 0);
  let t = line.time;
  return parts.map((p) => {
    const d = (sing * (p.trim().length + 1)) / total;
    const w = { text: p, time: t, end: t + d };
    t += d;
    return w;
  });
}

/** Свой вид у отдельной строки или слова */
export function partCss(p: PartStyle | undefined): CSSProperties | undefined {
  if (!p) return undefined;
  return {
    fontFamily: p.fontFamily,
    fontWeight: p.fontWeight,
    fontStyle: p.italic ? "italic" : undefined,
    color: p.color,
    letterSpacing: p.letterSpacing != null ? `${p.letterSpacing}em` : undefined,
    textTransform: p.textCase && p.textCase !== "none" ? p.textCase : undefined,
    WebkitTextStroke: p.strokeWidth ? `${p.strokeWidth}px ${p.strokeColor ?? "#000"}` : undefined,
    display: p.scale && p.scale !== 1 ? "inline-block" : undefined,
    transform: p.scale && p.scale !== 1 ? `scale(${p.scale})` : undefined,
  };
}

/** Контур без заливки: от букв остаётся только кольцо */
export const isHollow = (style: ResolvedStyle) => !!style.strokeWidth && style.strokeWidth > 0 && (style.color === "transparent" || /^#[0-9a-f]{6}00$/i.test(style.color));

/** Оформление всего текста — переменными; filterId — SVG-фильтр контура */
export function styleVars(style: ResolvedStyle, filterId: string): CSSProperties {
  return {
    "--fs": style.fontSize,
    "--lh": style.lineHeight,
    "--ls": `${style.letterSpacing}em`,
    "--fw": style.fontWeight,
    "--ff": style.fontFamily,
    // полый текст: заливку берём цвета контура, а фильтр оставляет от неё только кольцо
    "--c": isHollow(style) ? style.strokeColor : style.color,
    "--dim": style.dimColor,
    "--dimop": style.dimOpacity,
    "--blur": `${style.inactiveBlur}px`,
    "--ms": `${style.transitionMs}ms`,
    "--align": style.align,
    "--origin": style.align === "left" ? "left center" : style.align === "right" ? "right center" : "center center",
    // запас по краям: «Пульс» раздувает текущую строку на 4,5 % — иначе её края обрезаются у края колонки
    "--pad-l": style.beatPulse ? (style.align === "left" ? "0%" : style.align === "right" ? "4.5%" : "2.3%") : "0%",
    "--pad-r": style.beatPulse ? (style.align === "right" ? "0%" : style.align === "left" ? "4.5%" : "2.3%") : "0%",
    "--outline": style.strokeWidth ? `url(#${filterId})` : undefined,
    "--shadow": style.shadow ? `drop-shadow(0 0.05em ${(0.25 * style.shadow).toFixed(2)}em ${hexA(style.shadowColor, style.shadow)})` : undefined,
    fontStyle: style.italic ? "italic" : "normal",
    textTransform: style.textCase === "none" ? undefined : style.textCase,
  } as CSSProperties;
}

function hexA(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(1, a).toFixed(2)})`;
}
