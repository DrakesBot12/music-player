"use client";
// Мои устройства: кто сейчас рядом, у кого сколько песен, и перенос музыки между ними.
// Общаются в комнате, код которой выводится из общего ключа (store/sync.ts): знакомятся один раз, по QR.
import { create } from "zustand";
import { del as idbDel } from "idb-keyval";
import { b64 } from "@/lib/base64";
import { readDropped, saveDropped } from "@/lib/devices/dropped";
import { clash, markOf } from "@/lib/devices/marks";
import { me, type Device } from "@/lib/devices/me";
import { isCode, newCode, openRoom, type Room } from "@/lib/devices/room";
import { startGuest, type Guest, type Home } from "@/lib/transfer/guest";
import { startHost, type Host } from "@/lib/transfer/host";
import { idle, type Run } from "@/lib/transfer/messages";
import { ALL, chosenIds, makeOffer, type Choice } from "@/lib/transfer/offer";
import type { LibraryData, Track } from "@/lib/types";
import { splitClashes } from "./clash";
import { useLibrary } from "./library";
import { revokeTrackUrls } from "./library/urlCache";
import { flushPendingWrites } from "./library/writes";
import { answerDrops, dropEverywhere, joinSync, onSyncWrite, syncLoaded, syncSoon, useSync, withOthers } from "./sync";
import { toast } from "./ui";

export interface Near extends Device {
  count: number;
  /** Папки песен: говорит только компьютер, он и отдаёт музыку */
  ids?: string[];
  /** Приметы этих песен, по порядку (lib/devices/marks.ts) */
  marks?: string[];
  seen: number;
}
export interface Move {
  /** take — музыка едет сюда, give — отсюда */
  way: "take" | "give";
  with: Device;
  choice: Choice;
  run: Run;
  missed: number;
  gone: string[];
  error: string | null;
}
export interface Join {
  code: string | null;
  pc: Pc | null;
  offline: boolean;
  /** ask — сложить ли лайки, join — подключаемся, joined — готово */
  stage?: "ask" | "join" | "joined" | "failed";
}
type Pc = Device & { key: string; ids?: string[]; marks?: string[] };
interface DevicesState {
  /** Есть связь с комнатой */
  live: boolean;
  near: Record<string, Near>;
  move: Move | null;
  /** Окно переноса; choose — ещё выбираем, что переносить, с этим устройством */
  open: boolean;
  choose: string | null;
  choice: Choice;
  /** Подключение к компьютеру: окно открыто; code — уже прочитали с экрана, pc — нашли его */
  join: Join | null;
  /** Удалены только с этого устройства: сами сюда не едут */
  dropped: string[];
}

const CHOICE_KEY = "lira:move";
function savedChoice(): Choice {
  try {
    return { ...ALL, ...JSON.parse(localStorage.getItem(CHOICE_KEY) ?? "{}") };
  } catch {
    return ALL;
  }
}
export const useDevices = create<DevicesState>(() => ({ live: false, near: {}, move: null, open: false, choose: null, choice: typeof window === "undefined" ? ALL : savedChoice(), join: null, dropped: typeof window === "undefined" ? [] : readDropped() }));
const set = useDevices.setState;
const get = useDevices.getState;

export function setChoice(choice: Choice) {
  set({ choice });
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    // не запомнится — не беда
  }
}

/** Песни того устройства, которых здесь нет. Под тем же именем может лежать другая песня — её тоже нет. */
export function missingFrom(n: Near | undefined, choice: Choice, byId: Record<string, Track>, data: LibraryData, dropped: string[]): number {
  if (!n?.ids) return 0;
  const want = chosenIds(data, choice);
  const no = new Set(dropped);
  return n.ids.filter((id, i) => (byId[id] ? clash(n.marks?.[i], markOf(byId[id])) : !no.has(id)) && (!want || want.has(id))).length;
}

const drop = (dropped: string[]) => {
  set({ dropped });
  saveDropped(dropped);
};
/** Снова разрешить забирать удалённое здесь */
export const bringBack = (ids: string[]) => drop(get().dropped.filter((id) => !ids.includes(id)));

/**
 * Удалить песню. here — только файлы на этом устройстве: лайк и плейлисты общие, а песня есть на других.
 * all — везде: лайк и места в плейлистах исчезают у всех, а про файлы остальные устройства спросят.
 */
export async function removeTrack(t: Track, how: "here" | "all") {
  const lib = useLibrary.getState();
  if (!withOthers(useSync.getState())) return lib.deleteTrack(t.id);
  if (how === "all") await dropEverywhere(t);
  if (!(await lib.deleteTrack(t.id, { keepLinks: how === "here" }))) return false;
  drop([...new Set([...get().dropped, t.id])]);
  return true;
}
/** На другом устройстве песни удалили везде: убрать их и отсюда или оставить */
export async function finishDrops(remove: boolean) {
  const { drops } = useSync.getState();
  answerDrops();
  if (!remove) return;
  for (const d of drops) await useLibrary.getState().deleteTrack(d.id);
  drop([...new Set([...get().dropped, ...drops.map((d) => d.id)])]);
}

