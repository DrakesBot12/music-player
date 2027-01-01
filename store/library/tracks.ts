"use client";
// Правка трека: данные, обложка, фон, удаление.
import { set as idbSet, del as idbDel } from "idb-keyval";
import type { Track, TrackMeta } from "@/lib/types";
import { readJSONChecked, writeJSON, writeFile, removeEntry, deleteEntry, whyNotDeleted, extOf } from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { TRACK_JSON, scanTrackDir } from "@/lib/library/scan";
import { toast } from "../ui";
import { logTracks } from "@/lib/stats/actions";
import { type LibState } from "./types";
import { type Core, stripRuntime } from "./core";
import { AUTO_FIELDS, mergeEdits } from "@/lib/library/mergeMeta";
import { type CloudSide } from "./cloudSide";
import { own, denied, toldLocal, CLOUD_OVERLAY_KEY, OVERLAY_FIELDS } from "./guest";
import { trackQueue, trackWrites } from "./writes";
import { bgUrls, revokeTrackUrls } from "./urlCache";

/** Когда в последний раз сказали, что правка трека не записалась (чтобы не засыпать сообщениями). */
let trackFailAt = 0;

export function trackActions({ set, get, trackDir, setTracks, replaceTrack, isCloud, guest }: Core, { saveOverlay }: CloudSide): Pick<LibState, "updateTrack" | "deleteTrack" | "setCover" | "setBackgroundFile" | "setBackground" | "setTrackStyle"> {
  return {
    async updateTrack(id, patch, opts) {
      const t = get().byId[id];
      if (!t) return;
      if (guest()) {
        // Гость меняет только у себя: правки лежат в его «слое» поверх общей библиотеки.
        if (Object.keys(patch).some((k) => !(OVERLAY_FIELDS as readonly string[]).includes(k))) toldLocal();
        replaceTrack({ ...t, ...patch });
        saveOverlay(id, patch);
        return;
      }
      if (isCloud() && own.overlay[id] && OVERLAY_FIELDS.some((k) => k in patch && own.overlay[id][k] !== undefined)) {
        // Владелец меняет то, что раньше менял как гость, — его прежнее «своё» больше не нужно.
        const cur = { ...own.overlay[id] };
        for (const k of OVERLAY_FIELDS) if (k in patch) delete cur[k];
        own.overlay = { ...own.overlay, [id]: cur };
        idbSet(CLOUD_OVERLAY_KEY, own.overlay).catch(() => {});
      }
      // Состояние — сразу (интерфейс отзывается мгновенно), файл — с задержкой,
      // чтобы ползунки не писали track.json 60 раз в секунду.
      // правкой считаем только то, что правда стало другим: окно «О треке» сохраняет все поля разом
      const changed = (k: string) => JSON.stringify(patch[k as keyof TrackMeta]) !== JSON.stringify(t[k as keyof TrackMeta]);
      const byHand = [...(opts?.auto ? [] : Object.keys(patch).filter((k) => !AUTO_FIELDS.includes(k) && changed(k))), ...(opts?.touch ? [opts.touch] : [])];
      const edits = byHand.length ? { ...t.edits, ...Object.fromEntries(byHand.map((k) => [k, Date.now()])) } : t.edits;
      replaceTrack({ ...t, ...patch, edits });
      const pending = trackWrites.get(id);
      if (pending) clearTimeout(pending.timer);
      // пишем только то, что поменяли: остальное в файле мог обновить перенос с другого устройства
      const keys = new Set([...(pending?.keys ?? []), ...Object.keys(patch)]);
      await new Promise<void>((resolve) => {
        const write = async () => {
          try {
            const cur = get().byId[id];
            if (!cur) return;
            if (isCloud()) {
              await cloud.patchTrackRow(id, { meta: stripRuntime(cur) });
              return;
            }
            const dir = await trackDir(id);
            const got = await readJSONChecked<TrackMeta>(dir, TRACK_JSON);
            // файл есть, но сейчас не читается — не затираем его тем, что собрали из тегов
            if (got.state === "broken" && got.text == null) throw new Error("track.json не читается");
            const now = stripRuntime(cur);
            const was = got.state === "ok" ? got.value : null;
            const mine = was ? Object.fromEntries([...keys].map((k) => [k, now[k as keyof TrackMeta]])) : now;
            await writeJSON(dir, TRACK_JSON, { ...was, ...mine, edits: mergeEdits(was?.edits, now.edits), version: 1 });
          } catch (e) {
            console.warn("track.json не записан", id, e);
            // кэш цветов обложки — не правка пользователя, о нём молчим
            const own = byHand.length > 0;
            if (own && Date.now() - trackFailAt > 10000) toast(`Правки трека не сохранились: ${(e as Error).message}`);
            if (own) trackFailAt = Date.now();
          }
        };
        // записи одной песни — по очереди: иначе та, что закончится позже, затрёт свежую правку
        const run = async () => {
          trackWrites.delete(id);
          const turn = (trackQueue.get(id) ?? Promise.resolve()).then(write);
          trackQueue.set(id, turn);
          await turn;
          if (trackQueue.get(id) === turn) trackQueue.delete(id);
          resolve();
        };
        const timer = setTimeout(run, 350);
        trackWrites.set(id, { timer, resolve, run, keys });
        pending?.resolve?.(); // прошлый вызов поглощён этим — отпускаем его
      });
    },

    async deleteTrack(id, opts) {
      const root = get().root;
      if (guest()) {
        denied();
        return false;
      }
      if (isCloud()) {
        try {
          await cloud.deleteCloudTrack(id);
        } catch (e) {
          toast((e as Error).message);
          return false;
        }
      } else if (!root) return false;
      else
        try {
          await deleteEntry(root, id, true);
        } catch (e) {
          console.warn("Не удалилась", id, e);
          toast(`«${get().byId[id]?.title ?? id}» не удалилась: ${whyNotDeleted(e)}`, undefined, 8000);
          return false;
        }
      revokeTrackUrls(id);
      logTracks("delete", [get().byId[id]]);
      setTracks(get().tracks.filter((t) => t.id !== id));
      if (opts?.keepLinks) return true;
      get().updateData((d) => {
        d.liked = d.liked.filter((x) => x !== id);
        d.disliked = d.disliked.filter((x) => x !== id);
        d.playlists = d.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((x) => x !== id) }));
      }, { quiet: true });
      return true;
    },

    async setCover(id, blob) {
      if (guest()) {
        denied();
        return false;
      }
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return false;
        const name = blob.type.includes("png") ? "cover.png" : blob.type.includes("webp") ? "cover.webp" : "cover.jpg";
        // новый файл → строка трека → и только потом удаляем старый: сбой сети не оставит трек без обложки
        await cloud.uploadObject(`${id}/${name}`, blob, true);
        const fresh: Track = { ...t, coverFile: name, rev: Date.now(), color: undefined, palette: undefined };
        await cloud.patchTrackRow(id, { cover_file: name, rev: fresh.rev, meta: stripRuntime(fresh) });
        if (t.coverFile && t.coverFile !== name) cloud.removeObjects([`${id}/${t.coverFile}`]).catch((e) => console.warn(e));
        revokeTrackUrls(id);
        replaceTrack(fresh);
        set({ version: get().version + 1 });
        return true;
      }
      const dir = await trackDir(id);
      const t = get().byId[id];
      const name = blob.type.includes("png") ? "cover.png" : blob.type.includes("webp") ? "cover.webp" : "cover.jpg";
      await writeFile(dir, name, blob);
      if (t?.coverFile && t.coverFile.toLowerCase() !== name) await removeEntry(dir, t.coverFile);
      revokeTrackUrls(id);
      await idbDel(`thumb:${id}`);
      const fresh = await scanTrackDir(dir);
      if (fresh) {
        replaceTrack({ ...fresh, color: undefined });
        await get().updateTrack(id, { color: undefined }, { touch: "cover" });
      }
      set({ version: get().version + 1 });
      return true;
    },

    async setBackgroundFile(id, file) {
      if (guest()) {
        denied();
        return false;
      }
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return false;
        if (file.size > cloud.MAX_FILE_BYTES) {
          toast("Файл больше 50 МБ — в облако не влезет");
          return false;
        }
        const name = `background.${extOf(file.name) || "mp4"}`;
        await cloud.uploadObject(`${id}/${name}`, file, true);
        const media = file.type.startsWith("image/") ? "image" : "video";
        const fresh: Track = { ...t, backgroundFile: name, background: { kind: "file", file: name, media }, rev: Date.now() };
        await cloud.patchTrackRow(id, { background_file: name, rev: fresh.rev, meta: stripRuntime(fresh) });
        if (t.backgroundFile && t.backgroundFile !== name) cloud.removeObjects([`${id}/${t.backgroundFile}`]).catch((e) => console.warn(e));
        revokeTrackUrls(id);
        replaceTrack(fresh);
        set({ version: get().version + 1 });
        return true;
      }
      const dir = await trackDir(id);
      const t = get().byId[id];
      const name = `background.${extOf(file.name) || "mp4"}`;
      await writeFile(dir, name, file);
      if (t?.backgroundFile && t.backgroundFile.toLowerCase() !== name) await removeEntry(dir, t.backgroundFile);
      revokeTrackUrls(id);
      const media = file.type.startsWith("image/") ? "image" : "video";
      await get().updateTrack(id, { background: { kind: "file", file: name, media } });
      const fresh = await scanTrackDir(dir);
      if (fresh) replaceTrack(fresh);
      set({ version: get().version + 1 });
      return true;
    },

    async setBackground(id, spec) {
      const t = get().byId[id];
      if (!t) return;
      if (guest()) {
        // фон-цвет/градиент гость ставит себе; свой файл — только владелец
        if (spec?.kind === "file") return denied();
        await get().updateTrack(id, { background: spec });
        set({ version: get().version + 1 });
        return;
      }
      if (spec?.kind !== "file" && t.backgroundFile && isCloud()) {
        await cloud.patchTrackRow(id, { background_file: null });
        cloud.removeObjects([`${id}/${t.backgroundFile}`]).catch((e) => console.warn(e));
        bgUrls.delete(id);
        replaceTrack({ ...t, backgroundFile: undefined });
      } else if (spec?.kind !== "file" && t.backgroundFile) {
        const dir = await trackDir(id);
        await removeEntry(dir, t.backgroundFile);
        const u = bgUrls.get(id);
        if (u) URL.revokeObjectURL(u);
        bgUrls.delete(id);
        replaceTrack({ ...t, backgroundFile: undefined });
      }
      await get().updateTrack(id, { background: spec });
      set({ version: get().version + 1 });
    },

    async setTrackStyle(id, style) {
      await get().updateTrack(id, { style });
    },
  };
}
