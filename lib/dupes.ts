// Дубликаты треков: те же правила, что и при импорте.
//  • название и исполнитель буква в букву (длительность ±2 с, если известна у обоих);
//  • «похоже» — без скобок «(Official Audio)», «feat.», знаков и регистра, по главному исполнителю —
//    только если и длительность совпала (±2 с): ремиксы и slowed-версии дублями не считаются.
import type { Track } from "./types";
import { norm } from "./match";
import { splitArtists } from "./artists";

export const dupKey = (title: string, artist: string) => `${title} | ${artist}`.toLowerCase().replace(/\s+/g, " ").trim();
export const dupLooseKey = (title: string, artist: string) => `${norm(title)} | ${norm(splitArtists(artist)[0] ?? "")}`;

const near = (a?: number, b?: number) => !!a && !!b && Math.abs(a - b) < 2;

/** Два трека — один и тот же? (ключи уже совпали по нестрогому правилу) */
export function sameTrack(a: { title: string; artist: string; duration?: number }, b: { title: string; artist: string; duration?: number }) {
  if (dupKey(a.title, a.artist) === dupKey(b.title, b.artist)) return !a.duration || !b.duration || near(a.duration, b.duration);
  return near(a.duration, b.duration);
}

/** Насколько трек «богаче»: его и оставляем — с текстом, обложкой, фоном, своим стилем. */
export function richness(t: Track): number {
  return (t.hasLyrics ? 8 : 0) + (t.coverFile ? 4 : 0) + (t.background ? 2 : 0) + (t.style || t.overrides ? 1 : 0);
}

/** Группы дубликатов (по 2+ трека). Первым в группе — тот, кого лучше оставить. */
export function findDuplicateGroups(tracks: Track[], liked: string[] = []): Track[][] {
  const likedSet = new Set(liked);
  const buckets = new Map<string, Track[]>();
  for (const t of tracks) {
    const k = dupLooseKey(t.title, t.artist);
    const list = buckets.get(k) ?? [];
    list.push(t);
    buckets.set(k, list);
  }
  const groups: Track[][] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    // внутри корзины — связываем попарно совпавшие (длительность может различаться у ремиксов)
    const left = [...list];
    while (left.length) {
      const group = [left.shift()!];
      for (let i = 0; i < left.length; i++) {
        if (group.some((g) => sameTrack(g, left[i]))) {
          group.push(left.splice(i, 1)[0]);
          i = -1; // новый участник мог связать уже пропущенных
        }
      }
      if (group.length > 1) groups.push(group);
    }
  }
  const score = (t: Track) => richness(t) * 10 + (likedSet.has(t.id) ? 5 : 0);
  for (const g of groups) g.sort((a, b) => score(b) - score(a) || a.addedAt - b.addedAt);
  return groups.sort((a, b) => a[0].title.localeCompare(b[0].title, "ru"));
}
