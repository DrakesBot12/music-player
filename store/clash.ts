"use client";
// На двух устройствах под именем «Вечер» разные песни. Здешнюю переименовываем, чтобы обе поместились и не
// достались друг другу чужие лайки и тексты.
import { del as idbDel } from "idb-keyval";
import { clash, markOf } from "@/lib/devices/marks";
import { remapStats } from "@/lib/stats/actions";
import { listEntries, removeEntry, writeFile } from "@/lib/storage/fs";
import type { LibraryData } from "@/lib/types";
import { useLibrary } from "./library";
import { revokeTrackUrls } from "./library/urlCache";
import { trackWrites } from "./library/writes";
import { usePlayer } from "./player";

const exists = (root: FileSystemDirectoryHandle, name: string) =>
  root.getDirectoryHandle(name).then(
    () => true,
    () => false,
  );

async function copyDir(from: FileSystemDirectoryHandle, to: FileSystemDirectoryHandle) {
  for (const h of await listEntries(from)) {
    if (h.kind === "directory") {
      await copyDir(h as FileSystemDirectoryHandle, await to.getDirectoryHandle(h.name, { create: true }));
      continue;
    }
    const f = await (h as FileSystemFileHandle).getFile();
    await writeFile(to, h.name, f);
    if ((await (await to.getFileHandle(h.name)).getFile()).size !== f.size) throw new Error(`Файл не скопировался: ${h.name}`);
  }
}

/**
 * theirs — папки той стороны с приметами. swap — списки ещё не общие, лайк был про здешнюю песню и уходит за ней;
 * add — списки уже общие, чей это лайк, не узнать: отмечены будут обе.
 */
export async function splitClashes(theirs: Map<string, string | undefined>, how: "swap" | "add") {
  const { root, tracks } = useLibrary.getState();
  const hit = tracks.filter((t) => clash(theirs.get(t.id), markOf(t)));
  if (!root || !hit.length) return;
  const to = new Map<string, string>();
  try {
    for (const t of hit) {
      // правка ещё не записана — дожидаемся, иначе останется в старой папке
      if (trackWrites.has(t.id)) await useLibrary.getState().updateTrack(t.id, {}, { auto: true });
      let name = "";
      for (let i = 2; !name; i++) {
        const next = `${t.id} (${i})`;
        if (!theirs.has(next) && !(await exists(root, next))) name = next;
      }
      const copy = await root.getDirectoryHandle(name, { create: true });
      try {
        await copyDir(await root.getDirectoryHandle(t.id), copy);
      } catch (e) {
        await removeEntry(root, name, true);
        throw e;
      }
      // не удалилась — останутся обе, это лучше, чем ни одной
      await root.removeEntry(t.id, { recursive: true });
      revokeTrackUrls(t.id);
      await idbDel(`thumb:${t.id}`).catch(() => {});
      to.set(t.id, name);
    }
  } finally {
    if (to.size) await carry(to, how);
  }
}

async function carry(to: Map<string, string>, how: "swap" | "add") {
  const swap = (id: string) => to.get(id) ?? id;
  const move = how === "swap" ? (ids: string[]) => ids.map(swap) : (ids: string[]) => ids.flatMap((id) => (to.has(id) ? [id, to.get(id)!] : [id]));
  useLibrary.getState().updateData(
    (d: LibraryData) => ({
      ...d,
      liked: move(d.liked),
      disliked: move(d.disliked),
      playlists: d.playlists.map((p) => ({ ...p, trackIds: move(p.trackIds) })),
      history: how === "swap" ? d.history.map((h) => ({ ...h, id: swap(h.id) })) : d.history,
    }),
    { quiet: true },
  );
  usePlayer.setState({ queue: usePlayer.getState().queue.map(swap) });
  await remapStats(to);
  await useLibrary.getState().rescan();
}