// ── комната ───────────────────────────────────────────────────────

type Word =
  | { me: Device; count: number; ids?: string[]; marks?: string[]; ask?: true }
  | { bye: string }
  | { news: true }
  | { want: string; from: Device; code: string; choice: Choice }
  | { push: string; from: Device; choice: Choice }
  | { wait: string; from: Device; why: "ask" | "busy" | "shut" };

let room: Room | null = null;
let roomKey: string | null = null;
const PING = 40_000;

const songs = (tracks: Track[]) => ({ ids: tracks.map((t) => t.id), marks: tracks.map(markOf) });
function about(ask = false): Word {
  const { tracks, status, kind } = useLibrary.getState();
  const self = me();
  const here = status === "ready" && kind !== "cloud";
  return { me: self, count: here ? tracks.length : 0, ...(here && !self.phone ? songs(tracks) : null), ...(ask ? { ask } : null) };
}

let told = -1;
/** На телефоне: на компьютере появилось новое — предложить забрать, но об одном и том же не повторять */
function offerNew(n: Near) {
  if (!me().phone || get().move || get().join) return;
  const { byId, data } = useLibrary.getState();
  const count = missingFrom(n, get().choice, byId, data, get().dropped);
  if (!count || count === told) return;
  told = count;
  toast(`На устройстве «${n.name}» есть новые песни: ${count}`, "music", 12_000, { label: "Забрать", run: () => void take(n.id) });
}

function hear(m: Word) {
  const self = me().id;
  if ("me" in m) {
    const was = get().near[m.me.id];
    const n: Near = { ...m.me, count: m.count, ids: m.ids, marks: m.marks, seen: Date.now() };
    set({ near: { ...get().near, [n.id]: n } });
    // компьютер один, и песни там больше нет: вернётся туда — значит, её добавили заново, такую забираем
    const pcs = Object.values(useSync.getState().devices).filter((d) => !d.phone && !d.gone && d.id !== self);
    if (n.ids && pcs.length < 2 && get().dropped.some((id) => !n.ids!.includes(id))) drop(get().dropped.filter((id) => n.ids!.includes(id)));
    if (m.ask) room?.say(about());
    if (!was) syncSoon();
    const mv = get().move;
    // тот, у кого брали, закрылся и вернулся — продолжаем сами
    if (mv?.way === "take" && mv.with.id === n.id && mv.run.phase === "lost" && m.ask) return void take(n.id, mv.choice);
    offerNew(n);
  } else if ("bye" in m) {
    const near = { ...get().near };
    delete near[m.bye];
    set({ near });
  } else if ("news" in m) syncSoon();
  else if ("want" in m) {
    if (m.want === self) void give(m.from, m.code, m.choice);
  } else if ("push" in m) {
    if (m.push !== self) return;
    const { root, status } = useLibrary.getState();
    if (root && status === "ready") void take(m.from.id, m.choice, m.from);
    else room?.say({ wait: m.from.id, from: me(), why: "shut" } satisfies Word);
  } else if (m.wait === self) {
    const mv = get().move;
    if (mv?.with.id !== m.from.id || (mv.run.phase !== "wait" && mv.run.phase !== "ask")) return;
    if (m.why === "ask") return change({ run: { ...mv.run, phase: "ask" } });
    stopMove();
    set({
      move: {
        ...mv,
        run: idle("failed"),
        error: m.why === "busy" ? `«${m.from.name}» сейчас передаёт музыку другому устройству. Попробуйте, когда закончит.` : `«${m.from.name}» не может открыть свою музыку. Откройте Лиру там и попробуйте снова.`,
      },
    });
  }
}

async function enter(key: string | null) {
  if (key === roomKey) return;
  roomKey = key;
  room?.close();
  room = null;
  set({ live: false, near: {} });
  if (!key) return;
  const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`lira-room${key}`)));
  if (roomKey !== key) return;
  room = openRoom("home", b64(raw), {
    ready() {
      set({ live: true });
      room?.say(about(true));
    },
    offline: () => set({ live: false, near: {} }),
    hear: (m) => hear(m as Word),
  });
}

