// Настроение дня: по меткам треков, которые играли. Близкие метки сведены в шесть настроений —
// больше цветов в календаре глаз уже путает (цвета проверены на различимость при дальтонизме).
import type { Day } from "./days";
import type { TagId } from "../wave/tags";

export const MOODS = {
  up: { label: "Бодрый", color: "#c98500", ink: "#140d00", tags: ["up", "happy"] },
  calm: { label: "Тихий", color: "#1b8f7a", ink: "#00110d", tags: ["calm", "dreamy"] },
  sad: { label: "Грустный", color: "#4493ea", ink: "#000d1c", tags: ["sad", "nostalgia"] },
  love: { label: "Нежный", color: "#d96aa6", ink: "#1c0010", tags: ["love"] },
  bold: { label: "Дерзкий", color: "#7a46d0", ink: "#ffffff", tags: ["bold"] },
  angry: { label: "Злой", color: "#c03a30", ink: "#ffffff", tags: ["angry", "dark"] },
} satisfies Record<string, { label: string; color: string; ink: string; tags: TagId[] }>;
export type MoodId = keyof typeof MOODS;
export const MOOD_IDS = Object.keys(MOODS) as MoodId[];

export interface DayMood {
  id: MoodId;
  /** Доля в музыке этого дня, 0–1 */
  part: number;
}

/**
 * Настроения каждого дня, первое — главное. Главным считаем то, чего в этот день больше, чем обычно:
 * иначе у любителя дерзкого рэпа весь год был бы одного цвета.
 */
export function moodsOf(days: Map<number, Day>, tags: Map<string, TagId[]>): Map<number, DayMood[]> {
  const all: Partial<Record<MoodId, number>> = {};
  const byDay = new Map<number, Partial<Record<MoodId, number>>>();
  for (const d of days.values()) {
    const sums: Partial<Record<MoodId, number>> = {};
    for (const t of d.tracks) {
      const own = tags.get(t.id) ?? [];
      const ids = MOOD_IDS.filter((m) => (MOODS[m].tags as TagId[]).some((x) => own.includes(x)));
      // у записей до статистики время неизвестно — считаем их за минуту
      for (const m of ids) {
        const w = (t.sec || 60 * t.times) / ids.length;
        sums[m] = (sums[m] ?? 0) + w;
        all[m] = (all[m] ?? 0) + w;
      }
    }
    byDay.set(d.n, sums);
  }
  return new Map(
    [...byDay].map(([n, sums]) => {
      const sum = Object.values(sums).reduce((a, b) => a + b, 0);
      const list = MOOD_IDS.filter((id) => sums[id]).map((id) => ({ id, part: sums[id]! / sum }));
      const lift = (m: DayMood) => m.part / Math.sqrt(all[m.id]!);
      const main = list.reduce<DayMood | null>((a, m) => (!a || lift(m) > lift(a) ? m : a), null);
      return [n, list.sort((a, b) => Number(b === main) - Number(a === main) || b.part - a.part)];
    }),
  );
}
