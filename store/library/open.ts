"use client";
// Открыть библиотеку: папку на диске, хранилище браузера или общую — и перечитать её.
import { get as idbGet, set as idbSet } from "idb-keyval";
import type { LibraryData, Track } from "@/lib/types";
import { emptyLibraryData, DEFAULT_SETTINGS } from "@/lib/defaults";
import {
  type StorageKind,
  getSavedRoot,
  requestSavedPermission,
  pickDiskRoot,
  openBrowserRoot,
  forgetRoot,
  readJSONChecked,
  tryGetFile,
  getSavedKind,
  saveCloudKind,
} from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { LIBRARY_JSON, scanLibrary } from "@/lib/library/scan";
import { backupLibrary } from "@/lib/library/backup";
import { forgetBase } from "@/lib/sync/file";
import { toast } from "../ui";
import { openStats, settleStats } from "@/lib/stats/folder";
import { type LibState } from "./types";
import { type Core, indexKey } from "./core";
import { type CloudSide } from "./cloudSide";
import { withOverlay } from "./guest";
import { writes, flushPendingWrites, takeUnsaved, dropUnsaved } from "./writes";

export function openActions({ set, get, setTracks, isCloud }: Core, { wireAuth, openCloud, forgetCloud }: CloudSide, checkLoose: () => Promise<void>): Pick<LibState, "init" | "grant" | "chooseDisk" | "chooseBrowser" | "chooseCloud" | "switchLibrary" | "rescan"> {
  const open = async (root: FileSystemDirectoryHandle, kind: StorageKind) => {
    try {
      await openRoot(root, kind);
    } catch (e) {
      console.warn("Библиотека не открылась", e);
      if (get().root !== root) return; // уже открыта другая, эта больше не важна
      // Папки нет на месте: library.json прочитать тоже не вышло — не пишем в него до следующего открытия.
      writes.libFileLocked = true;
      set({ progress: null });
      if (get().status === "ready") toast("Папка с музыкой не открылась — проверьте, на месте ли она. Список показан по памяти", undefined, 9000);
      else {
        set({ status: "need-root", root: null, kind: null, pendingRoot: null });
        toast("Папка с музыкой не открылась — её переименовали, переместили или отключили диск. Выберите её заново", undefined, 9000);
      }
    }
  };

  const openRoot = async (root: FileSystemDirectoryHandle, kind: StorageKind) => {
    set({ root, kind, status: "loading", pendingRoot: null });
    await openStats(kind, root);
    const cached = await idbGet<Track[]>(indexKey(kind));
    const got = await readJSONChecked<LibraryData>(root, LIBRARY_JSON);
    writes.libFileLocked = false;
    writes.libLost = got.state !== "ok";
    if (got.state === "broken") {
      if (got.text != null) {
        // Битый JSON: откладываем копию и начинаем заново.
        await backupLibrary(root, got.text).then(
          (bak) => toast(`library.json повреждён — копия сохранена в ${bak}, плейлисты и лайки начаты заново`, undefined, 12000),
          () => {
            writes.libFileLocked = true;
            toast("library.json повреждён, а копию сделать не вышло — изменения не сохраняются, чтобы его не затереть", undefined, 12000);
          },
        );
      } else {
        // Не прочитался (например, файл облачной папки без сети) — ничего не трогаем.
        writes.libFileLocked = true;
        toast("library.json не прочитался — плейлисты и лайки не сохраняются, пока не откроете библиотеку заново", undefined, 12000);
      }
    }
    if (writes.libLost)
      await forgetBase(root).catch((e) => {
        console.warn("Прошлая сверка не забылась", e);
        writes.libFileLocked = true;
      });
    // пока читали, открыли другую библиотеку — эта уже не нужна
    if (get().root !== root) return;
    // Лиру закрыли, пока library.json записывался: несохранённое лежит в запасе, и оно новее файла
    const tag = `${kind}:${root.name}`;
    const kept = got.state !== "broken" || got.text != null ? takeUnsaved<LibraryData>(tag) : null;
    const file = kept && (await tryGetFile(root, LIBRARY_JSON));
    const back = kept && (!file || !file.size || kept.at > file.lastModified) ? kept.data : null;
    if (kept && !back) dropUnsaved(tag);
    if (back) writes.libLost = false;
    const raw = back ?? (got.state === "ok" ? got.value : null);
    const data = raw
      ? { ...emptyLibraryData(), ...raw, settings: { ...DEFAULT_SETTINGS, ...raw.settings } }
      : emptyLibraryData();
    set({ data });
    // вернули из запаса — сразу на диск
    if (back) get().updateData((d) => d, { quiet: true });
    if (cached?.length && get().root === root) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await scan(root);
    if (get().root !== root) return;
    set({ status: "ready" });
    void settleStats(get().data.history, get().byId);
  };

  /** Перечитать папку. Ошибку (папки нет, доступ отозван) отдаёт тому, кто позвал. */
  const scan = async (root: FileSystemDirectoryHandle) => {
    set({ progress: { done: 0, total: 0 } });
    const failed: string[] = [];
    try {
      const tracks = await scanLibrary(
        root,
        (done, total) => {
          if (get().root === root && (done % 10 === 0 || done === total)) set({ progress: { done, total } });
        },
        failed,
      );
      if (get().root !== root) return;
      setTracks(tracks);
    } finally {
      if (get().root === root) set({ progress: null });
    }
    if (failed.length) {
      const names = failed.slice(0, 3).map((n) => `«${n}»`).join(", ");
      toast(`Не прочитались папки: ${names}${failed.length > 3 ? ` и ещё ${failed.length - 3}` : ""}. Их песен нет в списке, файлы на месте`, undefined, 15_000);
    }
    checkLoose();
  };

  return {
    async init() {
      if (typeof window === "undefined") return;
      wireAuth();
      // Облако — только для вошедшего владельца; остальные выбирают свою музыку.
      const savedKind = await getSavedKind().catch(() => null);
      if (cloud.signedIn()) {
        if (savedKind === "cloud" || !savedKind) return openCloud();
      } else void forgetCloud();
      const hasDisk = "showDirectoryPicker" in window;
      const hasOpfs = !!navigator.storage?.getDirectory;
      if (!hasDisk && !hasOpfs) return set({ status: "unsupported" });
      const saved = await getSavedRoot().catch(() => null);
      if (!saved) return set({ status: "need-root" });
      if (saved.permission === "granted") return open(saved.handle, saved.kind);
      set({ status: "need-permission", pendingRoot: saved.handle, kind: saved.kind });
    },

    async grant() {
      const h = get().pendingRoot;
      if (!h) return;
      if (await requestSavedPermission(h)) await open(h, "disk");
    },

    async chooseDisk() {
      try {
        const h = await pickDiskRoot();
        await open(h, "disk");
      } catch (e) {
        if ((e as DOMException).name !== "AbortError") toast("Не удалось открыть папку");
      }
    },

    async chooseBrowser() {
      try {
        await open(await openBrowserRoot(), "browser");
      } catch (e) {
        console.warn(e);
        toast("Браузер не даёт хранить музыку внутри — так бывает в приватном режиме. Выберите папку или обычное окно", undefined, 7000);
      }
    },

    async chooseCloud() {
      await saveCloudKind();
      await openCloud();
    },

    async switchLibrary() {
      flushPendingWrites();
      await forgetRoot();
      // «Выбор библиотеки» — не облако по умолчанию, а экран выбора
      await idbSet("msc:root-kind", "none");
      set({ status: "need-root", root: null, kind: null, tracks: [], byId: {}, data: emptyLibraryData() });
      void openStats(null, null);
    },

    async rescan() {
      if (isCloud()) {
        try {
          const tracks = await cloud.fetchTracks();
          // пусто бывает и когда вход не подтвердился — список тогда не стираем
          if (!tracks.length && !(await cloud.checkAdmin())) throw new Error("нужен вход владельца");
          if (!isCloud()) return;
          setTracks(tracks.map(withOverlay));
          // адреса песен берём заранее, чтобы нажатие на трек не ждало
          for (const t of tracks) cloud.trackFileUrl(t, t.audioFile).catch(() => {});
        } catch (e) {
          console.warn(e);
          toast("Облако не загрузилось — проверьте интернет");
        }
        return;
      }
      const root = get().root;
      if (!root) return;
      try {
        await scan(root);
      } catch (e) {
        console.warn(e);
        toast("Папку не удалось перечитать — проверьте, на месте ли она и есть ли к ней доступ");
      }
    },
  };
}
