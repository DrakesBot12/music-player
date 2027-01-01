"use client";
// Лайки, плейлисты и история: главное место — устройство, в облаке — общая копия для своих устройств.
// Сверяемся при открытии, при появлении сети, при возврате в Лиру и после каждой правки.
import { create } from "zustand";
import { mergeLibrary } from "@/lib/library/mergeLibrary";
import { same } from "@/lib/library/mergeShared";
import { backupLibrary } from "@/lib/library/backup";
import { readJSONChecked, removeEntry, writeJSON } from "@/lib/storage/fs";
import { cloudConfigured } from "@/lib/storage/cloud";
import { dropBox, newKey, readBox, writeBox } from "@/lib/sync/box";
import { mergeDrops, settleDrops, toAsk, type Drop, type Drops } from "@/lib/sync/drops";
import { readSync, SYNC_JSON, type SyncFile } from "@/lib/sync/file";
import { leaveNote, readNote } from "@/lib/sync/moved";
import { myPub } from "@/lib/devices/identity";
import { markOf } from "@/lib/devices/marks";
import { me, mergeDevices, type Device, type DeviceList } from "@/lib/devices/me";
import { emptyLibraryData } from "@/lib/defaults";
import type { LibraryData, Track } from "@/lib/types";
import { useLibrary } from "./library";
import { flushPendingWrites, writes } from "./library/writes";
import { toast } from "./ui";

type Part = Partial<LibraryData>;
/** Что лежит в облаке: общие лайки и плейлисты и список своих устройств */
type Box = Part & { devices?: DeviceList; drops?: Drops };

/** Громкость, эквалайзер и кроссфейд у каждого устройства свои */
const partOf = (d: LibraryData): Part => ({
  playlists: d.playlists,
  liked: d.liked,
  disliked: d.disliked,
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
  /** Удалили везде на другом устройстве, а здесь песни ещё есть: ждут ответа */
  drops: Drop[];
  /** Что было до подключения: можно вернуть */
  before: SyncFile["before"] | null;
}
const OFF = { on: false, key: null, devices: {}, at: null, failed: false, drops: [], before: null };
export const useSync = create<SyncState>(() => ({ ...OFF, busy: false }));

/** Есть другие подключённые устройства */
export const withOthers = (s: Pick<SyncState, "on" | "devices">) => s.on && Object.values(s.devices).some((d) => !d.gone && d.id !== me().id);

/** Сказать остальным, что в облаке новое (store/devices.ts) */
let onWrite: () => void = () => {};
export const onSyncWrite = (fn: () => void) => void (onWrite = fn);

let file: SyncFile | null = null;
let root: FileSystemDirectoryHandle | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let again = false;

/** Было много, и вдруг пусто — это не «убрал всё»: возвращаем из облака, а не стираем там. */
const size = (p: Part) => (p.liked?.length ?? 0) + (p.disliked?.length ?? 0) + (p.playlists?.length ?? 0);
const trusted = (base: Part | null, mine: Part) => (writes.libLost || (base && size(base) > 3 && !size(mine)) ? null : base);

/** Под каким ключом в этот запуск уже смотрели, не переехали ли остальные */
let looked = "";
/** Остальные сменили ключ: идём за ними или, если отключили нас, остаёмся одни. true — так и было */
async function follow(f: SyncFile, dir: FileSystemDirectoryHandle): Promise<boolean> {
  const note = await readNote(f.key, (f.base as Box | null)?.devices ?? {});
  looked = f.key;
  if (!note || root !== dir || file !== f) return false;
  if (note.key) {
    file = { ...f, key: note.key, rev: 0 };
    await writeJSON(dir, SYNC_JSON, file);
    useSync.setState({ key: note.key });
    again = true;
    return true;
  }
  file = null;
  useSync.setState(OFF);
  await removeEntry(dir, SYNC_JSON);
  toast(`Это устройство отключили с «${note.by}». Музыка, лайки и плейлисты остались здесь. Подключить снова можно по QR-коду`, undefined, 15_000);
  return true;
}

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
      if (looked !== f.key && (await follow(f, dir))) return;
      const got = await readBox(f.key, f.base && !writes.libLost ? f.rev : 0);
      if (!got && (await follow(f, dir))) return;
      const pub = await myPub().catch(() => undefined);
      if (root !== dir || file !== f) return;
      const lib = useLibrary.getState();
      const mine = partOf(lib.data);
      const theirs: Box | null = got ? ((got.value as Box | undefined) ?? f.base ?? {}) : null;
      const merged = theirs ? partOf(mergeLibrary(lib.data, theirs, trusted(f.base, mine))) : mine;
      const was = f.base as Box | null;
      const devices = mergeDevices(was?.devices ?? {}, theirs?.devices ?? {}, pub);
      const drops = mergeDrops(was?.drops, f.drops, theirs?.drops);
      const whole: Box = { ...merged, devices, ...(Object.keys(drops).length ? { drops } : null) };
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
      const fresh = was && Object.values(devices).find((d) => d.id !== me().id && !d.gone && (was.devices?.[d.id]?.gone ?? true));
      let { before } = f;
      // копия одна на каждое новое устройство: следующая сверка с ним же не должна её затереть, а пустую хранить незачем
      if (fresh && before?.id !== fresh.id && size(partOf(now)) && !same(next, partOf(now))) before = { file: await backupLibrary(dir, JSON.stringify(now, null, 2)), at: Date.now(), way: "out", id: fresh.id, name: fresh.name };
      if (root !== dir || file !== f) return;
      if (!same(next, partOf(now)))
        useLibrary.getState().updateData((d) => ({ ...d, ...next, settings: { ...d.settings, defaultStyle: next.settings!.defaultStyle } }), { quiet: true });
      if (!same(next, merged)) again = true;
      // сначала сама библиотека, потом отметка «сверено»: закроют посередине — пришедшее не должно показаться убранным
      flushPendingWrites();
      if (!(await writes.saving)) throw new Error("library.json не записался");
      if (root !== dir || file !== f) return;
      const at = Date.now();
      const moved = rev !== f.rev || !same(f.base, whole) || before !== f.before;
      file = { version: 1, key: f.key, rev, base: whole, at, before };
      writes.libLost = false;
      if (moved) await writeJSON(dir, SYNC_JSON, file);
      useSync.setState({ at, devices, failed: false, drops: toAsk(drops, useLibrary.getState().byId), before: before ?? null });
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
export const syncLoaded = () => loading;
const load = () => (loading = read());
async function read() {
  const { root: dir, kind } = useLibrary.getState();
  root = kind === "cloud" ? null : dir;
  file = null;
  const got = root && cloudConfigured ? await readSync(root).catch(() => null) : null;
  if (file || (root !== dir && kind !== "cloud")) return;
  file = got;
  useSync.setState({ ...OFF, on: !!got, key: got?.key ?? null, devices: (got?.base as Box | null)?.devices ?? {}, at: got?.at ?? null, before: got?.before ?? null });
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
    useSync.setState({ ...OFF, on: true, key: file.key });
    plan(0);
  }
  return file.key;
}

