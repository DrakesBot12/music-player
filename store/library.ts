"use client";
import { create } from "zustand";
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
  readJSON,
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
  deleteTrack(id: string): Promise<void>;
  updateData(fn: (d: LibraryData) => LibraryData | void): void;
  toggleLike(id: string): void;
  createPlaylist(name: string, ids?: string[]): Playlist;
  addToPlaylist(pid: string, ids: string[]): void;
  readLyrics(id: string): Promise<string | null>;
  /** Текст без таймингов (lyrics.txt), если он есть. */
  readPlainLyrics(id: string): Promise<string | null>;
  /** quiet — не ругаться, если менять нельзя (автопоиск текста у гостя). */
  writeLyrics(id: string, text: string | null, opts?: { quiet?: boolean }): Promise<void>;
  setCover(id: string, blob: Blob): Promise<void>;
  setBackgroundFile(id: string, file: File): Promise<void>;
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
const OVERLAY_FIELDS = ["color", "palette", "lyricsAutoSearched", "lyricsHidden"] as const;
type Overlay = Record<string, Partial<TrackMeta>>;
let overlay: Overlay = {};
/** Гость поменял общие стили/плейлисты — его версия живёт только у него. */
let guestShared: Partial<cloud.SharedData> = {};
/** Тексты, найденные у гостя автопоиском: видны ему до перезагрузки. */
const guestLyrics = new Map<string, string | null>();

let deniedAt = 0;
function denied() {
  if (Date.now() - deniedAt < 4000) return;
  deniedAt = Date.now();
  toast("Менять общую библиотеку может только владелец — вход в Настройках");
}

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
  return { liked: d.liked, history: d.history, settings, guestShared };
}

