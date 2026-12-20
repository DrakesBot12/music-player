"use client";
// Текст песни и наклейки трека: прочитать и записать.
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import type { Track } from "@/lib/types";
import { writeFile, readText, removeEntry, extOf, listEntries } from "@/lib/storage/fs";
import * as cloud from "@/lib/storage/cloud";
import { toast } from "../ui";
import { sanitizeStickers, STICKERS_JSON, stickersFile, NO_STICKERS } from "@/lib/stickers";
import { type LibState } from "./types";
import { type Core, stripRuntime, fetchText, CLOUD_STICKERS } from "./core";
import { guestLyrics, toldLocal } from "./guest";

const stickersKey = (id: string) => `stickers:${id}`;

export function textActions({ set, get, trackDir, replaceTrack, isCloud, guest }: Core): Pick<LibState, "readLyrics" | "readPlainLyrics" | "writeLyrics" | "readStickers" | "writeStickers"> {
  return {
    async readLyrics(id) {
      const t = get().byId[id];
      if (!t) return null;
      if (isCloud()) {
        if (guestLyrics.has(id)) return guestLyrics.get(id) ?? null;
        return t.hasLyrics ? fetchText(await cloud.trackFileUrl(t, "lyrics.lrc")) : null;
      }
      const dir = await trackDir(id);
      const names = (await listEntries(dir)).map((e) => e.name);
      const lrc = names.find((n) => n.toLowerCase() === "lyrics.lrc") ?? names.find((n) => extOf(n) === "lrc");
      return lrc ? readText(dir, lrc) : null;
    },

    async readPlainLyrics(id) {
      const t = get().byId[id];
      if (!t) return null;
      if (isCloud()) return t.hasPlainLyrics ? fetchText(await cloud.trackFileUrl(t, "lyrics.txt")) : null;
      const dir = await trackDir(id);
      return readText(dir, "lyrics.txt").catch(() => null);
    },

    async writeLyrics(id, text, opts) {
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return;
        if (guest()) {
          guestLyrics.set(id, text);
          if (!opts?.quiet) toast("Текст не попал в облако: вход ещё не подтверждён");
          replaceTrack({ ...t, hasLyrics: text != null });
          set({ version: get().version + 1 });
          return;
        }
        guestLyrics.delete(id);
        const rev = Date.now();
        if (text == null) await cloud.removeObjects([`${id}/lyrics.lrc`]);
        else await cloud.uploadObject(`${id}/lyrics.lrc`, text, true);
        await cloud.patchTrackRow(id, { has_lyrics: text != null, rev });
        const cur = get().byId[id] ?? t;
        replaceTrack({ ...cur, hasLyrics: text != null, rev });
        set({ version: get().version + 1 });
        return;
      }
      const dir = await trackDir(id);
      if (text == null) await removeEntry(dir, "lyrics.lrc");
      else await writeFile(dir, "lyrics.lrc", text);
      const t = get().byId[id];
      if (t) replaceTrack({ ...t, hasLyrics: text != null });
      set({ version: get().version + 1 });
      // quiet — текст нашла сама Лира
      if (!opts?.quiet) void get().updateTrack(id, {}, { touch: "lyrics" });
    },

    async readStickers(id) {
      const t = get().byId[id];
      if (!t) return NO_STICKERS;
      try {
        if (isCloud()) {
          const own = await idbGet<string>(stickersKey(id));
          const raw = own ?? (t.stickers ? await fetchText(await cloud.trackFileUrl(t, CLOUD_STICKERS)) : null);
          return raw ? sanitizeStickers(JSON.parse(raw)) : NO_STICKERS;
        }
        if (!t.stickers) return NO_STICKERS;
        const raw = await readText(await trackDir(id), STICKERS_JSON);
        return raw ? sanitizeStickers(JSON.parse(raw)) : NO_STICKERS;
      } catch (e) {
        console.warn("Наклейки не прочитались", id, e);
        return NO_STICKERS;
      }
    },

    async writeStickers(id, items) {
      const t = get().byId[id];
      if (!t) return;
      const file = stickersFile(items);
      const stickers = items.cassette.length || items.vinyl.length ? true : undefined;
      if (guest()) {
        // общая библиотека чужая: наклейки гостя живут только у него
        await idbSet(stickersKey(id), file);
        toldLocal();
        return;
      }
      if (isCloud()) {
        if (stickers) await cloud.uploadObject(`${id}/${CLOUD_STICKERS}`, file, true);
        const fresh: Track = { ...(get().byId[id] ?? t), stickers, rev: Date.now() };
        await cloud.patchTrackRow(id, { rev: fresh.rev, meta: stripRuntime(fresh) });
        if (!stickers) cloud.removeObjects([`${id}/${CLOUD_STICKERS}`]).catch((e) => console.warn(e));
        await idbDel(stickersKey(id)).catch(() => {});
        replaceTrack(fresh);
        return;
      }
      const dir = await trackDir(id);
      if (stickers) await writeFile(dir, STICKERS_JSON, file);
      else await removeEntry(dir, STICKERS_JSON);
      await get().updateTrack(id, { stickers });
    },
  };
}
