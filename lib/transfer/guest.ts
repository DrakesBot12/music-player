// Сторона, которая принимает музыку и раскладывает её по папкам.
import { clash } from "../devices/marks";
import { mergeMeta, partOf, type Edits } from "../library/mergeMeta";
import { same } from "../library/mergeShared";
import { sanitizeMeta } from "../library/meta";
import { classify, FONTS_DIR, SKIP_DIRS, TRACK_JSON } from "../library/scan";
import { deleteEntry, listEntries, readJSONChecked, removeEntry, tryGetFile, writeFile, writeJSON } from "../storage/fs";
import type { TrackMeta } from "../types";
import { keepAwake, openLink } from "./link";
import { idle, meter, type FromGuest, type FromHost, type Run } from "./messages";
import type { Offer, Parcel } from "./offer";
import { checkSpace, LowSpace } from "./space";

/** Памятка в папке: что и каким уже передано. По ней второй раз едет только новое. */
const RECEIPT = "lira-transfer.json";
interface Receipt {
  version: 1;
  /** by — с какого устройства: нет песни на другом — это не «удалили» */
  tracks: Record<string, Note>;
}
/** kept — какими файлы были сразу после записи: стали другими — здесь их меняли */
interface Note {
  audio?: string;
  stamps: Record<string, string>;
  kept?: Record<string, string>;
  by?: string;
}

/** Что знает о песнях сама библиотека */
export interface Home {
  /** Приметы здешней песни из этой папки */
  mark(dir: string): string | undefined;
  /** Под теми же именами там другие песни: свои переименовать */
  split(theirs: Map<string, string | undefined>): Promise<void>;
  /** Удалили здесь — обратно не везти */
  dropped(dir: string): boolean;
  /** Поменялись файлы песни: показанные обложка и фон устарели */
  changed(dir: string): void;
}

const stampOf = async (dir: FileSystemDirectoryHandle, name: string) => {
  const f = await tryGetFile(dir, name);
  return f ? `${f.size}:${f.lastModified}` : null;
};
/** Здесь файл не трогали после прошлого переноса. Старая памятка помнит только размер. */
async function untouched(dir: FileSystemDirectoryHandle, name: string, note: Note | undefined) {
  const now = await stampOf(dir, name);
  if (!now || !note) return false;
  const was = note.kept?.[name];
  return was ? was === now : note.stamps[name]?.split(":")[0] === now.split(":")[0];
}
const readMeta = async (dir: FileSystemDirectoryHandle) => {
  const got = await readJSONChecked<TrackMeta>(dir, TRACK_JSON);
  return got.state === "ok" ? got.value : null;
};

export interface GuestState {
  run: Run;
  offer: Offer | null;
  /** Не дошли: файл не прочитался на той стороне */
  missed: number;
  /** Удалены на том устройстве, а здесь ещё есть */
  gone: string[];
  error: string | null;
}

export interface Guest {
  /** Куда сохранять выбрано — поехали */
  into(root: FileSystemDirectoryHandle): Promise<void>;
  /** Сколько не удалилось */
  dropGone(): Promise<number>;
  halt(): void;
  stop(): void;
}

