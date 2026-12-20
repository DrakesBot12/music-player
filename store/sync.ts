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
import type { LibraryData } from "@/lib/types";
import { useLibrary } from "./library";
import { writes } from "./library/writes";

type Part = Partial<LibraryData>;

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
  busy: boolean;
  /** Когда сверились в последний раз */
  at: number | null;
  failed: boolean;
}
export const useSync = create<SyncState>(() => ({ on: false, busy: false, at: null, failed: false }));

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
      const theirs = got ? ((got.value as Part | undefined) ?? f.base ?? {}) : null;
      const merged = theirs ? partOf(mergeLibrary(lib.data, theirs, trusted(f.base, mine))) : mine;
      let rev = got?.rev ?? 0;
      if (!theirs || !same(merged, theirs)) {
        const put = await writeBox(f.key, rev, merged);
        if (root !== dir || file !== f) return;
        if (put == null) continue; // другое устройство записало раньше — читаем заново
        rev = put;
      }
      // пока ходили в сеть, здесь могли нажать ещё что-то — эти правки поверх
      const now = useLibrary.getState().data;
      const next = same(partOf(now), mine) ? merged : partOf(mergeLibrary(now, merged, mine));
      if (!same(next, partOf(now)))
        useLibrary.getState().updateData((d) => ({ ...d, ...next, settings: { ...d.settings, defaultStyle: next.settings!.defaultStyle } }), { quiet: true });
      if (!same(next, merged)) again = true;
      const at = Date.now();
      const moved = rev !== f.rev || !same(f.base, merged);
      file = { version: 1, key: f.key, rev, base: merged, at };
      if (moved) await writeJSON(dir, SYNC_JSON, file);
      useSync.setState({ at, failed: false });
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

async function load() {
  const { root: dir, kind } = useLibrary.getState();
  root = kind === "cloud" ? null : dir;
  file = null;
  const got = root && cloudConfigured ? await readSync(root).catch(() => null) : null;
  if (root !== dir && kind !== "cloud") return;
  file = got;
  useSync.setState({ on: !!got, at: got?.at ?? null, failed: false });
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

/** Включить (если ещё не включена) и вернуть ключ — он уезжает на телефон вместе с музыкой. */
export async function turnSyncOn(): Promise<string | null> {
  if (!root || !cloudConfigured) return null;
  if (!file) {
    file = { version: 1, key: newKey(), rev: 0, base: null };
    await writeJSON(root, SYNC_JSON, file);
    useSync.setState({ on: true, at: null, failed: false });
    plan(0);
  }
  return file.key;
}

/** Выключить здесь. Остальные устройства продолжат сверяться между собой. */
export async function turnSyncOff() {
  file = null;
  useSync.setState({ on: false, at: null, failed: false });
  if (root) await removeEntry(root, SYNC_JSON);
}