/** Держаться в комнате, пока Лира открыта. Возвращает, как выйти. */
export function watchDevices() {
  void enter(useSync.getState().key);
  const offSync = useSync.subscribe((s) => void enter(s.key));
  onSyncWrite(() => room?.say({ news: true } satisfies Word));
  let later: ReturnType<typeof setTimeout> | undefined;
  const offLib = useLibrary.subscribe((s, p) => {
    if (s.root !== p.root && get().move) stopMove(true);
    if (s.tracks === p.tracks && s.status === p.status) return;
    clearTimeout(later);
    later = setTimeout(() => room?.say(about()), 1500);
  });
  const ping = setInterval(() => {
    const near = Object.entries(get().near);
    if (!near.length) return;
    room?.say(about());
    const alive = near.filter(([, n]) => Date.now() - n.seen < PING * 3);
    if (alive.length < near.length) set({ near: Object.fromEntries(alive) });
  }, PING);
  const back = () => document.visibilityState === "visible" && room?.say(about(true));
  const bye = () => room?.say({ bye: me().id } satisfies Word);
  document.addEventListener("visibilitychange", back);
  window.addEventListener("pagehide", bye);
  return () => {
    offSync();
    offLib();
    onSyncWrite(() => {});
    clearTimeout(later);
    clearInterval(ping);
    document.removeEventListener("visibilitychange", back);
    window.removeEventListener("pagehide", bye);
    void enter(null);
  };
}

// ── перенос ───────────────────────────────────────────────────────

let host: Host | null = null;
let guest: Guest | null = null;
let turn = 0;
const change = (p: Partial<Move>) => {
  const m = get().move;
  if (m) set({ move: { ...m, ...p } });
};
const OVER: Run["phase"][] = ["done", "failed"];
export const moving = (m: Move | null) => !!m && !OVER.includes(m.run.phase) && m.run.phase !== "stopped";

/** Прервать совсем. clear — и убрать с экрана */
export function stopMove(clear = false) {
  turn++;
  host?.stop();
  guest?.stop();
  host = guest = null;
  if (clear) set({ move: null });
}
export function haltMove() {
  const m = get().move;
  if (!m) return;
  if (m.run.phase === "run") (host ?? guest)?.halt();
  else stopMove(true);
}
export function resumeMove() {
  const m = get().move;
  if (!m) return;
  if (m.way === "take") void take(m.with.id, m.choice, m.with);
  else if (host && m.run.phase === "stopped") host.resume();
  else push(m.with.id, m.choice);
}
export const dropGone = async () => {
  const left = (await guest?.dropGone()) ?? 0;
  if (left) toast(`Не удалились: ${left}. Возможно, файлы открыты в другой программе`, undefined, 8000);
  await useLibrary.getState().rescan();
};

/** Забрать музыку с другого устройства сюда */
export async function take(from: string, choice = get().choice, device: Device | undefined = get().near[from]) {
  const root = useLibrary.getState().root;
  if (!root || !device) return;
  stopMove();
  const my = turn;
  set({ open: true, choose: null, move: { way: "take", with: { id: device.id, name: device.name, phone: device.phone }, choice, run: idle("wait"), missed: 0, gone: [], error: null } });
  flushPendingWrites();
  const code = newCode();
  let last: Run["phase"] = "wait";
  const home: Home = {
    mark: (dir) => {
      const t = useLibrary.getState().byId[dir];
      return t && markOf(t);
    },
    split: (theirs) => splitClashes(theirs, "add"),
    dropped: (dir) => get().dropped.includes(dir),
    changed: (dir) => {
      revokeTrackUrls(dir);
      void idbDel(`thumb:${dir}`);
    },
  };
  const g = startGuest(code, device.id, home, (s) => {
    if (my !== turn) return;
    const phase = s.run.phase;
    // «ждёт разрешения на компьютере» не затираем своим «ищу»
    if (phase === "wait" && get().move?.run.phase === "ask") return;
    change({ run: s.run, missed: s.missed, gone: s.gone, error: s.error });
    if (phase === last) return;
    last = phase;
    if (phase === "done" || phase === "stopped" || phase === "failed" || phase === "lost") void useLibrary.getState().rescan();
    if (phase === "done" && !get().open) toast(s.run.total ? "Музыка перенесена" : "Новых песен нет, всё уже здесь", "check");
  });
  guest = g;
  await g.into(root);
  if (my === turn) room?.say({ want: from, from: me(), code, choice } satisfies Word);
}

/** Попросить то устройство забрать музыку отсюда */
export function push(to: string, choice = get().choice) {
  const device = get().near[to];
  if (!device) return;
  stopMove();
  set({ open: true, choose: null, move: { way: "give", with: { id: device.id, name: device.name, phone: device.phone }, choice, run: idle("wait"), missed: 0, gone: [], error: null } });
  room?.say({ push: to, from: me(), choice } satisfies Word);
}

