// Сторона, которая отдаёт музыку.
import { toM4a } from "../library/compress";
import { CHUNK, keepAwake, openLink, type Link } from "./link";
import { parcelSize, type FileInfo, type Offer } from "./offer";
import type { FromGuest, FromHost, Run } from "./messages";
import { idle, meter } from "./messages";

/** Сколько папок отправляем, не дождавшись «записал», и сколько сжимаем заранее */
const AHEAD = 2;
const PREPARE = 3;

export interface Host {
  /** Остановить, но связь не рвать: можно продолжить */
  halt(): void;
  resume(): void;
  stop(): void;
}

export function startHost(code: string, root: FileSystemDirectoryHandle, offer: Offer, onRun: (r: Run) => void): Host {
  const awake = keepAwake();
  /** Текущая отправка: после обрыва старая останавливается сама */
  let turn = 0;
  let acked = 0;
  let wake: () => void = () => {};
  let run = idle("wait");
  const show = (p: Partial<Run>) => onRun((run = { ...run, ...p }));

  const open = async (dir: string, f: FileInfo): Promise<{ name: string; blob: Blob }> => {
    const file = await (await (await root.getDirectoryHandle(dir)).getFileHandle(f.name)).getFile();
    const small = f.bitrate ? await toM4a(file, f.bitrate) : null;
    return small ? { name: "audio.m4a", blob: small } : { name: f.name, blob: file };
  };

  const serve = async (link: Link, need: [number, string[]][], id: string) => {
    const my = ++turn;
    const live = () => my === turn;
    const say = (m: FromHost) => live() && link.send(m);
    acked = 0;
    say({ start: id });
    const all = need.map(([i, names]) => offer.parcels[i]?.files.filter((f) => names.includes(f.name)) ?? []);
    const ready = new Map<number, Promise<{ name: string; blob: Blob }>>();
    const prepare = (k: number) => {
      const f = all[k]?.find((x) => x.bitrate);
      if (!f || ready.has(k)) return;
      const p = open(offer.parcels[need[k][0]].dir, f);
      p.catch(() => {});
      ready.set(k, p);
    };
    const m = meter(need.reduce((n, [i, names]) => n + parcelSize({ ...offer.parcels[i], files: offer.parcels[i].files.filter((f) => names.includes(f.name)) }), 0));
    show({ ...idle("run"), total: need.length });
    for (let k = 0; k < need.length; k++) {
      const p = offer.parcels[need[k][0]];
      for (let j = k; j < k + PREPARE; j++) prepare(j);
      while (live() && k - acked >= AHEAD) await new Promise<void>((ok) => (wake = ok));
      if (!live()) return;
      show({ now: p.title });
      for (const f of all[k]) {
        let got: { name: string; blob: Blob };
        try {
          got = await (f.bitrate ? ready.get(k)! : open(p.dir, f));
        } catch (e) {
          console.warn("Передача: файл не прочитался", p.dir, f.name, e);
          say({ miss: f.name });
          continue;
        }
        if (!live()) return;
        say({ file: got.name, of: f.name, size: got.blob.size });
        for (let at = 0; at < got.blob.size; at += CHUNK * 64) {
          const part = new Uint8Array(await got.blob.slice(at, at + CHUNK * 64).arrayBuffer());
          for (let x = 0; x < part.length; x += CHUNK) {
            if (!live()) return;
            await link.bytes(part.subarray(x, x + CHUNK));
          }
          show(m.at(Math.min(f.size, ((at + part.length) / got.blob.size) * f.size)));
        }
        m.add(f.size);
      }
      ready.delete(k);
      say({ end: need[k][0] });
    }
    say({ all: true });
  };

  const pause = () => {
    turn++;
    wake();
    show({ phase: "stopped", now: null });
  };

  const link = openLink("host", code, {
    open() {
      show({ phase: "ready" });
      link.send({ offer } satisfies FromHost);
    },
    lost() {
      turn++;
      wake();
      if (run.phase !== "done") show({ phase: "lost", now: null });
    },
    offline: () => run.phase === "wait" && show({ phase: "offline" }),
    ask: (v) => show({ phase: v ? "ask" : "wait" }),
    bytes() {},
    message(raw) {
      const msg = raw as FromGuest;
      if ("need" in msg) void serve(link, msg.need, msg.run).catch((e) => console.warn("Передача остановилась", e));
      else if ("ok" in msg) {
        acked++;
        show({ done: acked });
        wake();
      } else if ("halt" in msg) pause();
      else show({ phase: "done", now: null });
    },
  });
  onRun(run);

  return {
    halt() {
      link.send({ halt: true } satisfies FromHost);
      pause();
    },
    resume() {
      show({ phase: "ready" });
      link.send({ offer } satisfies FromHost);
    },
    stop() {
      turn++;
      wake();
      awake();
      link.close();
    },
  };
}
