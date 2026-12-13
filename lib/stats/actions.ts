// Действия в журнале: добавили, удалили, лайкнули, поменяли плейлист.
import type { LibraryData, Track } from "../types";
import { here, put, quiet, readStats, ref, stamp } from "./base";
import type { ActionEvent, NewAction, StatEvent } from "./events";
import { pushFolder } from "./folder";
import { savePlay } from "./play";

function log(actions: NewAction[]) {
  const of = here.lib;
  if (!of || !actions.length) return;
  quiet(put(actions.map((a) => ({ ...stamp(), lib: of, ...a }) as ActionEvent)));
}

export function logTracks(e: "add" | "delete", tracks: (Track | undefined)[]) {
  log(tracks.flatMap((t) => (t ? [{ e, ...ref(t) }] : [])));
}

/** Что изменилось в лайках и плейлистах — откуда бы их ни меняли. */
export function logDataDiff(a: LibraryData, b: LibraryData, byId: Record<string, Track>) {
  const out: NewAction[] = [];
  const minus = (x: string[], y: string[]) => {
    const s = new Set(y);
    return x.filter((id) => !s.has(id));
  };
  for (const id of minus(b.liked, a.liked)) if (byId[id]) out.push({ e: "like", ...ref(byId[id]) });
  for (const id of minus(a.liked, b.liked)) if (byId[id]) out.push({ e: "unlike", ...ref(byId[id]) });
  const was = new Map(a.playlists.map((p) => [p.id, p]));
  for (const p of b.playlists) {
    const old = was.get(p.id);
    was.delete(p.id);
    const own = { playlist: p.id, name: p.name };
    if (!old) {
      out.push({ e: "playlist", ...own, tracks: p.trackIds });
      continue;
    }
    const plus = minus(p.trackIds, old.trackIds);
    const gone = minus(old.trackIds, p.trackIds);
    if (plus.length) out.push({ e: "playlist-add", ...own, tracks: plus });
    if (gone.length) out.push({ e: "playlist-remove", ...own, tracks: gone });
  }
  for (const p of was.values()) out.push({ e: "playlist-delete", playlist: p.id, name: p.name, tracks: p.trackIds });
  log(out);
}

/** Дубликаты слили: прослушивания копий переходят на оставленный трек. */
export async function remapStats(to: Map<string, string>) {
  try {
    savePlay();
    const changed = (await readStats()).flatMap((e): StatEvent[] => {
      if (e.e === "add" || e.e === "delete") return []; // копию правда добавляли и удалили
      if ("track" in e) return to.has(e.track) ? [{ ...e, track: to.get(e.track)! }] : [];
      return e.tracks.some((id) => to.has(id)) ? [{ ...e, tracks: e.tracks.map((id) => to.get(id) ?? id) }] : [];
    });
    await put(changed);
    await pushFolder();
  } catch (e) {
    console.warn("Статистика дубликатов не перенеслась", e);
  }
}