function composeCloudData(shared: Partial<cloud.SharedData> | null, local: Partial<ReturnType<typeof localPart>> | null): LibraryData {
  const e = emptyLibraryData();
  guestShared = local?.guestShared ?? {};
  // правки гостя поверх общих — у него на устройстве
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
    set({ root, kind, status: "loading", pendingRoot: null });
    const cached = await idbGet<Track[]>(indexKey(kind));
    const raw = await readJSON<LibraryData>(root, LIBRARY_JSON);
    const data = raw
      ? { ...emptyLibraryData(), ...raw, settings: { ...DEFAULT_SETTINGS, ...raw.settings } }
      : emptyLibraryData();
    set({ data });
    if (cached?.length) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await get().rescan();
    set({ status: "ready" });
  };

  const isCloud = () => get().kind === "cloud";
  /** Облако и не владелец: менять общее нельзя. */
  const guest = () => isCloud() && !get().isAdmin;

  let authWired = false;
  const wireAuth = () => {
    if (authWired || !cloud.cloudConfigured) return;
    authWired = true;
    const client = cloud.sb();
    client.auth.getSession().then(({ data }) => set({ isAdmin: !!data.session }));
    client.auth.onAuthStateChange((_e, session) => set({ isAdmin: !!session }));
  };

  const openCloud = async () => {
    set({ root: null, kind: "cloud", status: "loading", pendingRoot: null, loose: null });
    wireAuth();
    const [cached, local, ov] = await Promise.all([
      idbGet<Track[]>(indexKey("cloud")),
      idbGet<Partial<ReturnType<typeof localPart>>>(CLOUD_LOCAL_KEY),
      idbGet<Overlay>(CLOUD_OVERLAY_KEY),
    ]).catch(() => [null, null, null] as const);
    overlay = ov ?? {};
    let shared: Partial<cloud.SharedData> | null = null;
    try {
      shared = await cloud.fetchShared();
    } catch (e) {
      console.warn(e);
    }
    set({ data: composeCloudData(shared, local ?? null) });
    if (cached?.length) {
      setTracks(cached);
      set({ status: "ready" });
    }
    await get().rescan();
    set({ status: "ready" });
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
      const h = await openBrowserRoot();
      await open(h, "browser");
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
      set({ progress: { done: 0, total: 0 } });
      const tracks = await scanLibrary(root, (done, total) => {
        if (done % 10 === 0 || done === total) set({ progress: { done, total } });
      });
      setTracks(tracks);
      set({ progress: null });
      checkLoose();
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
          else if (g.audio.size > cloud.MAX_FILE_BYTES) {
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
      // Раскладка папки: оригиналы убираем только теперь, когда все копии записаны.
      if (opts?.sources && root) {
        const dirs = new Set<FileSystemDirectoryHandle>();
        for (const g of moved) {
          for (const f of [g.audio, g.cover, g.lyrics, g.background, g.meta]) {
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
          const own = [g.audio, g.cover, g.lyrics, g.background, g.meta].map((f) => f && srcMap.get(f)).filter((x): x is LooseFile => !!x);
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
            const meta = (await readJSON<TrackMeta>(dir, TRACK_JSON)) ?? ({} as TrackMeta);
            await writeJSON(dir, TRACK_JSON, { ...meta, ...stripRuntime(cur), version: 1 });
          } catch (e) {
            console.warn("track.json не записан", id, e);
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
      if (guest()) return denied();
      if (isCloud()) {
        try {
          await cloud.deleteCloudTrack(id);
        } catch (e) {
          toast((e as Error).message);
          return;
        }
      } else if (!root) return;
      else await removeEntry(root, id, true);
      revokeTrackUrls(id);
      setTracks(get().tracks.filter((t) => t.id !== id));
      get().updateData((d) => {
        d.liked = d.liked.filter((x) => x !== id);
        d.playlists = d.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((x) => x !== id) }));
      });
    },

    updateData(fn) {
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
            if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) (guestShared as Record<string, unknown>)[k] = b[k];
          }
          sharedChanged = false;
          toldLocal();
        }
      }
      set({ data: res });
      if (saveTimer) clearTimeout(saveTimer);
      const pendingShared = sharedChanged || (saveRun as { shared?: boolean } | null)?.shared === true;
      const run = () => {
        saveRun = null;
        const data = get().data;
        if (get().kind === "cloud") {
          idbSet(CLOUD_LOCAL_KEY, localPart(data)).catch(() => {});
          if (pendingShared) cloud.saveShared(cloud.sharedPart(data)).catch((e) => toast((e as Error).message));
          return;
        }
        const root = get().root;
        if (root) writeJSON(root, LIBRARY_JSON, data).catch((e) => console.warn("library.json", e));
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

    async setCover(id, blob) {
      if (guest()) return denied();
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return;
        const name = blob.type.includes("png") ? "cover.png" : blob.type.includes("webp") ? "cover.webp" : "cover.jpg";
        if (t.coverFile && t.coverFile !== name) await cloud.removeObjects([`${id}/${t.coverFile}`]);
        await cloud.uploadObject(`${id}/${name}`, blob, true);
        const fresh: Track = { ...t, coverFile: name, rev: Date.now(), color: undefined, palette: undefined };
        await cloud.patchTrackRow(id, { cover_file: name, rev: fresh.rev, meta: stripRuntime(fresh) });
        revokeTrackUrls(id);
        replaceTrack(fresh);
        set({ version: get().version + 1 });
        return;
      }
      const dir = await trackDir(id);
      const t = get().byId[id];
      if (t?.coverFile) await removeEntry(dir, t.coverFile);
      const name = blob.type.includes("png") ? "cover.png" : blob.type.includes("webp") ? "cover.webp" : "cover.jpg";
      await writeFile(dir, name, blob);
      revokeTrackUrls(id);
      await idbDel(`thumb:${id}`);
      const fresh = await scanTrackDir(dir);
      if (fresh) {
        replaceTrack({ ...fresh, color: undefined });
        await get().updateTrack(id, { color: undefined });
      }
      set({ version: get().version + 1 });
    },

    async setBackgroundFile(id, file) {
      if (guest()) return denied();
      if (isCloud()) {
        const t = get().byId[id];
        if (!t) return;
        if (file.size > cloud.MAX_FILE_BYTES) return toast("Файл больше 50 МБ — в общую библиотеку не влезет");
        const name = `background.${extOf(file.name) || "mp4"}`;
        if (t.backgroundFile && t.backgroundFile !== name) await cloud.removeObjects([`${id}/${t.backgroundFile}`]);
        await cloud.uploadObject(`${id}/${name}`, file, true);
        const media = file.type.startsWith("image/") ? "image" : "video";
        const fresh: Track = { ...t, backgroundFile: name, background: { kind: "file", file: name, media }, rev: Date.now() };
        await cloud.patchTrackRow(id, { background_file: name, rev: fresh.rev, meta: stripRuntime(fresh) });
        revokeTrackUrls(id);
        replaceTrack(fresh);
        set({ version: get().version + 1 });
        return;
      }
      const dir = await trackDir(id);
      const t = get().byId[id];
      if (t?.backgroundFile) await removeEntry(dir, t.backgroundFile);
      const name = `background.${extOf(file.name) || "mp4"}`;
      await writeFile(dir, name, file);
      revokeTrackUrls(id);
      const media = file.type.startsWith("image/") ? "image" : "video";
      await get().updateTrack(id, { background: { kind: "file", file: name, media } });
      const fresh = await scanTrackDir(dir);
      if (fresh) replaceTrack(fresh);
      set({ version: get().version + 1 });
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
        await cloud.removeObjects([`${id}/${t.backgroundFile}`]);
        await cloud.patchTrackRow(id, { background_file: null });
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
  // Слишком большой фон или обложку пропускаем, трек всё равно добавляем.
  const files = dir
    .files()
    .filter((f) => f.name !== TRACK_JSON && f.blob.size <= cloud.MAX_FILE_BYTES)
    .map((f) => ({ name: f.name, blob: f.blob }));
  const has = (n?: string) => !!n && files.some((f) => f.name === n);
  const ready: Track = {
    ...t,
    coverFile: has(t.coverFile) ? t.coverFile : undefined,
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
  const hit = audioUrl.find((a) => a.id === t.id);
  if (hit) return hit.url;
  const f = await fileOf(t.id, t.audioFile);
  if (!f) return null;
  const url = URL.createObjectURL(f);
  audioUrl.push({ id: t.id, url });
  // 4: прошлый, текущий, следующий (предзагрузка) и запас
  if (audioUrl.length > 4) {
    const old = audioUrl.shift()!;
    setTimeout(() => URL.revokeObjectURL(old.url), 15000);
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
    document.fonts.add(face);
    faces.push(face);
  }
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
