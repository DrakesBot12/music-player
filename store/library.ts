"use client";
import { create } from "zustand";
import { engine } from "@/lib/audio/engine";
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import { FastAverageColor } from "fast-average-color";
import type { BackgroundSpec, LibraryData, LyricStyle, Playlist, Track, TrackMeta } from "@/lib/types";
import { emptyLibraryData, DEFAULT_SETTINGS } from "@/lib/defaults";
import {
  type StorageKind,
  getSavedRoot,
  requestSavedPermission,
  pickDiskRoot,
  openBrowserRoot,
  forgetRoot,
  readJSONChecked,
  writeJSON,
  writeFile,
  readText,
  removeEntry,
  tryGetFile,
  extOf,
  listEntries,
  getSavedKind,
  saveCloudKind,
} from "@/lib/storage/fs";
import { MemDir } from "@/lib/storage/mem";
import { parseFontInfo, type FontInfo } from "@/lib/fontinfo";
import * as cloud from "@/lib/cloud";
import { isLossless, toM4a } from "@/lib/compress";
import {
  LIBRARY_JSON,
  TRACK_JSON,
  FONTS_DIR,
  scanLibrary,
  scanTrackDir,
  groupFiles,
  importGroup,
  findLooseFiles,
  type LooseFile,
  type ImportGroup,
} from "@/lib/library";
import { toast } from "./ui";
import { dupKey, dupLooseKey } from "@/lib/dupes";
import { logDataDiff, logTracks, openStats, settleStats } from "@/lib/stats";
import { mergeShared, same } from "@/lib/mergeShared";
import { sanitizeStickers, STICKERS_JSON, stickersFile, NO_STICKERS, type Stickers } from "@/lib/stickers";

export type LibStatus = "init" | "need-root" | "need-permission" | "loading" | "ready" | "unsupported";

interface LibState {
  status: LibStatus;
  kind: StorageKind | null;
  root: FileSystemDirectoryHandle | null;
  pendingRoot: FileSystemDirectoryHandle | null;
  tracks: Track[];
  byId: Record<string, Track>;
  data: LibraryData;
  progress: { done: number; total: number } | null;
  importing: { done: number; total: number } | null;
  /** Остановить импорт и удалить всё, что он успел добавить. */
  cancelImport(): void;
  version: number; // растёт при изменении файлов трека (обложка, текст)
  /** В папке нашлись треки не по формату «папка = трек» — спрашиваем, разложить ли. */
  loose: { audioCount: number; lyricsCount: number; items: LooseFile[] } | null;
  /** Разложить найденные файлы по папкам треков (оригиналы убираются после успешного переноса). */
  organizeLoose(): Promise<void>;
  /** «Нет» — больше не спрашивать про эти же файлы. */
  dismissLoose(): void;
  /** После раскладки в папке остались файлы-повторы уже добавленных треков. */
  leftovers: { names: string[]; files: LooseFile[] } | null;
  /** Удалить файлы-повторы с диска. */
  removeLeftovers(): Promise<void>;
  /** Оставить их в папке и больше не предлагать разложить. */
  keepLeftovers(): Promise<void>;

  /** Облако: вошёл владелец — можно менять и удалять. */
  isAdmin: boolean;
  /** Облако: можно ли менять общую библиотеку (локальные библиотеки — всегда). */
  canEdit(): boolean;
  init(): Promise<void>;
  grant(): Promise<void>;
  chooseDisk(): Promise<void>;
  chooseBrowser(): Promise<void>;
  chooseCloud(): Promise<void>;
  switchLibrary(): Promise<void>;
  rescan(): Promise<void>;
  importFiles(files: { file: File; path: string }[], opts?: { sources?: Map<File, LooseFile> }): Promise<void>;
  updateTrack(id: string, patch: Partial<TrackMeta>): Promise<void>;
  /** true — трек удалён; false — не получилось, причина уже показана */
  deleteTrack(id: string): Promise<boolean>;
  /** quiet — не считать это действием пользователя (статистика) */
  updateData(fn: (d: LibraryData) => LibraryData | void, opts?: { quiet?: boolean }): void;
  toggleLike(id: string): void;
  createPlaylist(name: string, ids?: string[]): Playlist;
  addToPlaylist(pid: string, ids: string[]): void;
  readLyrics(id: string): Promise<string | null>;
  /** Текст без таймингов (lyrics.txt), если он есть. */
  readPlainLyrics(id: string): Promise<string | null>;
  /** quiet — не ругаться, если менять нельзя (автопоиск текста у гостя). */
  writeLyrics(id: string, text: string | null, opts?: { quiet?: boolean }): Promise<void>;
  /** false — менять нельзя (гость), об этом уже сказано */
  /** Наклейки на кассете и пластинке трека */
  readStickers(id: string): Promise<Stickers>;
  writeStickers(id: string, items: Stickers): Promise<void>;
  setCover(id: string, blob: Blob): Promise<boolean>;
  setBackgroundFile(id: string, file: File): Promise<boolean>;
  setBackground(id: string, spec: BackgroundSpec | null): Promise<void>;
  setTrackStyle(id: string, style: LyricStyle | undefined): Promise<void>;
}