/** Подключиться к чужому набору: ключ пришёл от другого своего устройства. Здешние лайки не пропадут — сложатся. */
export async function joinSync(key: string, host: Device) {
  await loading;
  if (!root) throw new Error("Библиотека не открыта");
  if (file?.key === key) return;
  if (file) await turnSyncOff();
  const { data } = useLibrary.getState();
  // сложенное обратно не разделить, поэтому сначала копия
  const before: SyncFile["before"] = size(data) ? { file: await backupLibrary(root, JSON.stringify(data, null, 2)), at: Date.now(), way: "in", id: host.id, name: host.name } : undefined;
  file = { version: 1, key, rev: 0, base: null, before };
  await writeJSON(root, SYNC_JSON, file);
  useSync.setState({ ...OFF, on: true, key, before: before ?? null });
  plan(0);
}

/** Свериться сейчас: другое устройство сказало, что у него новое. */
export const syncSoon = () => plan(200);

/** Отключить это устройство. Остальные продолжат сверяться между собой, здесь всё останется как есть. */
export async function turnSyncOff() {
  const f = file;
  file = null;
  useSync.setState(OFF);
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

/**
 * Отключить другое устройство, даже потерянное: остальные переходят на новый ключ, а у него остаётся старый,
 * под которым больше ничего нет. Нужен интернет.
 */
export async function disconnect(id: string) {
  while (useSync.getState().busy) await new Promise((ok) => setTimeout(ok, 100));
  const f = file;
  const dir = root;
  if (!f || !dir) return;
  useSync.setState({ busy: true });
  try {
    const was = f.base as Box | null;
    const box = ((await readBox(f.key, 0))?.value as Box | undefined) ?? was ?? {};
    const devices = mergeDevices(was?.devices ?? {}, box.devices ?? {}, await myPub());
    if (devices[id]) devices[id] = { ...devices[id], at: Date.now(), gone: true };
    const key = newKey();
    if ((await writeBox(key, 0, { ...box, devices })) == null) throw new Error("Новая коробка не записалась");
    const rest = Object.values(devices).filter((d) => !d.gone);
    if (!(await leaveNote(f.key, key, rest))) throw new Error("Ключ уже сменили с другого устройства");
    await dropBox(f.key).catch((e) => console.warn("Старая коробка не убралась", e));
    onWrite();
    if (root !== dir || !file) return;
    file = { ...(file as SyncFile), key, rev: 0, base: was && { ...was, devices } } as SyncFile;
    looked = key;
    await writeJSON(dir, SYNC_JSON, file);
    useSync.setState({ key, devices });
  } finally {
    useSync.setState({ busy: false });
    plan(300);
  }
}

/** Удалили везде: остальные устройства спросят, удалить ли и у них */
export async function dropEverywhere(t: Track) {
  if (!file || !root) return;
  const self = me();
  const d: Drop = { id: t.id, title: t.artist ? `${t.artist} — ${t.title}` : t.title, mark: markOf(t), at: Date.now(), from: self.id, by: self.name };
  file = { ...file, drops: { ...file.drops, [t.id]: d } };
  await writeJSON(root, SYNC_JSON, file);
  plan(500);
}
export function answerDrops() {
  settleDrops(useSync.getState().drops);
  useSync.setState({ drops: [] });
}

/** Лайки, плейлисты и история — какими были до подключения. То устройство при этом отключается. */
export async function undoJoin() {
  const b = file?.before;
  const dir = root;
  if (!b || !dir) return;
  const got = await readJSONChecked<LibraryData>(dir, b.file);
  if (got.state !== "ok") throw new Error("Копия не прочиталась");
  if (b.way === "in") await turnSyncOff();
  else if (!useSync.getState().devices[b.id]?.gone) await disconnect(b.id);
  await backupLibrary(dir, JSON.stringify(useLibrary.getState().data, null, 2));
  const old = partOf({ ...emptyLibraryData(), ...got.value, settings: { ...emptyLibraryData().settings, ...got.value.settings } });
  useLibrary.getState().updateData((d) => ({ ...d, ...old, settings: { ...d.settings, defaultStyle: old.settings!.defaultStyle } }), { quiet: true });
  if (file) {
    file = { ...file, before: undefined };
    await writeJSON(dir, SYNC_JSON, file);
  }
  useSync.setState({ before: null });
}