/** Отдать музыку: попросили отсюда же или с телефона */
async function give(to: Device, code: string, choice: Choice) {
  const busy = get().move;
  const no = (why: "busy" | "shut") => room?.say({ wait: to.id, from: me(), why } satisfies Word);
  if (!isCode(code)) return;
  if (moving(busy) && busy!.with.id !== to.id) return no("busy");
  const { root, tracks, data, status, kind } = useLibrary.getState();
  if (!root || status !== "ready" || kind === "cloud") return no("shut");
  stopMove();
  const my = turn;
  set({ open: true, choose: null, move: { way: "give", with: to, choice, run: idle("wait"), missed: 0, gone: [], error: null } });
  try {
    flushPendingWrites();
    const offer = await makeOffer(root, tracks, data, choice, () => {});
    if (my !== turn) return;
    let last: Run["phase"] = "wait";
    host = startHost(code, root, offer, (run) => {
      if (my !== turn) return;
      change({ run });
      if (run.phase === "ask" && last !== "ask") room?.say({ wait: to.id, from: me(), why: "ask" } satisfies Word);
      if (run.phase === "done" && last !== "done" && !get().open) toast(`Музыка перенесена на «${to.name}»`, "check");
      last = run.phase;
    });
  } catch (e) {
    console.warn("Музыка не собралась", e);
    if (my !== turn) return;
    change({ run: idle("failed"), error: "Не получилось прочитать свою музыку. Проверьте папку и попробуйте ещё раз." });
    no("shut");
  }
}

// ── знакомство по QR ──────────────────────────────────────────────

type Pair = { hi: Device } | { key: string; me: Device; ids?: string[]; marks?: string[] } | { ok: Device };

/** Показать код: ждём новое устройство и отдаём ему общий ключ. Возвращает, как перестать. */
export function showPair(code: string, key: string, on: { read(d: Device): void; met(d: Device): void; offline(): void }) {
  const r = openRoom("pair", code, {
    ready() {},
    offline: on.offline,
    hear(raw) {
      const m = raw as Pair;
      if ("hi" in m) {
        r.say({ key, me: me(), ...songs(useLibrary.getState().tracks) } satisfies Pair);
        on.read(m.hi);
      }
      else if ("ok" in m) {
        on.met(m.ok);
        syncSoon();
      }
    },
  });
  return () => r.close();
}

let pairing: { ok(): void; stop(): void } | null = null;
const put = (p: Partial<Join>) => {
  const { join } = get();
  if (join) set({ join: { ...join, ...p } });
};
/**
 * Подключаться к другому устройству: code — с его экрана, null — ещё только навести камеру.
 * Живёт вне окна: пока библиотека открывается, окно создаётся заново, а знакомство терять нельзя.
 */
export function startJoin(code: string | null) {
  endJoin();
  set({ join: { code, pc: null, offline: false } });
  if (!code) return;
  pairing = readPair(code, {
    met: (pc) => put({ pc, offline: false }),
    offline: () => put({ offline: !get().join?.pc }),
  });
}
export function endJoin() {
  pairing?.stop();
  pairing = null;
  set({ join: null });
}

/** Компьютер нашли, музыка открыта. Складывать есть что — сначала спрашиваем: обратно лайки не разделить. */
export async function offerJoin() {
  const pc = get().join?.pc;
  if (!pc || get().join?.stage) return;
  await syncLoaded();
  const { data } = useLibrary.getState();
  const sync = useSync.getState();
  if (get().join?.pc !== pc || get().join?.stage) return;
  if (sync.key !== pc.key && (data.liked.length || data.playlists.length || withOthers(sync))) put({ stage: "ask" });
  else await acceptJoin();
}
export async function acceptJoin() {
  const pc = get().join?.pc;
  if (!pc || get().join?.stage === "join") return;
  put({ stage: "join" });
  try {
    if (useSync.getState().key !== pc.key) {
      // разные песни под одним именем разводим до того, как лайки станут общими
      if (pc.ids) await splitClashes(new Map(pc.ids.map((id, i) => [id, pc.marks?.[i]])), "swap");
      await joinSync(pc.key, pc);
    }
    pairing?.ok();
    put({ stage: "joined" });
  } catch (e) {
    console.warn(e);
    put({ stage: "failed" });
  }
}

/** Прочитали код с экрана другого устройства. */
function readPair(code: string, on: { met(pc: Pc): void; offline(): void }) {
  let met = false;
  const hi = () => !met && r.say({ hi: me() } satisfies Pair);
  const timer = setInterval(hi, 2500);
  const r = openRoom("pair", code, {
    ready: hi,
    offline: on.offline,
    hear(raw) {
      const m = raw as Pair;
      if (!("key" in m) || met || !isCode(m.key)) return;
      met = true;
      on.met({ ...m.me, key: m.key, ids: m.ids, marks: m.marks });
    },
  });
  return {
    /** Согласились: там покажут «подключено» */
    ok: () => r.say({ ok: me() } satisfies Pair),
    stop() {
      clearInterval(timer);
      r.close();
    },
  };
}
