// Плейлисты, лайки и стили с другого устройства — поверх того, что уже есть здесь.
import { DEFAULT_SETTINGS, emptyLibraryData } from "../defaults";
import { mergeIds, mergeShared } from "../library/mergeShared";
import type { LibraryData } from "../types";

const shared = (d: Partial<LibraryData>) => ({
  playlists: d.playlists ?? [],
  presets: d.presets ?? [],
  artistStyles: d.artistStyles ?? {},
  googleFonts: d.googleFonts ?? [],
  defaultStyle: d.settings?.defaultStyle ?? DEFAULT_SETTINGS.defaultStyle,
});

/** base — что пришло в прошлый раз целиком: по нему видно, что убрали там, а что добавили здесь. */
export function mergeLibrary(mine: LibraryData | null, theirs: Partial<LibraryData>, base: Partial<LibraryData> | null): LibraryData {
  const none = emptyLibraryData();
  if (!mine) return { ...none, ...theirs, settings: { ...none.settings, ...theirs.settings, volume: none.settings.volume } };
  const was = base ?? none;
  const { defaultStyle, ...rest } = mergeShared(shared(was), shared(mine), shared(theirs));
  const seen = new Set<string>();
  return {
    ...mine,
    ...rest,
    liked: mergeIds(was.liked ?? [], mine.liked, theirs.liked ?? []),
    history: [...mine.history, ...(theirs.history ?? [])]
      .sort((a, b) => b.at - a.at)
      .filter((h) => !seen.has(h.id) && seen.add(h.id))
      .slice(0, 300),
    settings: { ...mine.settings, defaultStyle: defaultStyle ?? mine.settings.defaultStyle },
  };
}
