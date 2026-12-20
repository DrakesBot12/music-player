// Сторона, которая принимает музыку и раскладывает её по папкам.
import type { LibraryData } from "../types";
import { classify, FONTS_DIR, LIBRARY_JSON, SKIP_DIRS } from "../library/scan";
import { listEntries, readJSONChecked, removeEntry, writeFile, writeJSON } from "../storage/fs";
import { isKey } from "../sync/box";
import { readSync, SYNC_JSON, type SyncFile } from "../sync/file";
import { keepAwake, openLink } from "./link";
import { mergeLibrary } from "../library/mergeLibrary";
import { idle, meter, type FromGuest, type FromHost, type Run } from "./messages";
import { isTrack, type Offer } from "./offer";
import { checkSpace, LowSpace } from "./space";

/** Памятка в папке: что и каким уже передано. По ней второй раз едет только новое. */
const RECEIPT = "lira-transfer.json";
interface Receipt {
  version: 1;
  tracks: Record<string, { audio?: string; stamps: Record<string, string> }>;
  /** library.json, который пришёл в прошлый раз целиком */
  base?: Partial<LibraryData>;
}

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
  dropGone(): Promise<void>;
  halt(): void;
  stop(): void;
}

export function startGuest(code: string, onState: (s: GuestState) => void): Guest {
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

  /** Чего не хватает. Папку, которая появилась не от нас, не перезаписываем — только дополняем. */
  const plan = async (offer: Offer) => {
    const dirs = new Map((await listEntries(root!)).filter((e) => e.kind === "directory").map((e) => [e.name, e as FileSystemDirectoryHandle]));
    const need: [number, string[]][] = [];
    for (const [i, p] of offer.parcels.entries()) {
      if (SKIP_DIRS.has(p.dir) && p.dir !== FONTS_DIR) continue;
      const known = receipt.tracks[p.dir];
      const dir = dirs.get(p.dir);
      let names: string[];
      if (!dir) names = p.files.map((f) => f.name);
      else if (known) names = p.files.filter((f) => known.stamps[f.name] !== f.stamp).map((f) => f.name);
      else {
        const have = (await listEntries(dir)).map((e) => e.name);
        const audio = !!classify(have).audio;
        names = p.files.filter((f) => (f.audio ? !audio : !have.includes(f.name))).map((f) => f.name);
      }
      if (names.length) need.push([i, names]);
    }
    const sent = new Set(offer.parcels.map((p) => p.dir));
    const gone = offer.full ? Object.keys(receipt.tracks).filter((d) => d !== FONTS_DIR && !sent.has(d) && dirs.has(d)) : [];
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
    show({ gone, missed: 0, error: null, run: { ...idle("run"), total: need.length } });
    id = crypto.randomUUID();
    started = false;
    say({ need, run: id });
  };

  const finish = async (phase: "done" | "stopped") => {
    const offer = st.offer!;
    const got = await readJSONChecked<LibraryData>(root!, LIBRARY_JSON);
    // Не прочитался — не затираем: музыка уже на месте, а плейлисты придут в следующий раз.
    if (got.state !== "broken") {
      const mine = got.state === "ok" ? { ...mergeLibrary(null, {}, null), ...got.value } : null;
      await writeJSON(root!, LIBRARY_JSON, mergeLibrary(mine, offer.data, offer.full ? (receipt.base ?? null) : null));
      if (offer.full) receipt.base = offer.data;
    }
    if (got.state !== "broken" && isKey(offer.sync) && (await readSync(root!))?.key !== offer.sync) {
      const file: SyncFile = { version: 1, key: offer.sync, rev: 0, base: offer.full ? offer.data : null };
      await writeJSON(root!, SYNC_JSON, file);
    }
    await saveReceipt();
    if (phase === "done") say({ bye: true });
    go({ phase, now: null, ...(phase === "done" ? { share: 1, left: 0 } : null) });
  };
  /** Остановили здесь или там: дошедшее должно играть, поэтому плейлисты и памятку дописываем */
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
    await writeFile(dir, f.name, new Blob(f.parts));
    const note = (receipt.tracks[p.dir] ??= { stamps: {} });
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
        receipt = got.state === "ok" && got.value.tracks ? got.value : { version: 1, tracks: {} };
        await begin();
      } catch (e) {
        fail(e);
      }
    },
    async dropGone() {
      for (const d of st.gone) {
        await removeEntry(root!, d, true);
        delete receipt.tracks[d];
      }
      await saveReceipt();
      show({ gone: [] });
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

export const trackCount = (o: Offer) => o.parcels.filter(isTrack).length;
