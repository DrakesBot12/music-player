// Прямой путь по Wi-Fi: компьютер приносит файлы приложению на телефоне обычными запросами.
// WebRTC через VPN идёт кругом через чужой сервер или не идёт совсем, а этот путь VPN не замечает.
// Посылка: 12 байт соли и шифр; внутри первый байт — текст (0) или кусок файла (1).
import { b64, unb64 } from "../base64";
import { listenLan } from "../native";

type Key = Promise<CryptoKey>;
/** Куски файла склеиваем: мелкие запросы тормозят */
const PACK = 1024 * 1024;
const AHEAD = 4 * 1024 * 1024;

async function seal(key: Key, kind: number, parts: Uint8Array<ArrayBuffer>[]) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const whole = new Uint8Array(await new Blob([new Uint8Array([kind]), ...parts]).arrayBuffer());
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key, whole);
  return new Blob([iv, body]);
}
async function unseal(key: Key, all: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.subarray(0, 12) }, await key, all.subarray(12)));
}

// ── компьютер ─────────────────────────────────────────────────────

export interface Lan {
  text(s: string): void;
  bytes(b: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): void;
}

/** Chrome спрашивает про домашнюю сеть один раз; в разных версиях разрешение зовётся по-разному */
async function allowed(): Promise<PermissionState> {
  for (const name of ["local-network", "local-network-access"]) {
    try {
      return (await navigator.permissions.query({ name: name as PermissionName })).state;
    } catch {
      // такого названия этот браузер не знает
    }
  }
  return "granted";
}

const go = (url: string, init: RequestInit = {}) =>
  fetch(url, { ...init, cache: "no-store", targetAddressSpace: "local" } as RequestInit).then((r) => {
    if (!r.ok) throw new Error(`Телефон ответил ${r.status}`);
    return r;
  });

/** Достучаться до телефона напрямую. null — не вышло: другая сеть, старый браузер, не разрешили. */
export async function reachLan(
  urls: string[],
  key: Key,
  on: { ask(v: boolean): void; lost(): void; message(m: unknown): void },
): Promise<Lan | null> {
  const may = await allowed();
  if (may === "denied") return null;
  if (may === "prompt") on.ask(true);
  const hi = new AbortController();
  const timer = setTimeout(() => hi.abort(), may === "prompt" ? 90_000 : 5000);
  let base: string;
  try {
    // адресов бывает несколько: находим живой, а здороваемся один раз — каждый «привет» начинает разговор заново
    const u = await Promise.any(urls.map((u) => go(`${u}/ok`, { signal: hi.signal }).then(() => u)));
    base = `${u}/${await (await go(`${u}/hi`, { method: "POST", signal: hi.signal })).text()}`;
  } catch (e) {
    console.warn("Напрямую по Wi-Fi не получилось", ...(e instanceof AggregateError ? e.errors : [e]));
    return null;
  } finally {
    clearTimeout(timer);
    if (may === "prompt") on.ask(false);
  }

  let over = false;
  const stop = new AbortController();
  const fail = (e: unknown) => {
    if (over) return;
    over = true;
    stop.abort();
    console.warn("Связь по Wi-Fi оборвалась", e);
    on.lost();
  };
  let parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  let flying = 0;
  let line: Promise<unknown> = Promise.resolve();
  const post = (kind: number, body: Uint8Array<ArrayBuffer>[], n: number) => {
    flying += n;
    line = line
      .then(async () => {
        if (!over) await go(`${base}/p`, { method: "POST", body: await seal(key, kind, body), signal: stop.signal });
        flying -= n;
      })
      .catch(fail);
    return line;
  };
  const flush = () => {
    if (!size) return;
    void post(1, parts, size);
    parts = [];
    size = 0;
  };
  void (async () => {
    while (!over) {
      const text = await (await go(`${base}/o`, { signal: stop.signal })).text();
      for (const one of text.split("\n")) {
        if (!one || over) continue;
        on.message(JSON.parse(new TextDecoder().decode((await unseal(key, unb64(one))).subarray(1))));
      }
    }
  })().catch(fail);

  return {
    text(s) {
      flush();
      void post(0, [new TextEncoder().encode(s)], s.length);
    },
    async bytes(b) {
      if (over) throw new Error("Связь оборвалась");
      parts.push(b.slice());
      size += b.length;
      if (size >= PACK) flush();
      if (flying > AHEAD) await line;
    },
    close() {
      if (over) return;
      flush();
      void line.finally(() => {
        over = true;
        stop.abort();
        void go(`${base}/bye`, { method: "POST", keepalive: true }).catch(() => {});
      });
    },
  };
}

// ── телефон ───────────────────────────────────────────────────────

export interface LanEar {
  /** Компьютер сейчас подключён этим путём */
  on: boolean;
  urls: string[];
  text(s: string): void;
  drop(): void;
  close(): void;
}

/** Слушать Wi-Fi; null — это не приложение Лиры, а браузер: он так не умеет. */
export async function hearLan(key: Key, on: { open(): void; lost(): void; message(m: unknown): void; bytes(b: ArrayBuffer): void }): Promise<LanEar | null> {
  let line: Promise<unknown> = Promise.resolve();
  let out: Promise<unknown> = Promise.resolve();
  const ear = await listenLan((kind, body) => {
    line = line
      .then(async () => {
        if (kind === 0) {
          me.on = true;
          on.open();
        } else if (kind === 2) me.drop();
        else if (me.on) {
          const b = await unseal(key, new Uint8Array(body));
          if (b[0] === 0) on.message(JSON.parse(new TextDecoder().decode(b.subarray(1))));
          else on.bytes(b.buffer.slice(b.byteOffset + 1));
        }
      })
      .catch((e) => console.warn("Посылка не разобрана", e));
  }).catch((e) => {
    console.warn("Приём по Wi-Fi не включился", e);
    return null;
  });
  const me: LanEar = {
    on: false,
    urls: ear?.urls ?? [],
    text(s) {
      out = out
        .then(async () => ear?.say(b64(new Uint8Array(await (await seal(key, 0, [new TextEncoder().encode(s)])).arrayBuffer()))))
        .catch((e) => console.warn("Ответ не ушёл", e));
    },
    drop() {
      if (!me.on) return;
      me.on = false;
      on.lost();
    },
    close() {
      me.on = false;
      // последний ответ («всё дошло») компьютер забирает сам — даём ему пару секунд
      void out.then(() => setTimeout(() => ear?.close(), 2000));
    },
  };
  return ear?.urls.length ? me : null;
}
