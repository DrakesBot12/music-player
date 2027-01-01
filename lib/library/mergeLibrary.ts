// Одни и те же плейлисты и лайки на двух устройствах. base — какими они были при прошлой сверке:
// по нему видно, что убрали там, а что добавили здесь. Без него ничего не удаляем, только складываем.
import { DEFAULT_SETTINGS, emptyLibraryData } from "../defaults";
import type { LibraryData } from "../types";
import { mergeShared, same } from "./mergeShared";

const shared = (d: Partial<LibraryData>) => ({
  playlists: d.playlists ?? [],
  presets: d.presets ?? [],
  artistStyles: d.artistStyles ?? {},
  googleFonts: d.googleFonts ?? [],
  defaultStyle: d.settings?.defaultStyle ?? DEFAULT_SETTINGS.defaultStyle,
});

/** Новые сверху: сначала добавленное здесь, потом список оттуда без убранного здесь. */
function mergeLiked(base: string[], mine: string[], theirs: string[]): string[] {
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  const b = new Set(base);
  const m = new Set(mine);
  const t = new Set(theirs);
  return [...mine.filter((x) => !t.has(x) && !b.has(x)), ...theirs.filter((x) => m.has(x) || !b.has(x))];
}

type History = LibraryData["history"];
function mergeHistory(base: History, mine: History, theirs: History): History {
  // стёрли историю на одном из устройств — старое не возвращаем
  const cleared = (now: History) => (base.length && !now.some((h) => base.some((b) => b.id === h.id)) ? Math.max(...base.map((b) => b.at)) : 0);
  const after = Math.max(cleared(mine), cleared(theirs));
  const seen = new Set<string>();
  return [...mine, ...theirs]
    .filter((h) => h.at > after)
    .sort((a, b) => b.at - a.at)
    .filter((h) => !seen.has(h.id) && seen.add(h.id))
    .slice(0, 300);
}

export function mergeLibrary(mine: LibraryData | null, theirs: Partial<LibraryData>, base: Partial<LibraryData> | null): LibraryData {
  const none = emptyLibraryData();
  if (!mine) {
    const merged = { ...none, ...theirs, settings: { ...none.settings, ...theirs.settings, volume: none.settings.volume } };
    merged.disliked = [...new Set(merged.disliked)].filter((id) => !merged.liked.includes(id));
    return merged;
  }
  const was = base ?? none;
  const { defaultStyle, ...rest } = mergeShared(shared(was), shared(mine), shared(theirs));
  const liked = mergeLiked(was.liked ?? [], mine.liked, theirs.liked ?? []);
  const likedSet = new Set(liked);
  return {
    ...mine,
    ...rest,
    liked,
    disliked: mergeLiked(was.disliked ?? [], mine.disliked, theirs.disliked ?? []).filter((id) => !likedSet.has(id)),
    history: mergeHistory(was.history ?? [], mine.history, theirs.history ?? []),
    settings: { ...mine.settings, defaultStyle: defaultStyle ?? mine.settings.defaultStyle },
  };
}