/** from — чья это музыка: номер устройства */
export function startGuest(code: string, from: string, home: Home, onState: (s: GuestState) => void): Guest {
  let st: GuestState = { run: idle("wait"), offer: null, missed: 0, gone: [], error: null };
  const show = (p: Partial<GuestState>) => onState((st = { ...st, ...p }));
  const go = (p: Partial<Run>) => show({ run: { ...st.run, ...p } });
  const awake = keepAwake();

  let root: FileSystemDirectoryHandle | null = null;
  let receipt: Receipt = { version: 1, tracks: {} };
  let saved = 0;
  /** Записываем строго по очереди, одна попытка связи за раз */
  let turn = 0;
  let queue: Promise<void> = Promise.resolve();
  let cur: { name: string; of: string; size: number; got: number; parts: BlobPart[] } | null = null;
  let parcel = 0;
  /** Номер попытки: пока та сторона его не назвала, идёт хвост прошлой */
  let id = "";
  let started = false;
  let fresh = false;
  let drawn = 0;
  let order: number[] = [];
  let m = meter(0);

  const say = (msg: FromGuest) => link.send(msg);
  const fail = (e: unknown) => {
    console.warn("Приём остановился", e);
    turn++;
    const name = (e as DOMException)?.name;
    show({
      run: { ...st.run, phase: "failed" },
      error:
        name === "QuotaExceededError" || e instanceof LowSpace
          ? "На устройстве заканчивается место. Освободите его и продолжите: то, что уже дошло, сохранилось."
          : name === "NotAllowedError" || name === "NotFoundError"
            ? "Папка стала недоступна. Выберите её ещё раз."
            : "Файл не записался. Попробуйте ещё раз: то, что уже дошло, заново качаться не будет.",
    });
  };
  const later = (job: () => Promise<void>) => {
    const my = turn;
    queue = queue.then(async () => {
      if (my !== turn) return;
      try {
        await job();
      } catch (e) {
        if (my === turn) fail(e);
      }
    });
  };
  const saveReceipt = async () => {
    saved = Date.now();
    await writeJSON(root!, RECEIPT, receipt);
  };

  /**
   * Что взять из песни, которая здесь уже есть. Изменённое здесь перекрывает только более поздняя правка оттуда;
   * папку, которая появилась не от нас, дополняем.
   */
  const changes = async (dir: FileSystemDirectoryHandle, p: Parcel) => {
    const note = receipt.tracks[p.dir];
    const diff = p.files.filter((f) => note?.stamps[f.name] !== f.stamp);
    if (!diff.length) return [];
    const have = (await listEntries(dir)).map((e) => e.name);
    const mine: Edits = (await readMeta(dir))?.edits ?? {};
    const later = (part: string) => (p.edits?.[part] ?? 0) - (mine[part] ?? 0);
    const out: string[] = [];
    for (const f of diff) {
      let take: boolean;
      const part = partOf(f.name);
      const d = part ? later(part) : 0;
      if (f.audio) take = !!note?.audio || !classify(have).audio;
      else if (f.name === TRACK_JSON) take = !!note || !have.includes(f.name) || Object.keys(p.edits ?? {}).some((k) => later(k) > 0);
      else if (d) take = d > 0;
      else if (have.includes(f.name)) take = await untouched(dir, f.name, note);
      else take = !part || !have.some((n) => partOf(n) === part && !note?.stamps[n]);
      if (take) out.push(f.name);
    }
    return out;
  };

  /** track.json сливаем по полям: название могли поправить там, а метки — здесь */
  const storeMeta = async (dir: FileSystemDirectoryHandle, p: Parcel, body: Blob, note: Note) => {
    const mine = await readMeta(dir);
    let raw: unknown;
    try {
      raw = JSON.parse(await body.text());
    } catch {
      raw = null;
    }
    if (!mine || !raw) {
      if (!mine) await writeFile(dir, TRACK_JSON, body);
      return;
    }
    const theirs = sanitizeMeta(raw, mine);
    const clean = await untouched(dir, TRACK_JSON, note);
    const merged = JSON.parse(JSON.stringify(mergeMeta(mine, theirs, clean))) as TrackMeta;
    await writeJSON(dir, TRACK_JSON, merged);
    // там убрали текст, обложку или фон позже, чем меняли здесь
    for (const n of (await listEntries(dir)).map((e) => e.name)) {
      const part = partOf(n);
      if (!part || (theirs.edits?.[part] ?? 0) <= (mine.edits?.[part] ?? 0) || p.files.some((f) => partOf(f.name) === part)) continue;
      await removeEntry(dir, n);
      home.changed(p.dir);
    }
    // здешние правки без отметки времени (сделаны до 2.12) при следующем переносе тоже должны уцелеть
    if (!clean && !same(merged, JSON.parse(JSON.stringify(theirs)))) (note.kept ??= {})[TRACK_JSON] = "own";
  };

  /** Чего не хватает */
  const plan = async (offer: Offer) => {
    const list = async () => new Map((await listEntries(root!)).filter((e) => e.kind === "directory").map((e) => [e.name, e as FileSystemDirectoryHandle]));
    let dirs = await list();
    const other = offer.parcels.filter((p) => dirs.has(p.dir) && clash(p.mark, home.mark(p.dir)));
    if (other.length) {
      await home.split(new Map(offer.parcels.map((p) => [p.dir, p.mark])));
      dirs = await list();
      for (const p of other) if (!dirs.has(p.dir)) delete receipt.tracks[p.dir];
    }
    const need: [number, string[]][] = [];
    for (const [i, p] of offer.parcels.entries()) {
      if (SKIP_DIRS.has(p.dir) && p.dir !== FONTS_DIR) continue;
      const dir = dirs.get(p.dir);
      if (!dir && home.dropped(p.dir)) continue;
      const names = dir ? await changes(dir, p) : p.files.map((f) => f.name);
      if (names.length) need.push([i, names]);
    }
    const sent = new Set(offer.parcels.map((p) => p.dir));
    const gone = offer.full ? Object.keys(receipt.tracks).filter((d) => d !== FONTS_DIR && receipt.tracks[d].by === from && !sent.has(d) && dirs.has(d)) : [];
    for (const d of sent) if (receipt.tracks[d]) receipt.tracks[d].by = from;
    return { need, gone };
  };

  const begin = async () => {
    const offer = st.offer;
    if (!offer || !root) return;
    turn++;
    cur = null;
    const my = turn;
    const { need, gone } = await plan(offer);
    if (my !== turn) return;
    order = need.map(([i]) => i);
    parcel = 0;
    const size = need.reduce((n, [i, names]) => n + offer.parcels[i].files.reduce((s, f) => s + (names.includes(f.name) ? f.size : 0), 0), 0);
    m = meter(size);
    await checkSpace(size);
    if (my !== turn) return;
    show({ gone, missed: 0, error: null, run: { ...idle("run"), total: need.length } });
    id = crypto.randomUUID();
    started = false;
    say({ need, run: id });
  };

  const finish = async (phase: "done" | "stopped") => {
    await saveReceipt();
    if (phase === "done") say({ bye: true });
    go({ phase, now: null, ...(phase === "done" ? { share: 1, left: 0 } : null) });
  };
  /** Остановили здесь или там: дошедшее должно играть, поэтому памятку дописываем */
  const halted = () => {
    if (st.run.phase !== "run" || !root) return;
    turn++;
    cur = null;
    go({ phase: "stopped", now: null });
    later(() => finish("stopped"));
  };

  const store = async (i: number, f: { name: string; of: string; size: number; parts: BlobPart[] }) => {
    const p = st.offer!.parcels[i];
    const info = p.files.find((x) => x.name === f.of);
    if (!info) return;
    const dir = await root!.getDirectoryHandle(p.dir, { create: true });
    const body = new Blob(f.parts);
    const note = (receipt.tracks[p.dir] ??= { stamps: {} });
    note.by = from;
    const part = p.dir === FONTS_DIR || info.audio ? null : partOf(f.name);
    if (f.name === TRACK_JSON) {
      if (note.kept) delete note.kept[f.name];
      await storeMeta(dir, p, body, note);
    } else await writeFile(dir, f.name, body);
    if (part) {
      // обложка или фон сменились вместе с расширением: прежний файл показался бы вместо нового
      if (part !== "lyrics") for (const e of await listEntries(dir)) if (partOf(e.name) === part && !p.files.some((x) => x.name === e.name)) await removeEntry(dir, e.name);
      home.changed(p.dir);
    }
    note.kept ??= {};
    if (f.name !== TRACK_JSON || !note.kept[f.name]) note.kept[f.name] = (await stampOf(dir, f.name)) ?? "";
    if (info.audio) {
      // то же самое в другом качестве: прежний файл больше не нужен
      if (note.audio && note.audio !== f.name) await removeEntry(dir, note.audio);
      note.audio = f.name;
    }
    note.stamps[f.of] = info.stamp;
  };

  const link = openLink("guest", code, {
    open() {
      fresh = true;
      if (st.run.phase !== "stopped") go({ phase: root ? "run" : "ready" });
    },
    lost() {
      if (st.run.phase === "done" || st.run.phase === "failed" || st.run.phase === "stopped") return;
      turn++;
      cur = null;
      go({ phase: "lost" });
    },
    offline: () => st.run.phase === "wait" && go({ phase: "offline" }),
    bytes(b) {
      if (!cur) return;
      cur.parts.push(b);
      cur.got += b.byteLength;
      const t = performance.now();
      if (t - drawn > 300) {
        drawn = t;
        const size = st.offer!.parcels[order[parcel]].files.find((x) => x.name === cur!.of)?.size ?? 0;
        go(m.at((cur.got / (cur.size || 1)) * size));
      }
      // мелкие куски склеиваем: большой Blob браузер держит на диске, а не в памяти
      if (cur.parts.length >= 128) cur.parts = [new Blob(cur.parts)];
    },
    message(raw) {
      const msg = raw as FromHost;
      if ("offer" in msg) {
        show({ offer: msg.offer });
        const first = fresh;
        fresh = false;
        // остановили сами, а связь моргнула — без спроса не продолжаем
        if (root && !(st.run.phase === "stopped" && first)) void begin().catch(fail);
        return;
      }
      if ("halt" in msg) return halted();
      if ("start" in msg) {
        started = msg.start === id;
        return;
      }
      if (st.run.phase !== "run" || !started) return;
      const i = order[parcel];
      const closeFile = () => {
        const f = cur;
        cur = null;
        if (!f) return;
        later(async () => {
          if (f.got !== f.size) throw new Error("Файл пришёл не целиком");
          await store(i, f);
          m.add(st.offer!.parcels[i].files.find((x) => x.name === f.of)?.size ?? 0);
          go(m.at(0));
        });
      };
      closeFile();
      if ("file" in msg) {
        go({ now: st.offer!.parcels[i].title });
        cur = { name: msg.file, of: msg.of, size: msg.size, got: 0, parts: [] };
      } else if ("miss" in msg) show({ missed: st.missed + 1 });
      else if ("end" in msg) {
        parcel++;
        later(async () => {
          if (Date.now() - saved > 3000) {
            await saveReceipt();
            await checkSpace();
          }
          go({ done: st.run.done + 1 });
          say({ ok: i });
        });
      } else later(() => finish("done"));
    },
  });
  onState(st);

  return {
    async into(dir) {
      try {
        root = dir;
        const got = await readJSONChecked<Receipt>(dir, RECEIPT);
        receipt = got.state === "ok" && got.value.tracks ? { version: 1, tracks: got.value.tracks } : { version: 1, tracks: {} };
        await begin();
      } catch (e) {
        fail(e);
      }
    },
    async dropGone() {
      const left: string[] = [];
      for (const d of st.gone) {
        try {
          await deleteEntry(root!, d, true);
          delete receipt.tracks[d];
        } catch (e) {
          console.warn("Не удалилась", d, e);
          left.push(d);
        }
      }
      await saveReceipt();
      show({ gone: left });
      return left.length;
    },
    halt() {
      say({ halt: true });
      halted();
    },
    stop() {
      turn++;
      awake();
      link.close();
    },
  };
}

