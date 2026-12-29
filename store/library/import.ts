"use client";
// Добавление треков: импорт с отменой и раскладка файлов, которые лежат не по формату.
import type { Track } from "@/lib/types";
import { removeEntry, deleteEntry, extOf, listEntries } from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { isLossless } from "@/lib/library/compress";
import { groupFiles, importGroup, findLooseFiles, type LooseFile } from "@/lib/library/import";
import { toast } from "../ui";
import { dupKey, dupLooseKey } from "@/lib/library/dupes";
import { logTracks } from "@/lib/stats/actions";
import { type LibState } from "./types";
import { type Core } from "./core";
import { revokeTrackUrls } from "./urlCache";
import { importToCloud } from "./toCloud";

/** После раскладки удалить опустевшие подпапки (кроме корня библиотеки). */
async function removeEmptyDirs(root: FileSystemDirectoryHandle, dirs: Set<FileSystemDirectoryHandle>) {
  for (const d of dirs) {
    if (await d.isSameEntry(root)) continue;
    try {
      if ((await listEntries(d)).length) continue;
      const path = await root.resolve(d);
      if (!path?.length) continue;
      let parent = root;
      for (const part of path.slice(0, -1)) parent = await parent.getDirectoryHandle(part);
      await removeEntry(parent, path[path.length - 1], true);
    } catch {
      /* не страшно — останется пустая папка */
    }
  }
}

/** Импорт, который идёт сейчас */
let importAbort: AbortController | null = null;

export function makeLoose({ set, get }: Core) {
  const looseKey = () => `msc:loose-dismissed:${get().kind}`;

  /** Есть ли в библиотеке треки «не по формату». */
  const checkLoose = async () => {
    const root = get().root;
    if (!root) return;
    try {
      const { items, audioCount } = await findLooseFiles(root);
      if (!audioCount) return set({ loose: null });
      const sig = items.map((i) => i.path).sort().join("|").length + ":" + audioCount;
      if (localStorage.getItem(looseKey()) === sig) return;
      const lyricsCount = items.filter((i) => ["lrc", "txt"].includes(extOf(i.name))).length;
      set({ loose: { audioCount, lyricsCount, items } });
    } catch (e) {
      console.warn("Не удалось проверить папку", e);
    }
  };

  return { looseKey, checkLoose };
}

