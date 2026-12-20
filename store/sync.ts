"use client";
// Лайки, плейлисты и история: главное место — устройство, в облаке — общая копия для своих устройств.
// Сверяемся при открытии, при появлении сети, при возврате в Лиру и после каждой правки.
import { create } from "zustand";
import { mergeLibrary } from "@/lib/library/mergeLibrary";
import { same } from "@/lib/library/mergeShared";
import { removeEntry, writeJSON } from "@/lib/storage/fs";
import { cloudConfigured } from "@/lib/storage/cloud";
import { newKey, readBox, writeBox } from "@/lib/sync/box";
import { readSync, SYNC_JSON, type SyncFile } from "@/lib/sync/file";
import { me, mergeDevices, type DeviceList } from "@/lib/devices/me";
import type { LibraryData } from "@/lib/types";
import { useLibrary } from "./library";
import { flushPendingWrites, writes } from "./library/writes";

type Part = Partial<LibraryData>;
/** Что лежит в облаке: общие лайки и плейлисты и список своих устройств */
type Box = Part & { devices?: DeviceList };

/** Громкость, эквалайзер и кроссфейд у каждого устройства свои */
const partOf = (d: LibraryData): Part => ({
  playlists: d.playlists,
  liked: d.liked,
  history: d.history,
  presets: d.presets,
  artistStyles: d.artistStyles,
  googleFonts: d.googleFonts,
  settings: { defaultStyle: d.settings.defaultStyle } as LibraryData["settings"],
});

interface SyncState {
  on: boolean;
  /** Общий ключ своих устройств: у кого он одинаковый, те и «мои» */
  key: string | null;
  devices: DeviceList;
  busy: boolean;
  /** Когда сверились в последний раз */
  at: number | null;
  failed: boolean;
}
export const useSync = create<SyncState>(() => ({ on: false, key: null, devices: {}, busy: false, at: null, failed: false }));

/** Сказать остальным, что в облаке новое (store/devices.ts) */
let onWrite: () => void = () => {};
export const onSyncWrite = (fn: () => void) => void (onWrite = fn);

let file: SyncFile | null = null;
let root: FileSystemDirectoryHandle | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let again = false;

/**
 * library.json потерялся или испортился, и здесь внезапно пусто — это не «убрал всё»:
 * возвращаем из облака, а не стираем там.
 */
const size = (p: Part) => (p.liked?.length ?? 0) + (p.playlists?.length ?? 0);
const trusted = (base: Part | null, mine: Part) => (base && size(base) > 3 && !size(mine) ? null : base);

async function run() {
  const dir = root;
  if (!file || !dir) return;
  if (useSync.getState().busy) {
    again = true;
    return;
  }
  if (!navigator.onLine) return;
  // данные ещё читаются с диска: пустое не должно уехать в облако
  if (useLibrary.getState().status !== "ready" || writes.libFileLocked) return plan(2000);
  useSync.setState({ busy: true });
  try {
    for (let i = 0; i < 4; i++) {
      const f: SyncFile = file;
      const got = await readBox(f.key, f.base ? f.rev : 0);
      if (root !== dir || file !== f) return;
      const lib = useLibrary.getState();
      const mine = partOf(lib.data);
      const theirs: Box | null = got ? ((got.value as Box | undefined) ?? f.base ?? {}) : null;
      const merged = theirs ? partOf(mergeLibrary(lib.data, theirs, trusted(f.base, mine))) : mine;
      const devices = mergeDevices((f.base as Box | null)?.devices ?? {}, theirs?.devices ?? {});
      const whole: Box = { ...merged, devices };
      let rev = got?.rev ?? 0;
      if (!theirs || !same(whole, theirs)) {
        const put = await writeBox(f.key, rev, whole);
        if (root !== dir || file !== f) return;
        if (put == null) continue; // другое устройство записало раньше — читаем заново
        rev = put;
        onWrite();
      }
      // пока ходили в сеть, здесь могли нажать ещё что-то — эти правки поверх
      const now = useLibrary.getState().data;
      const next = same(partOf(now), mine) ? merged : partOf(mergeLibrary(now, merged, mine));
      if (!same(next, partOf(now)))
        useLibrary.getState().updateData((d) => ({ ...d, ...next, settings: { ...d.settings, defaultStyle: next.settings!.defaultStyle } }), { quiet: true });
      if (!same(next, merged)) again = true;
      // сначала сама библиотека, потом отметка «сверено»: закроют посередине — пришедшее не должно показаться убранным
      flushPendingWrites();
      if (!(await writes.saving)) throw new Error("library.json не записался");
      if (root !== dir || file !== f) return;
      const at = Date.now();
      const moved = rev !== f.rev || !same(f.base, whole);
      file = { version: 1, key: f.key, rev, base: whole, at };
      if (moved) await writeJSON(dir, SYNC_JSON, file);
      useSync.setState({ at, devices, failed: false });
      return;
    }
    again = true;
  } catch (e) {
    console.warn("Синхронизация не прошла", e);
    useSync.setState({ failed: true });
    plan(60_000);
  } finally {
    useSync.setState({ busy: false });
    if (again) {
      again = false;
      plan(2000);
    }
  }
}