// ── кэши объектов-URL ──────────────────────────────────────────────
const coverUrls = new Map<string, string>();
const thumbUrls = new Map<string, string>();
const bgUrls = new Map<string, string>();
const audioUrl: { id: string; url: string }[] = [];
const fac = typeof window !== "undefined" ? new FastAverageColor() : null;

function revokeTrackUrls(id: string) {
  for (const m of [coverUrls, thumbUrls, bgUrls]) {
    for (const [k, u] of m) {
      if (k !== id && !k.startsWith(`thumb:${id}`)) continue;
      URL.revokeObjectURL(u);
      m.delete(k);
    }
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** library.json есть, но не читается — не пишем в него, чтобы не затереть (аудит A-06). */
let libFileLocked = false;
/** Общие данные облака не загрузились — не пишем их, чтобы не затереть пустыми (аудит A-07). */
let sharedMissing = false;
let importAbort: AbortController | null = null;

const trackWrites = new Map<string, { timer: ReturnType<typeof setTimeout>; resolve?: () => void; run: () => void }>();
let saveRun: (() => void) | null = null;

/** Записать отложенные track.json и library.json сразу — когда вкладку прячут или закрывают. */
function flushPendingWrites() {
  for (const w of [...trackWrites.values()]) {
    clearTimeout(w.timer);
    w.run();
  }
  if (saveRun) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    const r = saveRun;
    saveRun = null;
    r();
  }
}
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPendingWrites);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flushPendingWrites());
}

const indexKey = (kind: StorageKind) => `msc:index:${kind}`;

// ── облако: что хранится у каждого слушателя отдельно ─────────────
/** Лайки, история и настройки воспроизведения — свои у каждого. */
const CLOUD_LOCAL_KEY = "msc:cloud-local";
/** Свои правки треков у гостя: скрыт ли текст, кэш цветов, а также оформление — видны только ему. */
const CLOUD_OVERLAY_KEY = "msc:cloud-overlay";
/** Мелочи, которые у каждого свои и о которых не надо предупреждать. */
const OVERLAY_FIELDS = ["color", "palette", "lyricsAutoSearched", "lyricsHidden", "tags"] as const;
type Overlay = Record<string, Partial<TrackMeta>>;
let overlay: Overlay = {};
/** Гость поменял общие стили/плейлисты — его версия живёт только у него. */
let guestShared: Partial<cloud.SharedData> = {};
/** Какими были общие данные, когда гость начал их менять, — чтобы видеть и его правки, и новое от владельца. */
let guestBase: Partial<cloud.SharedData> = {};
/** Общие данные как в базе, без правок гостя. */
let pristine: Partial<cloud.SharedData> = {};
/** Тексты, найденные у гостя автопоиском: видны ему до перезагрузки. */
const guestLyrics = new Map<string, string | null>();

/** Когда в последний раз сказали, что правка трека не записалась (чтобы не засыпать сообщениями). */
let trackFailAt = 0;
let deniedAt = 0;
function denied() {
  if (Date.now() - deniedAt < 4000) return;
  deniedAt = Date.now();
  toast("Менять общую библиотеку может только владелец — вход в Настройках");
}

/** В облаке разрешён только текст, поэтому .txt */
const CLOUD_STICKERS = "stickers.txt";
const stickersKey = (id: string) => `stickers:${id}`;

const TOLD_KEY = "lira:local-edits-told";
/** Один раз: гостю объясняем, что его правки — только у него. */
function toldLocal() {
  try {
    if (localStorage.getItem(TOLD_KEY)) return;
    localStorage.setItem(TOLD_KEY, "1");
  } catch {
    return;
  }
  toast("Изменения сохранятся только у вас на этом устройстве. Чтобы поменять для всех, нужен вход владельца — Настройки → Админка", undefined, 9000);
}

function localPart(d: LibraryData) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultStyle, ...settings } = d.settings;
  return { liked: d.liked, history: d.history, settings, guestShared, guestBase };
}

function composeCloudData(shared: Partial<cloud.SharedData> | null, local: Partial<ReturnType<typeof localPart>> | null): LibraryData {
  const e = emptyLibraryData();
  guestShared = { ...local?.guestShared };
  guestBase = { ...local?.guestBase };
  if (shared) {
    pristine = shared;
    // Правки гостя — поверх свежих общих: новые плейлисты владельца видны, свои не теряются.
    const merged = mergeShared(guestBase, guestShared, shared);
    for (const k of Object.keys(guestShared) as (keyof cloud.SharedData)[]) {
      if (same(merged[k], shared[k])) {
        delete guestShared[k];
        delete guestBase[k];
      } else {
        (guestShared as Record<string, unknown>)[k] = merged[k];
        (guestBase as Record<string, unknown>)[k] = shared[k];
      }
    }
  }
  shared = { ...shared, ...guestShared };
  return {
    ...e,
    playlists: shared?.playlists ?? [],
    presets: shared?.presets ?? [],
    artistStyles: shared?.artistStyles ?? {},
    googleFonts: shared?.googleFonts ?? [],
    liked: local?.liked ?? [],
    history: local?.history ?? [],
    settings: { ...e.settings, ...local?.settings, defaultStyle: shared?.defaultStyle ?? e.settings.defaultStyle },
  };
}

