// Данные трека, пришедшие извне (track.json из папки, импорт, общая библиотека в облаке), —
// недоверенные: там может оказаться что угодно. Приводим известные поля к своим типам и длинам,
// неизвестные (от будущих версий) оставляем как есть. Аудит A-02: объект вместо строки в title
// ронял интерфейс у всех гостей общей библиотеки.
import type { BackgroundSpec, LyricStyle, TrackMeta, TrackStyleOverrides } from "../types";
import { BRAT_THEMES } from "../brat/themes";
import { isTag, type TrackTags } from "../wave/tags";

/** Длинее этого названия и имена не бывают; заодно защищает регулярки от огромных строк. */
export const META_TEXT_MAX = 300;

const text = (v: unknown, max = META_TEXT_MAX): string | undefined =>
  typeof v === "string" ? v.slice(0, max) : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined;
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const bool = (v: unknown): boolean | undefined => (typeof v === "boolean" ? v : undefined);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Цвет, а не что попало: «url(…)» в цвете заставил бы браузер каждого слушателя сходить на чужой адрес. */
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,30}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w\s.,%/+-]*\))$/i;
const color = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 64 && COLOR.test(v.trim()) ? v.trim() : undefined);
/** Прочий текст, который попадает в CSS (имена шрифтов и поля из будущих версий). */
const cssText = (v: unknown): string | undefined => (typeof v === "string" && v.length <= 300 && !/url\s*\(|image-set|[\;{}<]/i.test(v) ? v : undefined);

const ENUMS: Record<string, string[]> = {
  display: ["lyrics", "brat"],
  textCase: ["none", "uppercase", "lowercase", "capitalize"],
  align: ["left", "center", "right"],
  transition: ["scale", "fade", "slide"],
  karaoke: ["sweep", "current"],
  background: ["cover", "color"],
  fx: ["off", "room", "car", "stadium", "water", "radio", "phone", "hall"],
};
const COLORS = new Set(["color", "dimColor", "shadowColor", "strokeColor", "backgroundColor"]);
const NUMBERS = new Set([
  "fontWeight", "fontSize", "letterSpacing", "lineHeight", "dimOpacity", "activeScale", "inactiveBlur", "shadow", "strokeWidth", "transitionMs", "speed", "fxLevel", "scale",
]);
const BOOLS = new Set(["italic", "beatPulse", "keepPitch", "visualizer"]);

function brat(v: unknown): LyricStyle["brat"] {
  if (!isObj(v)) return undefined;
  const out: Record<string, unknown> = {
    theme: typeof v.theme === "string" && Object.hasOwn(BRAT_THEMES, v.theme) ? v.theme : undefined,
    stretch: num(v.stretch),
    blur: num(v.blur),
    bg: color(v.bg),
    color: color(v.color),
    fontFamily: cssText(v.fontFamily),
    bgMode: ["theme", "cover", "color", "media"].includes(v.bgMode as string) ? v.bgMode : undefined,
    live: bool(v.live),
    textCase: ["theme", "upper", "lower"].includes(v.textCase as string) ? v.textCase : undefined,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as unknown as LyricStyle["brat"];
}

/** Стиль текста из чужого файла или общей библиотеки: поля не того вида выбрасываем. */
export function sanitizeStyle(v: unknown): LyricStyle | undefined {
  if (!isObj(v)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    let y: unknown;
    if (k === "brat") y = brat(x);
    else if (ENUMS[k]) y = ENUMS[k].includes(x as string) ? x : undefined;
    else if (COLORS.has(k)) y = color(x);
    else if (NUMBERS.has(k)) y = num(x);
    else if (BOOLS.has(k)) y = bool(x);
    else y = typeof x === "string" ? cssText(x) : num(x) ?? bool(x);
    if (k === "speed" && typeof y === "number") y = Math.min(2, Math.max(0.5, y));
    if (k === "fxLevel" && typeof y === "number") y = Math.min(1, Math.max(0, y));
    if (y !== undefined) out[k] = y;
  }
  return out as LyricStyle;
}

export function sanitizeOverrides(v: unknown): TrackStyleOverrides | undefined {
  if (!isObj(v)) return undefined;
  const part = (x: unknown) =>
    isObj(x) ? Object.fromEntries(Object.entries(x).filter(([k]) => /^\d+(:\d+)?$/.test(k)).map(([k, st]) => [k, sanitizeStyle(st) ?? {}])) : undefined;
  return { lines: part(v.lines), words: part(v.words) } as TrackStyleOverrides;
}

function tags(v: unknown): TrackTags | undefined {
  if (!isObj(v)) return undefined;
  const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter(isTag))] : undefined);
  const out: TrackTags = {};
  const t = ids(v.t);
  const g = ids(v.g);
  const note = text(v.note);
  if (t) out.t = t;
  if (g?.length) out.g = g;
  if (note) out.note = note;
  if (Array.isArray(v.f) && v.f.length <= 16 && v.f.every((x) => typeof x === "number" && Number.isFinite(x))) out.f = v.f as number[];
  if (v.tried === true) out.tried = true;
  return Object.keys(out).length ? out : undefined;
}

function background(v: unknown): BackgroundSpec | null | undefined {
  if (v === null) return null;
  if (!isObj(v)) return undefined;
  if (v.kind === "youtube" && typeof v.videoId === "string") return v as unknown as BackgroundSpec;
  if (v.kind === "file" && typeof v.file === "string") return v as unknown as BackgroundSpec;
  return undefined;
}

/**
 * Привести track.json / meta из облака к TrackMeta. Пустые название и исполнитель заменяются
 * запасными значениями (fallback), чтобы списки, поиск и разбор исполнителей не падали.
 */
export function sanitizeMeta(raw: unknown, fallback: { title: string; artist?: string }): TrackMeta {
  const src: Record<string, unknown> = isObj(raw) ? raw : {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) if (k !== "__proto__" && k !== "constructor" && k !== "prototype") out[k] = v;

  out.version = 1;
  out.title = text(src.title)?.trim() || fallback.title;
  out.artist = text(src.artist)?.trim() || (fallback.artist ?? "Неизвестный исполнитель");
  out.album = text(src.album)?.trim() || undefined;
  out.duration = num(src.duration);
  out.addedAt = num(src.addedAt) ?? 0;
  out.color = color(src.color);
  out.palette = Array.isArray(src.palette) ? src.palette.map(color).filter((c): c is string => !!c).slice(0, 8) : undefined;
  out.lyricsMode = src.lyricsMode === "word" ? "word" : src.lyricsMode === "line" ? "line" : undefined;
  out.lyricsOffset = num(src.lyricsOffset);
  out.lyricsAutoSearched = bool(src.lyricsAutoSearched);
  out.lyricsHidden = bool(src.lyricsHidden);
  out.background = background(src.background);
  out.pauseColor = color(src.pauseColor);
  out.style = sanitizeStyle(src.style);
  out.overrides = sanitizeOverrides(src.overrides);
  out.tags = tags(src.tags);
  out.stickers = bool(src.stickers);
  out.edits = isObj(src.edits) ? Object.fromEntries(Object.entries(src.edits).filter(([k, v]) => k !== "__proto__" && num(v))) : undefined;
  return out as unknown as TrackMeta;
}
