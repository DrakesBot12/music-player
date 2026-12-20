"use client";
// Открытие облака, вход владельца и запись общих данных. Без входа облако закрыто.
import {
  delMany as idbDelMany,
  get as idbGet,
  set as idbSet,
} from "idb-keyval";
import type { LibraryData, Track, TrackMeta } from "@/lib/types";
import * as cloud from "@/lib/storage/cloud";
import { toast } from "../ui";
import { openStats, settleStats } from "@/lib/stats/folder";
import { type Core, indexKey, thumbKey } from "./core";
import {
  own,
  localPart,
  composeCloudData,
  CLOUD_LOCAL_KEY,
  CLOUD_OVERLAY_KEY,
  type Overlay,
} from "./guest";

export function makeCloud({ set, get, setTracks, isCloud }: Core) {
  /** Общие данные не загрузились при открытии — пробуем ещё раз и подставляем их. */
  const reloadShared = async (): Promise<boolean> => {
    try {
      const fresh = await cloud.fetchShared();
      if (!isCloud()) return false;
      own.sharedMissing = false;
      set({ data: composeCloudData(fresh, localPart(get().data)) });
      return true;
    } catch {
      return false;
    }
  };

  /** Записать общие данные облака, не затирая чужое (аудит A-07). */
  const saveSharedSafe = async (data: LibraryData) => {
    try {
      if (own.sharedMissing) {
        if (await reloadShared())
          toast(
            "Плейлисты и стили загрузились только сейчас — последнюю правку в них повторите, пожалуйста",
            undefined,
            9000,
          );
        else
          toast(
            "Плейлисты и стили ещё не загрузились — правка не сохранена, проверьте интернет",
          );
        return;
      }
      const sent = cloud.sharedPart(data);
      const saved = await cloud.saveShared(sent);
      // Слилось с правками с другого устройства — показываем их.
      const changed = (Object.keys(saved) as (keyof cloud.SharedData)[]).filter(
        (k) => JSON.stringify(saved[k]) !== JSON.stringify(sent[k]),
      );
      if (!changed.length) return;
      const d = structuredClone(get().data);
      for (const k of changed) {
        if (k === "defaultStyle") {
          if (saved.defaultStyle) d.settings.defaultStyle = saved.defaultStyle;
        } else (d as unknown as Record<string, unknown>)[k] = saved[k];
      }
      set({ data: d });
    } catch (e) {
      toast((e as Error).message);
    }
  };

  /**
   * На устройстве есть правки, которых нет в облаке (меняли без связи). Молча отправлять
   * их туда или молча стирать нельзя — спрашиваем.
   */
  const settleGuestEdits = async () => {
    if (
      !isCloud() ||
      !get().isAdmin ||
      get().status !== "ready" ||
      own.sharedMissing
    )
      return;
    const MINOR = ["color", "palette", "lyricsAutoSearched"];
    const styled = Object.entries(own.overlay)
      .map(
        ([id, p]) =>
          [
            id,
            Object.fromEntries(
              Object.entries(p).filter(([k]) => !MINOR.includes(k)),
            ),
          ] as const,
      )
      .filter(([id, p]) => get().byId[id] && Object.keys(p).length);
    const edited = Object.keys(own.guestShared).length > 0;
    if (!edited && !styled.length) return;
    const publish = confirm(
      "На этом устройстве есть правки, которых нет в облаке: " +
        [
          edited && "плейлисты или стили",
          styled.length && `оформление треков (${styled.length})`,
        ]
          .filter(Boolean)
          .join(", ") +
        ".\n\nОК — добавить их в облако.\nОтмена — убрать их и показать облако как есть.",
    );
    const mine = get().data;
    own.guestShared = {};
    own.guestBase = {};
    own.overlay = Object.fromEntries(
      Object.entries(own.overlay).map(([id, p]) => [
        id,
        Object.fromEntries(
          Object.entries(p).filter(([k]) => MINOR.includes(k)),
        ),
      ]),
    );
    idbSet(CLOUD_OVERLAY_KEY, own.overlay).catch(() => {});
    if (publish) {
      if (edited) await saveSharedSafe(mine);
      await Promise.all(styled.map(([id, p]) => get().updateTrack(id, p)));
    } else {
      if (edited)
        set({ data: composeCloudData(own.pristine, localPart(mine)) });
      if (styled.length) await get().rescan();
    }
    idbSet(CLOUD_LOCAL_KEY, localPart(get().data)).catch(() => {});
  };

  /** Вышли или входа не было: забываем список, обложки и адреса файлов, которые успели запомнить. */
  const forgetCloud = async () => {
    const cached = await idbGet<Track[]>(indexKey("cloud")).catch(() => null);
    await cloud.forgetLinks();
    if (cached)
      await idbDelMany([indexKey("cloud"), ...cached.map(thumbKey)]).catch(
        () => {},
      );
  };

  const closeCloud = async () => {
    await get().switchLibrary();
    await forgetCloud();
  };

  let authWired = false;

  const wireAuth = () => {
    if (authWired || !cloud.cloudConfigured) return;
    authWired = true;
    // вход был — облако нужно сразу; не было — подпишемся, когда его подгрузит вход владельца
    if (cloud.signedIn()) void cloud.sb();
    cloud.whenLoaded((client) => {
      // владелец — не любая сессия, а та, которую признаёт база (аудит A-03)
      const refresh = async () => {
        const owner = cloud.signedIn()
          ? await cloud.checkAdmin().catch(() => null)
          : false;
        if (owner === null) return; // нет сети — это ещё не «вышел»
        set({ isAdmin: owner });
        if (!owner && isCloud()) return closeCloud();
        await settleGuestEdits();
      };
      client.auth.getSession().then(refresh);
      window.addEventListener(
        "online",
        () => void (!get().isAdmin && refresh()),
      );
      // внутри onAuthStateChange нельзя ждать запросы supabase (может зависнуть) — откладываем
      client.auth.onAuthStateChange(() => {
        setTimeout(() => void refresh(), 0);
      });
    });
  };

  const openCloud = async () => {
    set({
      root: null,
      kind: "cloud",
      status: "loading",
      pendingRoot: null,
      loose: null,
    });
    void openStats("cloud", null);
    wireAuth();
    const [cached, local, ov] = await Promise.all([
      idbGet<Track[]>(indexKey("cloud")),
      idbGet<Partial<ReturnType<typeof localPart>>>(CLOUD_LOCAL_KEY),
      idbGet<Overlay>(CLOUD_OVERLAY_KEY),
    ]).catch(() => [null, null, null] as const);
    own.overlay = ov ?? {};
    let shared: Partial<cloud.SharedData> | null = null;
    own.sharedMissing = false;
    try {
      shared = await cloud.fetchShared();
    } catch (e) {
      console.warn(e);
      own.sharedMissing = true;
      toast(
        "Плейлисты и стили не загрузились — попробуем снова, когда появится интернет",
      );
      window.addEventListener(
        "online",
        () => void (own.sharedMissing && reloadShared()),
        { once: true },
      );
    }
    // пока грузили, вход мог не подтвердиться — облако уже закрыто
    if (!isCloud()) return;
    set({ data: composeCloudData(shared, local ?? null) });
    if (cached?.length) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await get().rescan();
    if (!isCloud()) return;
    set({ status: "ready" });
    void settleStats(get().data.history, get().byId);
    void settleGuestEdits();
  };

  const saveOverlay = (id: string, patch: Partial<TrackMeta>) => {
    own.overlay = { ...own.overlay, [id]: { ...own.overlay[id], ...patch } };
    idbSet(CLOUD_OVERLAY_KEY, own.overlay).catch(() => {});
  };

  return { saveSharedSafe, wireAuth, openCloud, forgetCloud, saveOverlay };
}
export type CloudSide = ReturnType<typeof makeCloud>;