function plan(ms: number) {
  if (!file) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void run();
  }, ms);
}

let loading: Promise<void> = Promise.resolve();
const load = () => (loading = read());
async function read() {
  const { root: dir, kind } = useLibrary.getState();
  root = kind === "cloud" ? null : dir;
  file = null;
  const got = root && cloudConfigured ? await readSync(root).catch(() => null) : null;
  if (file || (root !== dir && kind !== "cloud")) return;
  file = got;
  useSync.setState({ on: !!got, key: got?.key ?? null, devices: (got?.base as Box | null)?.devices ?? {}, at: got?.at ?? null, failed: false });
  if (got) plan(800);
}

/** Следить за открытой библиотекой. Возвращает, как перестать. */
export function watchSync() {
  void load();
  const off = useLibrary.subscribe((s, p) => {
    if (s.root !== p.root || s.kind !== p.kind) void load();
    else if (s.data !== p.data && s.status === "ready") plan(3000);
  });
  const back = () => document.visibilityState === "visible" && plan(300);
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", back);
  return () => {
    off();
    window.removeEventListener("online", back);
    document.removeEventListener("visibilitychange", back);
  };
}

/** Общий ключ: заводится, когда подключают первое устройство, и уходит ему при знакомстве. */
export async function turnSyncOn(): Promise<string | null> {
  await loading;
  if (!root || !cloudConfigured) return null;
  if (!file) {
    file = { version: 1, key: newKey(), rev: 0, base: null };
    await writeJSON(root, SYNC_JSON, file);
    useSync.setState({ on: true, key: file.key, devices: {}, at: null, failed: false });
    plan(0);
  }
  return file.key;
}

/** Подключиться к чужому набору: ключ пришёл от другого своего устройства. Здешние лайки не пропадут — сложатся. */
export async function joinSync(key: string) {
  await loading;
  if (!root) throw new Error("Библиотека не открыта");
  if (file?.key === key) return;
  file = { version: 1, key, rev: 0, base: null };
  await writeJSON(root, SYNC_JSON, file);
  useSync.setState({ on: true, key, devices: {}, at: null, failed: false });
  plan(0);
}

/** Свериться сейчас: другое устройство сказало, что у него новое. */
export const syncSoon = () => plan(200);

/** Отключить это устройство. Остальные продолжат сверяться между собой, здесь всё останется как есть. */
export async function turnSyncOff() {
  const f = file;
  file = null;
  useSync.setState({ on: false, key: null, devices: {}, at: null, failed: false });
  if (root) await removeEntry(root, SYNC_JSON);
  if (!f) return;
  try {
    const self = me();
    for (let i = 0; i < 4; i++) {
      const got = await readBox(f.key, 0);
      const box = got?.value as Box | undefined;
      if (!got || !box) break;
      // null — другое устройство записало раньше, читаем заново
      if ((await writeBox(f.key, got.rev, { ...box, devices: { ...box.devices, [self.id]: { ...self, at: Date.now(), gone: true } } })) != null) break;
    }
    onWrite();
  } catch (e) {
    console.warn("Остальные устройства узнают об отключении позже", e);
  }
}