const withOverlay = (t: Track): Track => (overlay[t.id] ? { ...t, ...overlay[t.id] } : t);

export const useLibrary = create<LibState>((set, get) => {
  // Аудит A-08: несколько вкладок (или PWA + вкладка) с одной библиотекой.
  // Каждая правка рассылается остальным, и они пишут в файл уже свежие данные,
  // а не свою устаревшую копию.
  const libTag = () => `${get().kind}:${get().root?.name ?? ""}`;
  const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("lira-library") : null;
  channel?.addEventListener("message", (e: MessageEvent<{ tag: string; data: LibraryData; guest: [typeof guestShared, typeof guestBase] }>) => {
    if (get().status !== "ready" || !get().kind || e.data?.tag !== libTag()) return;
    [guestShared, guestBase] = e.data.guest;
    set({ data: e.data.data });
  });

  const trackDir = async (id: string) => {
    const root = get().root;
    if (!root) throw new Error("Библиотека не открыта");
    return root.getDirectoryHandle(id);
  };

  const setTracks = (tracks: Track[]) => {
    const byId: Record<string, Track> = {};
    for (const t of tracks) byId[t.id] = t;
    set({ tracks, byId });
    const kind = get().kind;
    if (kind) idbSet(indexKey(kind), tracks).catch(() => {});
  };

  const replaceTrack = (t: Track) => {
    const tracks = get().tracks.some((x) => x.id === t.id)
      ? get().tracks.map((x) => (x.id === t.id ? t : x))
      : [t, ...get().tracks];
    setTracks(tracks);
  };

  const open = async (root: FileSystemDirectoryHandle, kind: StorageKind) => {
    try {
      await openRoot(root, kind);
    } catch (e) {
      console.warn("Библиотека не открылась", e);
      // Папки нет на месте: library.json прочитать тоже не вышло — не пишем в него до следующего открытия.
      libFileLocked = true;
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
    libFileLocked = false;
    if (got.state === "broken") {
      if (got.text != null) {
        // Битый JSON: откладываем копию и начинаем заново.
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
        const bak = `library.json.bak-${stamp}`;
        await writeFile(root, bak, got.text).then(
          () => toast(`library.json повреждён — копия сохранена в ${bak}, плейлисты и лайки начаты заново`, undefined, 12000),
          () => {
            libFileLocked = true;
            toast("library.json повреждён, а копию сделать не вышло — изменения не сохраняются, чтобы его не затереть", undefined, 12000);
          },
        );
      } else {
        // Не прочитался (например, файл облачной папки без сети) — ничего не трогаем.
        libFileLocked = true;
        toast("library.json не прочитался — плейлисты и лайки не сохраняются, пока не откроете библиотеку заново", undefined, 12000);
      }
    }
    const raw = got.state === "ok" ? got.value : null;
    const data = raw
      ? { ...emptyLibraryData(), ...raw, settings: { ...DEFAULT_SETTINGS, ...raw.settings } }
      : emptyLibraryData();
    set({ data });
    if (cached?.length) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await scan(root);
    set({ status: "ready" });
    void settleStats(get().data.history, get().byId);
  };

  /** Перечитать папку. Ошибку (папки нет, доступ отозван) отдаёт тому, кто позвал. */
  const scan = async (root: FileSystemDirectoryHandle) => {
    set({ progress: { done: 0, total: 0 } });
    try {
      const tracks = await scanLibrary(root, (done, total) => {
        if (done % 10 === 0 || done === total) set({ progress: { done, total } });
      });
      setTracks(tracks);
    } finally {
      set({ progress: null });
    }
    checkLoose();
  };

  const isCloud = () => get().kind === "cloud";

  /** Общие данные не загрузились при открытии — пробуем ещё раз и подставляем их. */
  const reloadShared = async (): Promise<boolean> => {
    try {
      const fresh = await cloud.fetchShared();
      if (!isCloud()) return false;
      sharedMissing = false;
      set({ data: composeCloudData(fresh, localPart(get().data)) });
      return true;
    } catch {
      return false;
    }
  };

  /** Записать общие данные облака, не затирая чужое (аудит A-07). */
  const saveSharedSafe = async (data: LibraryData) => {
    try {
      if (sharedMissing) {
        if (await reloadShared())
          toast("Общие плейлисты и стили загрузились только сейчас — последнюю правку в них повторите, пожалуйста", undefined, 9000);
        else toast("Общие плейлисты и стили ещё не загрузились — правка не сохранена, проверьте интернет");
        return;
      }
      const sent = cloud.sharedPart(data);
      const saved = await cloud.saveShared(sent);
      // Слилось с правками с другого устройства — показываем их.
      const changed = (Object.keys(saved) as (keyof cloud.SharedData)[]).filter((k) => JSON.stringify(saved[k]) !== JSON.stringify(sent[k]));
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
  /** Облако и не владелец: менять общее нельзя. */
  const guest = () => isCloud() && !get().isAdmin;

  /**
   * Владелец вошёл там, где раньше правил как гость. Эти правки видны только здесь, и молча
   * отправлять их всем (или молча стирать) нельзя — спрашиваем.
   */
  const settleGuestEdits = async () => {
    if (!isCloud() || !get().isAdmin || get().status !== "ready" || sharedMissing) return;
    const MINOR = ["color", "palette", "lyricsAutoSearched"];
    const styled = Object.entries(overlay)
      .map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([k]) => !MINOR.includes(k)))] as const)
      .filter(([id, p]) => get().byId[id] && Object.keys(p).length);
    const edited = Object.keys(guestShared).length > 0;
    if (!edited && !styled.length) return;
    const publish = confirm(
      "На этом устройстве есть правки, сделанные до входа: " +
        [edited && "плейлисты или стили", styled.length && `оформление треков (${styled.length})`].filter(Boolean).join(", ") +
        ".\n\nОК — добавить их в общую библиотеку для всех.\nОтмена — убрать их и показать общую библиотеку как есть.",
    );
    const mine = get().data;
    guestShared = {};
    guestBase = {};
    overlay = Object.fromEntries(Object.entries(overlay).map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([k]) => MINOR.includes(k)))]));
    idbSet(CLOUD_OVERLAY_KEY, overlay).catch(() => {});
    if (publish) {
      if (edited) await saveSharedSafe(mine);
      await Promise.all(styled.map(([id, p]) => get().updateTrack(id, p)));
    } else {
      if (edited) set({ data: composeCloudData(pristine, localPart(mine)) });
      if (styled.length) await get().rescan();
    }
    idbSet(CLOUD_LOCAL_KEY, localPart(get().data)).catch(() => {});
  };

  let authWired = false;
  const wireAuth = () => {
    if (authWired || !cloud.cloudConfigured) return;
    authWired = true;
    const client = cloud.sb();
    // владелец — не любая сессия, а та, которую признаёт база (аудит A-03)
    const refresh = async (hasSession: boolean) => {
      set({ isAdmin: hasSession ? await cloud.checkAdmin().catch(() => false) : false });
      await settleGuestEdits();
    };
    client.auth.getSession().then(({ data }) => refresh(!!data.session));
    // внутри onAuthStateChange нельзя ждать запросы supabase (может зависнуть) — откладываем
    client.auth.onAuthStateChange((_e, session) => {
      setTimeout(() => void refresh(!!session), 0);
    });
  };

  const openCloud = async () => {
    set({ root: null, kind: "cloud", status: "loading", pendingRoot: null, loose: null });
    void openStats("cloud", null);
    wireAuth();
    const [cached, local, ov] = await Promise.all([
      idbGet<Track[]>(indexKey("cloud")),
      idbGet<Partial<ReturnType<typeof localPart>>>(CLOUD_LOCAL_KEY),
      idbGet<Overlay>(CLOUD_OVERLAY_KEY),
    ]).catch(() => [null, null, null] as const);
    overlay = ov ?? {};
    let shared: Partial<cloud.SharedData> | null = null;
    sharedMissing = false;
    try {
      shared = await cloud.fetchShared();
    } catch (e) {
      console.warn(e);
      sharedMissing = true;
      toast("Общие плейлисты и стили не загрузились — попробуем снова, когда появится интернет");
      window.addEventListener("online", () => void (sharedMissing && reloadShared()), { once: true });
    }
    set({ data: composeCloudData(shared, local ?? null) });
    if (cached?.length) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await get().rescan();
    set({ status: "ready" });
    void settleStats(get().data.history, get().byId);
    void settleGuestEdits();
  };

  const saveOverlay = (id: string, patch: Partial<TrackMeta>) => {
    overlay = { ...overlay, [id]: { ...overlay[id], ...patch } };
    idbSet(CLOUD_OVERLAY_KEY, overlay).catch(() => {});
  };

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

  return {
    status: "init",
    kind: null,
    root: null,
    pendingRoot: null,
    tracks: [],
    byId: {},
    data: emptyLibraryData(),
    progress: null,
    importing: null,
    loose: null,
    leftovers: null,
    isAdmin: false,
    canEdit: () => !guest(),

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
          await removeEntry(src.dir, src.name);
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
    version: 0,

    async init() {
      if (typeof window === "undefined") return;
      wireAuth();
      // Кто зашёл впервые — сразу видит общую библиотеку; свою папку можно выбрать в Настройках.
      const savedKind = await getSavedKind().catch(() => null);
      if (cloud.cloudConfigured && (savedKind === "cloud" || !savedKind)) return openCloud();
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
          setTracks(tracks.map(withOverlay));
        } catch (e) {
          console.warn(e);
          toast("Не удалось загрузить общую библиотеку — проверьте интернет");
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
      const moved: (typeof groups)[number][] = [];
      let skipped = 0;
      const dupGroups: (typeof groups)[number][] = [];
      let tooBig = 0;
      set({ importing: { done: 0, total: groups.length } });
      for (const g of groups) {
        if (ctrl.signal.aborted) break;
        try {
          let t: Track | "duplicate" | null;
          if (root) t = await importGroup(root, g, isDuplicate);
          else if (g.audio.size > cloud.MAX_FILE_BYTES && !isLossless(g.audio.name)) {
            tooBig++;
            t = null;
          } else t = await importToCloud(g, isDuplicate);
          if (t === "duplicate") {
            skipped++;
            dupGroups.push(g);
          }
          else if (t) {
            added.push(t.id);
            moved.push(g);
            if (!ctrl.signal.aborted) replaceTrack(t);
          }
        } catch (e) {
          console.warn("Импорт не удался", g.audio.name, e);
          if (!root) toast(`«${g.audio.name}» не загрузился: ${(e as Error).message}`);
        }
        set({ importing: { done: added.length + skipped + tooBig, total: groups.length } });
      }

      if (ctrl.signal.aborted && guest()) {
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
          (tooBig ? ` · больше 50 МБ, не загружены: ${tooBig}` : ""),
      );
    },

    cancelImport() {
      importAbort?.abort();
    },

    async updateTrack(id, patch) {
      const t = get().byId[id];
      if (!t) return;
      if (guest()) {
        // Гость меняет только у себя: правки лежат в его «слое» поверх общей библиотеки.
        if (Object.keys(patch).some((k) => !(OVERLAY_FIELDS as readonly string[]).includes(k))) toldLocal();
        replaceTrack({ ...t, ...patch });
        saveOverlay(id, patch);
        return;
      }
      if (isCloud() && overlay[id] && OVERLAY_FIELDS.some((k) => k in patch && overlay[id][k] !== undefined)) {
        // Владелец меняет то, что раньше менял как гость, — его прежнее «своё» больше не нужно.
        const cur = { ...overlay[id] };
        for (const k of OVERLAY_FIELDS) if (k in patch) delete cur[k];
        overlay = { ...overlay, [id]: cur };
        idbSet(CLOUD_OVERLAY_KEY, overlay).catch(() => {});
      }
      // Состояние — сразу (интерфейс отзывается мгновенно), файл — с задержкой,
      // чтобы ползунки не писали track.json 60 раз в секунду.
      replaceTrack({ ...t, ...patch });
      const pending = trackWrites.get(id);
      if (pending) clearTimeout(pending.timer);
      await new Promise<void>((resolve) => {
        const run = async () => {
          trackWrites.delete(id);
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
            await writeJSON(dir, TRACK_JSON, { ...(got.state === "ok" ? got.value : {}), ...stripRuntime(cur), version: 1 });
          } catch (e) {
            console.warn("track.json не записан", id, e);
            // кэш цветов обложки — не правка пользователя, о нём молчим
            const own = Object.keys(patch).some((k) => !["color", "palette", "lyricsAutoSearched"].includes(k));
            if (own && Date.now() - trackFailAt > 10000) toast(`Правки трека не сохранились: ${(e as Error).message}`);
            if (own) trackFailAt = Date.now();
          } finally {
            resolve();
          }
        };
        const timer = setTimeout(run, 350);
        trackWrites.set(id, { timer, resolve, run });
        pending?.resolve?.(); // прошлый вызов поглощён этим — отпускаем его
      });
    },

    async deleteTrack(id) {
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
      else await removeEntry(root, id, true);
      revokeTrackUrls(id);
      logTracks("delete", [get().byId[id]]);
      setTracks(get().tracks.filter((t) => t.id !== id));
      get().updateData((d) => {
        d.liked = d.liked.filter((x) => x !== id);
        d.playlists = d.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((x) => x !== id) }));
      }, { quiet: true });
      return true;
    },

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
            if (!(k in guestShared)) (guestBase as Record<string, unknown>)[k] = pristine[k];
            (guestShared as Record<string, unknown>)[k] = b[k];
          }
          sharedChanged = false;
          toldLocal();
        }
      }
      set({ data: res });
      if (!opts?.quiet) logDataDiff(prev, res, get().byId);
      try {
        channel?.postMessage({ tag: libTag(), data: res, guest: [guestShared, guestBase] });
      } catch {}
      if (saveTimer) clearTimeout(saveTimer);
      const pendingShared = sharedChanged || (saveRun as { shared?: boolean } | null)?.shared === true;
      const run = () => {
        saveRun = null;
        const data = get().data;
        if (get().kind === "cloud") {
          idbSet(CLOUD_LOCAL_KEY, localPart(data)).catch(() => {});
          if (pendingShared) saveSharedSafe(data);
          return;
        }
        const root = get().root;
        if (root && !libFileLocked) writeJSON(root, LIBRARY_JSON, data).catch((e) => console.warn("library.json", e));
      };
      saveRun = Object.assign(run, { shared: pendingShared });
      saveTimer = setTimeout(saveRun, 400);
    },

    toggleLike(id) {
      const liked = get().data.liked.includes(id);
      get().updateData((d) => {
        d.liked = liked ? d.liked.filter((x) => x !== id) : [id, ...d.liked];
      });
      toast(liked ? "Удалено из «Мне нравится»" : "Добавлено в «Мне нравится»", liked ? "heart-off" : "heart");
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

    async readLyrics(id) {
      const t = get().byId[id];
      if (!t) return null;
      if (isCloud()) {
        if (guestLyrics.has(id)) return guestLyrics.get(id) ?? null;
        return t.hasLyrics ? fetchText(cloud.trackFileUrl(t, "lyrics.lrc")) : null;
      }
      const dir = await trackDir(id);
      const names = (await listEntries(dir)).map((e) => e.name);
      const lrc = names.find((n) => n.toLowerCase() === "lyrics.lrc") ?? names.find((n) => extOf(n) === "lrc");
      return lrc ? readText(dir, lrc) : null;
    },

    async readPlainLyrics(id) {
      const t = get().byId[id];
      if (!t) return null;
      if (isCloud()) return t.hasPlainLyrics ? fetchText(cloud.trackFileUrl(t, "lyrics.txt")) : null;
      const dir = await trackDir(id);
      return readText(dir, "lyrics.txt").catch(() => null);
    },

    async writeLyrics(id, text, opts) {
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return;
        if (guest()) {
          guestLyrics.set(id, text);
          if (!opts?.quiet) toast("Текст виден только вам — сохранить в общую библиотеку может только владелец");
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
    },

    async readStickers(id) {
      const t = get().byId[id];
      if (!t) return NO_STICKERS;
      try {
        if (isCloud()) {
          const own = await idbGet<string>(stickersKey(id));
          const raw = own ?? (t.stickers ? await fetchText(cloud.trackFileUrl(t, CLOUD_STICKERS)) : null);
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
        await get().updateTrack(id, { color: undefined });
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
          toast("Файл больше 50 МБ — в общую библиотеку не влезет");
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
});

function stripRuntime(t: Track): TrackMeta {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, audioFile, coverFile, hasLyrics, backgroundFile, hasPlainLyrics, rev, ...meta } = t;
  return meta;
}

async function fetchText(url: string): Promise<string | null> {
  const r = await fetch(url);
  return r.ok ? r.text() : null;
}

/** Облачный импорт: раскладываем трек в памяти общим кодом, потом заливаем файлы. */
async function importToCloud(
  g: ImportGroup,
  isDuplicate: (title: string, artist: string, duration?: number) => boolean,
): Promise<Track | "duplicate" | null> {
  const mem = new MemDir("import");
  const t = await importGroup(mem.asHandle(), g, isDuplicate);
  if (!t || t === "duplicate") return t;
  const dir = await mem.getDirectoryHandle(t.id);
  const small = isLossless(t.audioFile) ? await toM4a(g.audio) : null;
  const audioFile = small ? "audio.m4a" : t.audioFile;
  if ((small ?? g.audio).size > cloud.MAX_FILE_BYTES) throw new Error("файл больше 50 МБ");
  // Слишком большой фон или обложку пропускаем, трек всё равно добавляем.
  const files = dir
    .files()
    .filter((f) => f.name !== TRACK_JSON && f.blob.size <= cloud.MAX_FILE_BYTES)
    .map((f) => ({ name: f.name, blob: f.blob }))
    .filter((f) => !small || f.name !== t.audioFile)
    // наклейки в общую библиотеку кладёт только владелец
    .filter((f) => f.name !== STICKERS_JSON || useLibrary.getState().isAdmin)
    .map((f) => (f.name === STICKERS_JSON ? { name: CLOUD_STICKERS, blob: new Blob([f.blob], { type: "text/plain" }) } : f));
  if (small) files.push({ name: audioFile, blob: small });
  const has = (n?: string) => !!n && files.some((f) => f.name === n);
  const ready: Track = {
    ...t,
    audioFile,
    coverFile: has(t.coverFile) ? t.coverFile : undefined,
    stickers: has(CLOUD_STICKERS) || undefined,
    backgroundFile: has(t.backgroundFile) ? t.backgroundFile : undefined,
    background: t.background?.kind === "file" && !has(t.backgroundFile) ? null : t.background,
  };
  return cloud.createCloudTrack(ready, files, stripRuntime(ready));
}

/** Файл аудио целиком (для авторасшифровки). */
export async function getAudioFile(t: Track): Promise<File | null> {
  if (useLibrary.getState().kind === "cloud") {
    const r = await fetch(cloud.trackFileUrl(t, t.audioFile));
    return r.ok ? new File([await r.blob()], t.audioFile) : null;
  }
  return fileOf(t.id, t.audioFile);
}

const inCloud = () => useLibrary.getState().kind === "cloud";

// ── файлы трека как URL ───────────────────────────────────────────

async function fileOf(id: string, name: string | undefined) {
  if (!name) return null;
  const root = useLibrary.getState().root;
  if (!root) return null;
  try {
    const dir = await root.getDirectoryHandle(id);
    return await tryGetFile(dir, name);
  } catch {
    return null;
  }
}

export async function getCoverUrl(t: Track): Promise<string | null> {
  if (!t.coverFile) return null;
  if (inCloud()) return cloud.trackFileUrl(t, t.coverFile);
  const hit = coverUrls.get(t.id);
  if (hit) return hit;
  const f = await fileOf(t.id, t.coverFile);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  coverUrls.set(t.id, url);
  return url;
}

/** Уменьшенная обложка для списков (кэш в IndexedDB). */
export async function getThumbUrl(t: Track): Promise<string | null> {
  if (!t.coverFile) return null;
  const key = `thumb:${t.id}${t.rev ? `:${t.rev}` : ""}`;
  const hit = thumbUrls.get(key);
  if (hit) return hit;
  let blob = await idbGet<Blob>(key);
  if (!blob) {
    const f = inCloud()
      ? await fetch(cloud.trackFileUrl(t, t.coverFile)).then((r) => (r.ok ? r.blob() : null)).catch(() => null)
      : await fileOf(t.id, t.coverFile);
    if (!f) return null;
    try {
      const bmp = await createImageBitmap(f, { resizeWidth: 160, resizeHeight: 160, resizeQuality: "high" });
      const c = new OffscreenCanvas(160, 160);
      c.getContext("2d")!.drawImage(bmp, 0, 0);
      blob = await c.convertToBlob({ type: "image/webp", quality: 0.85 });
      idbSet(key, blob).catch(() => {});
    } catch {
      blob = f;
    }
  }
  const url = URL.createObjectURL(blob);
  thumbUrls.set(key, url);
  return url;
}

export async function getBackgroundUrl(t: Track): Promise<string | null> {
  if (t.background?.kind !== "file") return null;
  if (inCloud()) return t.backgroundFile ? cloud.trackFileUrl(t, t.backgroundFile) : null;
  const hit = bgUrls.get(t.id);
  if (hit) return hit;
  const f = await fileOf(t.id, t.backgroundFile ?? t.background.file);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  bgUrls.set(t.id, url);
  return url;
}

/** URL аудио. Держим не больше трёх (текущий, следующий при кроссфейде, запас). */
export async function getAudioUrl(t: Track): Promise<string | null> {
  // облако: отдаём адрес — браузер качает и играет по кусочкам
  if (inCloud()) return cloud.trackFileUrl(t, t.audioFile);
  const k = audioUrl.findIndex((a) => a.id === t.id);
  if (k >= 0) {
    // Пригодился — в конец списка: выкидываем давно не нужные, а не давно созданные.
    const [hit] = audioUrl.splice(k, 1);
    audioUrl.push(hit);
    return hit.url;
  }
  const f = await fileOf(t.id, t.audioFile);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  audioUrl.push({ id: t.id, url });
  // 4: прошлый, текущий, следующий (предзагрузка) и запас
  if (audioUrl.length > 4) {
    const old = audioUrl.shift()!;
    const drop = () => {
      // ещё играет или стоит в предзагрузке — отзовём позже
      if (engine.inUse(old.url)) setTimeout(drop, 15000);
      else URL.revokeObjectURL(old.url);
    };
    setTimeout(drop, 15000);
  }
  return url;
}

/** Средний цвет обложки; считаем один раз и сохраняем в track.json. */
export async function getTrackColor(t: Track): Promise<string> {
  if (t.color) return t.color;
  const url = await getThumbUrl(t);
  if (!url || !fac) return "#2a2a2e";
  try {
    const c = await fac.getColorAsync(url, { algorithm: "dominant", ignoredColor: [[255, 255, 255, 255, 30], [0, 0, 0, 255, 30]] });
    const hex = c.hex;
    useLibrary.getState().updateTrack(t.id, { color: hex }).catch(() => {});
    return hex;
  } catch {
    return "#2a2a2e";
  }
}

/**
 * Три разных цвета обложки для живого фона. Обложку уменьшаем до 40×40,
 * раскладываем пиксели по корзинам «оттенок × светлота» и берём самые заметные,
 * заметно непохожие друг на друга. Считаем один раз и сохраняем в track.json.
 */
export async function getTrackPalette(t: Track): Promise<string[]> {
  if (t.palette?.length) return t.palette;
  const fallback = [t.color ?? "#4d7cff"];
  const url = await getThumbUrl(t);
  if (!url) return fallback;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const N = 40;
    const cv = document.createElement("canvas");
    cv.width = cv.height = N;
    const ctx = cv.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    type Bin = { w: number; r: number; g: number; b: number; h: number; l: number };
    const bins = new Map<number, Bin>();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const [h, s, l] = rgbToHsl(r, g, b);
      // совсем белое и чёрное почти не берём — от них фон серый
      const w = (l < 0.07 || l > 0.95 ? 0.05 : 1) * (0.25 + s * s * 3);
      const key = s < 0.12 ? 100 + Math.min(2, Math.floor(l * 3)) : Math.floor(h / 30) * 3 + Math.min(2, Math.floor(l * 3));
      const bin = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0, h, l };
      bin.w += w;
      bin.r += r * w;
      bin.g += g * w;
      bin.b += b * w;
      bins.set(key, bin);
    }
    const ranked = [...bins.values()]
      .filter((x) => x.w > 0)
      .map((x) => {
        const r = x.r / x.w, g = x.g / x.w, b = x.b / x.w;
        const [h, s, l] = rgbToHsl(r, g, b);
        return { w: x.w, r, g, b, h, s, l };
      })
      .sort((a, b) => b.w - a.w);
    const picked: typeof ranked = [];
    const far = (a: (typeof ranked)[0], b: (typeof ranked)[0]) => {
      const dh = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h));
      return (a.s > 0.15 && b.s > 0.15 && dh > 28) || Math.abs(a.l - b.l) > 0.22;
    };
    for (const c of ranked) {
      if (picked.length >= 3) break;
      if (picked.every((p) => far(p, c))) picked.push(c);
    }
    if (!picked.length) return fallback;
    const hex = (r: number, g: number, b: number) =>
      "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
    const out = picked.map((c) => hex(c.r, c.g, c.b));
    // обложка почти однотонная — добираем оттенки светлее и темнее основного
    const k = [1.35, 0.7];
    for (let i = 0; out.length < 3; i++) out.push(hex(picked[0].r * k[i], picked[0].g * k[i], picked[0].b * k[i]));
    useLibrary.getState().updateTrack(t.id, { palette: out }).catch(() => {});
    return out;
  } catch {
    return fallback;
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

// ── свои шрифты из папки fonts/ ───────────────────────────────────
//
// Семейство, жирность и курсив берём из самого файла (lib/fontinfo): вариативный шрифт
// регистрируется с диапазоном жирности, а статичные файлы одного семейства
// (Inter-Thin, Inter-Bold…) собираются в одно семейство с разными начертаниями.

export interface LibraryFont {
  family: string;
  /** «вариативный 100–900», «3 начертания» */
  note: string;
}

interface FontFile {
  key: string;
  name: string;
  info: FontInfo;
  faces: FontFace[];
}
const fontFiles = new Map<string, FontFile>();

function forgetFontFile(key: string) {
  const f = fontFiles.get(key);
  if (!f) return;
  for (const face of f.faces) document.fonts.delete(face);
  fontFiles.delete(key);
}

async function registerFontFile(key: string, name: string, buf: ArrayBuffer) {
  const info = await parseFontInfo(name, buf);
  const desc: FontFaceDescriptors = { weight: info.weight, style: info.style, display: "swap" };
  const faces: FontFace[] = [];
  // Под старым именем (имя файла) тоже: так выбирались свои шрифты раньше, стили не слетят.
  const stem = name.replace(/\.[^.]+$/, "");
  for (const fam of new Set([info.family, stem])) {
    const face = new FontFace(fam, buf, desc);
    await face.load();
    faces.push(face);
  }
  // Подключаем, когда загрузились оба: иначе при ошибке второго первый остался бы без учёта и подключился ещё раз.
  for (const face of faces) document.fonts.add(face);
  fontFiles.set(key, { key, name, info, faces });
}

function summarizeFonts(): LibraryFont[] {
  const fams = new Map<string, FontInfo[]>();
  for (const f of fontFiles.values()) fams.set(f.info.family, [...(fams.get(f.info.family) ?? []), f.info]);
  return [...fams.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([family, infos]) => {
      const v = infos.find((i) => i.variable);
      const range = v ? v.weight.replace(" ", "–") : "";
      const note = v
        ? `вариативный${range && range !== "1–1000" ? ` ${range}` : ""}`
        : infos.length > 1
          ? `начертаний: ${infos.length}`
          : `жирность ${infos[0].weight}${infos[0].style === "italic" ? ", курсив" : ""}`;
      return { family, note };
    });
}

let fontsBusy: Promise<LibraryFont[]> | null = null;

/** Зарегистрировать все свои шрифты и вернуть список семейств. */
export function listLibraryFonts(): Promise<LibraryFont[]> {
  // Параллельные вызовы (оболочка и панель) не должны регистрировать файл дважды.
  fontsBusy ??= scanLibraryFonts().finally(() => (fontsBusy = null));
  return fontsBusy;
}

async function scanLibraryFonts(): Promise<LibraryFont[]> {
  const sources: { key: string; name: string; load: () => Promise<ArrayBuffer> }[] = [];
  if (inCloud()) {
    for (const f of await cloud.listCloudFonts())
      sources.push({ key: f.path, name: f.name, load: () => fetch(f.url).then((r) => r.arrayBuffer()) });
  } else {
    const root = useLibrary.getState().root;
    if (!root) return [];
    const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
    for (const e of await listEntries(dir)) {
      if (e.kind !== "file" || !["ttf", "otf", "woff", "woff2"].includes(extOf(e.name))) continue;
      sources.push({ key: e.name, name: e.name, load: async () => (await (e as FileSystemFileHandle).getFile()).arrayBuffer() });
    }
  }
  const keys = new Set(sources.map((s) => s.key));
  for (const k of [...fontFiles.keys()]) if (!keys.has(k)) forgetFontFile(k);
  for (const src of sources) {
    if (fontFiles.has(src.key)) continue;
    try {
      await registerFontFile(src.key, src.name, await src.load());
    } catch (err) {
      console.warn("Шрифт не загрузился", src.name, err);
    }
  }
  return summarizeFonts();
}

export async function addLibraryFont(file: File) {
  if (inCloud()) {
    if (!useLibrary.getState().canEdit()) return denied();
    forgetFontFile(await cloud.uploadCloudFont(file));
    return;
  }
  const root = useLibrary.getState().root;
  if (!root) return;
  const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
  await writeFile(dir, file.name, file);
  forgetFontFile(file.name); // файл с тем же именем заменён — перечитать
}

/** Удалить своё семейство целиком: все его файлы (вариативный и статичные). */
export async function removeLibraryFont(family: string): Promise<boolean> {
  const files = [...fontFiles.values()].filter((f) => f.info.family === family);
  if (!files.length) return false;
  if (inCloud()) {
    if (!useLibrary.getState().canEdit()) {
      denied();
      return false;
    }
    await cloud.removeObjects(files.map((f) => f.key));
  } else {
    const root = useLibrary.getState().root;
    if (!root) return false;
    const dir = await root.getDirectoryHandle(FONTS_DIR, { create: true });
    for (const f of files) await removeEntry(dir, f.name);
  }
  for (const f of files) forgetFontFile(f.key);
  return true;
}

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
