"use client";
// library.json: лайки, плейлисты, стили и настройки. Правку сразу видят и другие вкладки.
import { set as idbSet } from "idb-keyval";
import type { LibraryData, Playlist } from "@/lib/types";
import { writeJSON } from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { LIBRARY_JSON } from "@/lib/library/scan";
import { logDataDiff } from "@/lib/stats/actions";
import { type LibState } from "./types";
import { type Core } from "./core";
import { type CloudSide } from "./cloudSide";
import { own, toldLocal, localPart, CLOUD_LOCAL_KEY } from "./guest";
import { dropUnsaved, keepUnsaved, writes } from "./writes";

export function dataActions({ set, get, isCloud, guest }: Core, { saveSharedSafe }: CloudSide): Pick<LibState, "updateData" | "toggleLike" | "toggleDislike" | "createPlaylist" | "addToPlaylist"> {
  // Аудит A-08: несколько вкладок (или PWA + вкладка) с одной библиотекой.
  // Каждая правка рассылается остальным, и они пишут в файл уже свежие данные,
  // а не свою устаревшую копию.
  const libTag = () => `${get().kind}:${get().root?.name ?? ""}`;

  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("lira-library") : null;

  channel?.addEventListener("message", (e: MessageEvent<{ tag: string; data: LibraryData; guest: [typeof own.guestShared, typeof own.guestBase] }>) => {
    if (get().status !== "ready" || !get().kind || e.data?.tag !== libTag()) return;
    [own.guestShared, own.guestBase] = e.data.guest;
    set({ data: e.data.data });
  });

  return {
    updateData(fn, opts) {
      const prev = get().data;
      const copy: LibraryData = structuredClone(prev);
      const res = fn(copy) ?? copy;
      let sharedChanged = false;
      if (isCloud()) {
        sharedChanged = JSON.stringify(cloud.sharedPart(prev)) !== JSON.stringify(cloud.sharedPart(res));
        if (sharedChanged && guest()) {
          // Плейлисты, стили и шрифты — общие: гость меняет их только у себя.
          const a = cloud.sharedPart(prev);
          const b = cloud.sharedPart(res);
          for (const k of Object.keys(b) as (keyof cloud.SharedData)[]) {
            if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
            if (!(k in own.guestShared)) (own.guestBase as Record<string, unknown>)[k] = own.pristine[k];
            (own.guestShared as Record<string, unknown>)[k] = b[k];
          }
          sharedChanged = false;
          toldLocal();
        }
      }
      set({ data: res });
      if (!opts?.quiet) logDataDiff(prev, res, get().byId);
      try {
        channel?.postMessage({ tag: libTag(), data: res, guest: [own.guestShared, own.guestBase] });
      } catch {}
      if (writes.saveTimer) clearTimeout(writes.saveTimer);
      const pendingShared = sharedChanged || (writes.saveRun as { shared?: boolean } | null)?.shared === true;
      const run = () => {
        writes.saveRun = null;
        const data = get().data;
        if (get().kind === "cloud") {
          idbSet(CLOUD_LOCAL_KEY, localPart(data)).catch(() => {});
          if (pendingShared) saveSharedSafe(data);
          return;
        }
        const root = get().root;
        const tag = libTag();
        const at = Date.now();
        // по очереди: две записи разом — и та, что закончится последней, может оказаться старой
        if (root && !writes.libFileLocked)
          writes.saving = writes.saving.then(() => writeJSON(root, LIBRARY_JSON, data)).then(
            () => {
              dropUnsaved(tag, at);
              return true;
            },
            (e) => {
              console.warn("library.json", e);
              return false;
            },
          );
      };
      writes.saveRun = Object.assign(run, { shared: pendingShared, keep: () => get().kind !== "cloud" && keepUnsaved(libTag(), get().data) });
      writes.saveTimer = setTimeout(writes.saveRun, 400);
    },

    toggleLike(id) {
      const liked = get().data.liked.includes(id);
      get().updateData((d) => {
        d.liked = liked ? d.liked.filter((x) => x !== id) : [id, ...d.liked];
        if (!liked) d.disliked = d.disliked.filter((x) => x !== id);
      });
      // о лайке не сообщаем: сердце на экране и так показывает, что получилось
    },

    toggleDislike(id) {
      const disliked = get().data.disliked.includes(id);
      get().updateData((d) => {
        d.disliked = disliked ? d.disliked.filter((x) => x !== id) : [id, ...d.disliked];
        if (!disliked) d.liked = d.liked.filter((x) => x !== id);
      });
    },

    createPlaylist(name, ids = []) {
      const p: Playlist = { id: crypto.randomUUID(), name, trackIds: ids, createdAt: Date.now() };
      get().updateData((d) => {
        d.playlists.unshift(p);
      });
      return p;
    },

    addToPlaylist(pid, ids) {
      get().updateData((d) => {
        const p = d.playlists.find((x) => x.id === pid);
        if (p) p.trackIds = [...p.trackIds, ...ids.filter((i) => !p.trackIds.includes(i))];
      });
    },
  };
}
