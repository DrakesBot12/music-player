// Одна песня на двух устройствах: чья правка главнее. У каждого поля, которое меняли руками, записано когда
// (edits): побеждает более поздняя. То, что Лира посчитала сама, ручную правку не перебивает никогда.
import type { TrackMeta } from "../types";
import type { TrackTags } from "../wave/tags";
import { extOf, IMAGE_EXT, LYRICS_EXT } from "../storage/fs";

export type Edits = Record<string, number>;

/** Это Лира считает сама: правкой не считается */
export const AUTO_FIELDS = ["color", "palette", "lyricsAutoSearched", "duration", "edits"];

/** О чём файл в папке песни: текст, обложка, фон или наклейки */
export function partOf(name: string): "lyrics" | "cover" | "background" | "stickers" | null {
  const n = name.toLowerCase();
  if (n.startsWith("background.")) return "background";
  if (n === "stickers.json") return "stickers";
  if (n === "lyrics.txt" || LYRICS_EXT.includes(extOf(n))) return "lyrics";
  return IMAGE_EXT.includes(extOf(n)) ? "cover" : null;
}

export function mergeEdits(a: Edits | undefined, b: Edits | undefined): Edits | undefined {
  if (!a || !b) return a ?? b;
  const out = { ...a };
  for (const [k, at] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, at);
  return out;
}

/** untouched — здесь после прошлого раза ничего не меняли: тогда при равенстве берём то, что пришло */
export function mergeMeta(mine: TrackMeta, theirs: TrackMeta, untouched: boolean): TrackMeta {
  const m = mine as unknown as Record<string, unknown>;
  const t = theirs as unknown as Record<string, unknown>;
  const later = (k: string) => (theirs.edits?.[k] ?? 0) - (mine.edits?.[k] ?? 0);
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
    const d = later(k);
    out[k] = d > 0 ? t[k] : d < 0 ? m[k] : untouched ? (t[k] ?? m[k]) : (m[k] ?? t[k]);
  }
  // цвета сняты с обложки — берём с той же стороны, что и её
  if (later("cover") > 0) Object.assign(out, { color: t.color, palette: t.palette });
  // в метках вместе лежат и свои, и посчитанные: посчитанное не теряем ни с той, ни с другой стороны
  const a = mine.tags;
  const b = theirs.tags;
  if (a && b) {
    const own = out.tags === b ? b : a;
    const tags: TrackTags = { ...own, f: a.f ?? b.f, g: own.g ?? a.g ?? b.g, tried: a.tried ?? b.tried };
    out.tags = JSON.parse(JSON.stringify(tags));
  }
  return { ...(out as unknown as TrackMeta), version: 1, edits: mergeEdits(mine.edits, theirs.edits) };
}