export function importActions({ set, get, setTracks, replaceTrack, isCloud, guest }: Core, { looseKey, checkLoose }: ReturnType<typeof makeLoose>): Pick<LibState, "organizeLoose" | "removeLeftovers" | "keepLeftovers" | "dismissLoose" | "importFiles" | "cancelImport"> {
  return {
    async organizeLoose() {
      const loose = get().loose;
      if (!loose) return;
      set({ loose: null });
      const sources = new Map(loose.items.map((i) => [i.file, i] as const));
      await get().importFiles(
        loose.items.map(({ file, path }) => ({ file, path })),
        { sources },
      );
      if (!get().leftovers) checkLoose();
    },

    async removeLeftovers() {
      const left = get().leftovers;
      const root = get().root;
      if (!left || !root) return set({ leftovers: null });
      set({ leftovers: null });
      const dirs = new Set<FileSystemDirectoryHandle>();
      let n = 0;
      for (const src of left.files) {
        try {
          await deleteEntry(src.dir, src.name);
          dirs.add(src.dir);
          n++;
        } catch (e) {
          console.warn("Не удалил повтор", src.path, e);
        }
      }
      await removeEmptyDirs(root, dirs);
      toast(`Повторы удалены из папки: ${left.names.length}${n < left.files.length ? " (часть файлов не удалилась)" : ""}`);
      checkLoose();
    },

    async keepLeftovers() {
      set({ leftovers: null });
      await checkLoose();
      if (get().loose) get().dismissLoose();
    },

    dismissLoose() {
      const loose = get().loose;
      if (!loose) return;
      const sig = loose.items.map((i) => i.path).sort().join("|").length + ":" + loose.audioCount;
      localStorage.setItem(looseKey(), sig);
      set({ loose: null });
    },

    async importFiles(files, opts) {
      const root = get().root;
      if (!root && !isCloud()) return;
      if (importAbort) {
        toast("Уже добавляю — дождитесь или остановите");
        return;
      }
      const groups = groupFiles(files);
      if (!groups.length) {
        toast("Не нашёл аудиофайлов");
        return;
      }
      const ctrl = new AbortController();
      importAbort = ctrl;
      // Уже есть в библиотеке — второй раз не добавляем. Два уровня:
      //  • то же название и исполнитель буква в букву (длительность ±2 с, если известна);
      //  • «похоже» — без скобок «(Official Audio)», «feat.», знаков и регистра, по главному исполнителю —
      //    только если длительность тоже совпала (±2 с): так ремиксы и slowed-версии не считаются дублями.
      const known = new Map<string, { exact: string; d?: number }[]>();
      const remember = (title: string, artist: string, d?: number) => {
        const k = dupLooseKey(title, artist);
        const list = known.get(k) ?? [];
        list.push({ exact: dupKey(title, artist), d });
        known.set(k, list);
      };
      for (const t of get().tracks) remember(t.title, t.artist, t.duration);
      const isDuplicate = (title: string, artist: string, duration?: number) => {
        const exact = dupKey(title, artist);
        const near = (d?: number) => !!d && !!duration && Math.abs(d - duration) < 2;
        const hit = (known.get(dupLooseKey(title, artist)) ?? []).some(
          (e) => (e.exact === exact && (!e.d || !duration || near(e.d))) || near(e.d),
        );
        if (!hit) remember(title, artist, duration);
        return hit;
      };

      const added: string[] = [];
      /** Не записались: называем, а не молчим */
      const failed: string[] = [];
      /** Пока добавляли, открыли другую библиотеку */
      const away = () => get().root !== root || (!root && !isCloud());
      const moved: (typeof groups)[number][] = [];
      let skipped = 0;
      const dupGroups: (typeof groups)[number][] = [];
      let tooBig = 0;
      const needSources = !!(opts?.sources && root);
      const pendingTracks: Track[] = [];
      let reported = 0;
      const flushTracks = () => {
        if (!pendingTracks.length) return;
        const fresh = pendingTracks.splice(0).reverse();
        setTracks([...fresh, ...get().tracks]);
      };
      const report = (done: number, total: number) => {
        if (done === total || done - reported >= 10) {
          reported = done;
          set({ importing: { done, total } });
        }
      };
      set({ importing: { done: 0, total: groups.length } });
      for (const g of groups) {
        if (ctrl.signal.aborted || away()) break;
        try {
          let t: Track | "duplicate" | null;
          if (root) t = await importGroup(root, g, isDuplicate);
          else if (g.audio.size > cloud.MAX_FILE_BYTES && !isLossless(g.audio.name)) {
            tooBig++;
            t = null;
          } else t = await importToCloud(g, isDuplicate, get().isAdmin);
          if (t === "duplicate") {
            skipped++;
            if (needSources) dupGroups.push(g);
          }
          else if (t) {
            added.push(t.id);
            if (needSources) moved.push(g);
            if (!ctrl.signal.aborted && !away()) {
              pendingTracks.push(t);
              if (pendingTracks.length >= 15) flushTracks();
            }
          }
        } catch (e) {
          console.warn("Импорт не удался", g.audio.name, e);
          failed.push(g.audio.name);
          if (!root) toast(`«${g.audio.name}» не загрузился: ${(e as Error).message}`);
        }
        report(added.length + skipped + tooBig, groups.length);
      }

      if (away()) {
        // песни уже лежат в той папке и найдутся, когда её откроют; в этот список они не попадают
        importAbort = null;
        if (get().importing) set({ importing: null });
        toast(`Открыта другая библиотека, добавление остановлено. В прежнюю успело попасть: ${added.length}`, undefined, 9000);
        return;
      }
      if (ctrl.signal.aborted && guest()) {
        flushTracks();
        // Гость удалять не может — уже загруженное остаётся.
        logTracks("add", added.map((id) => get().byId[id]));
        importAbort = null;
        set({ importing: null });
        toast(`Загрузка остановлена, добавлено треков: ${added.length}`);
        return;
      }
      if (ctrl.signal.aborted) {
        // Откат: стираем папки всех треков этого импорта.
        set({ importing: { done: 0, total: added.length } });
        for (const id of added) {
          if (root) await removeEntry(root, id, true).catch(() => {});
          else await cloud.deleteCloudTrack(id).catch(() => {});
          revokeTrackUrls(id);
        }
        const gone = new Set(added);
        setTracks(get().tracks.filter((t) => !gone.has(t.id)));
        importAbort = null;
        set({ importing: null });
        toast(added.length ? `Импорт остановлен, удалено треков: ${added.length}` : "Импорт остановлен");
        return;
      }
      flushTracks();
      logTracks("add", added.map((id) => get().byId[id]));
      // Раскладка папки: оригиналы убираем только теперь, когда все копии записаны.
      if (opts?.sources && root) {
        const dirs = new Set<FileSystemDirectoryHandle>();
        for (const g of moved) {
          for (const f of [g.audio, g.cover, g.lyrics, g.background, g.meta, g.stickers]) {
            const src = f && opts.sources.get(f);
            if (!src) continue;
            await removeEntry(src.dir, src.name).catch((e) => console.warn("Не удалил оригинал", src.path, e));
            dirs.add(src.dir);
          }
        }
        await removeEmptyDirs(root, dirs);
        // Повторы уже добавленных треков остались в папке — спросим, удалить ли их.
        const srcMap = opts.sources;
        const files: LooseFile[] = [];
        const names: string[] = [];
        for (const g of dupGroups) {
          const own = [g.audio, g.cover, g.lyrics, g.background, g.meta, g.stickers].map((f) => f && srcMap.get(f)).filter((x): x is LooseFile => !!x);
          if (!own.length) continue;
          files.push(...own);
          names.push(srcMap.get(g.audio)?.path ?? g.audio.name);
        }
        if (files.length) set({ leftovers: { names, files } });
      }
      importAbort = null;
      set({ importing: null });
      toast(
        (opts?.sources ? `Разложено треков: ${added.length}` : `Добавлено треков: ${added.length}`) +
          (skipped ? ` · повторы пропущены: ${skipped}` : "") +
          (tooBig ? ` · больше 50 МБ, не загружены: ${tooBig}` : "") +
          (failed.length && root ? ` · не записались: ${failed.slice(0, 3).join(", ")}${failed.length > 3 ? ` и ещё ${failed.length - 3}` : ""}. Проверьте место на диске и попробуйте их ещё раз` : ""),
        undefined,
        failed.length ? 15_000 : undefined,
      );
    },

    cancelImport() {
      importAbort?.abort();
    },
  };
}
