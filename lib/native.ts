// Приложение для Android (папка android/): тот же сайт в своём окне. Оболочка даёт объект LiraApp,
// а здесь из него собраны привычные браузерные функции, которых в таком окне нет: папка на
// устройстве, кнопки на экране блокировки, «не засыпать» и скачивание. Остальной код о ней не знает.

interface Shell {
  write(k: string, id: number, part: string): string;
  pick(k: string): string;
  media(k: string, json: string): string;
  hold(k: string, on: boolean): string;
  color(k: string, css: string): string;
  name?(k: string): string;
  lanOpen?(k: string): string;
  lanSay?(k: string, text: string): string;
  lanClose?(k: string, token: string): string;
  version(): number;
}
type Entry = { uri: string; name: string; dir: boolean; size: number; at: number };

/** Сборка приложения, выложенная на GitHub: у кого старше, тому Лира предложит обновить (0 — ещё не выложено). */
export const APP_BUILD: number = 1;
export const APP_URL = "https://github.com/DrakesBot12/music-player/releases/latest/download/Lira.apk";

const shell = typeof window === "undefined" ? undefined : (window as unknown as { LiraApp?: Shell }).LiraApp;
export const inApp = !!shell;
export const appBuild = () => shell?.version() ?? 0;

// Ключ моста: объект LiraApp виден и клипам YouTube на странице, а прочитать ключ может только сам сайт.
let keyOnce: Promise<string> | null = null;
const key = () => (keyOnce ??= fetch("/_lira/key", { cache: "no-store" }).then((r) => r.text()));

function unpack<T>(json: string): T {
  const r = JSON.parse(json) as { ok?: T; error?: string; text?: string };
  if (r.error) throw new DOMException(r.text ?? r.error, r.error);
  return r.ok as T;
}

async function ask<T>(op: string, args: { uri?: string; name?: string } = {}): Promise<T> {
  const q = new URLSearchParams({ ...args, k: await key(), op });
  const r = await fetch(`/_lira/do?${q}`, { cache: "no-store" });
  return unpack<T>(await r.text());
}

// ── папка на устройстве ───────────────────────────────────────────

const PART = 512 * 1024;
const toText = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res((r.result as string).split(",", 2)[1] ?? "");
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Запись в открытый файл телефона по кускам. */
function writable(open: () => Promise<number>, close: (id: number) => Promise<unknown>) {
  let file: Promise<number> | null = null;
  return {
    async write(data: BlobPart) {
      const id = await (file ??= open());
      const all = new Blob([data]);
      for (let i = 0; i < all.size; i += PART) unpack(shell!.write(await key(), id, await toText(all.slice(i, i + PART))));
    },
    async close() {
      await close(await (file ??= open()));
    },
    async abort() {
      if (file) await close(await file);
    },
  };
}

// Что лежит в папке: спрашивать телефон о каждом файле отдельно было бы в десятки раз дольше.
const FRESH = 5000;
const seen = new Map<string, { at: number; items: Promise<Map<string, Entry>> }>();

function look(uri: string, anew = false) {
  const old = seen.get(uri);
  if (old && !anew && Date.now() - old.at < FRESH) return old.items;
  const items = ask<Entry[]>("list", { uri }).then((l) => new Map(l.map((e) => [e.name, e])));
  seen.set(uri, { at: Date.now(), items });
  items.catch(() => seen.delete(uri));
  return items;
}

// Поля — только данные: такой объект можно положить в IndexedDB и оживить после перезапуска.
class NativeFile {
  readonly kind = "file" as const;
  constructor(
    public uri: string,
    public name: string,
  ) {}
  async getFile() {
    const q = new URLSearchParams({ k: await key(), uri: this.uri });
    const r = await fetch(`/_lira/file?${q}`, { cache: "no-store" });
    if (!r.ok) throw new DOMException(this.name, "NotFoundError");
    return new File([await r.blob()], this.name);
  }
  async createWritable() {
    return writable(
      () => ask<number>("write", { uri: this.uri }),
      (id) => ask("close", { name: String(id) }),
    );
  }
}

const wrap = (e: Entry) => (e.dir ? new NativeDir(e.uri, e.name) : new NativeFile(e.uri, e.name));
const missing = (name: string) => new DOMException(name, "NotFoundError");
const making = new Map<string, Promise<Entry>>();

class NativeDir {
  readonly kind = "directory" as const;
  readonly native = true;
  constructor(
    public uri: string,
    public name: string,
  ) {}

  private async entry(name: string, dir: boolean, create?: boolean): Promise<Entry> {
    const got = (await look(this.uri)).get(name);
    if (got) {
      if (got.dir !== dir) throw new DOMException(name, "TypeMismatchError");
      return got;
    }
    if (!create) throw missing(name);
    // двое одновременно создают одно и то же — телефон завёл бы «имя (1)»
    const id = `${this.uri}\n${name}`;
    const going = making.get(id);
    if (going) return going;
    const made = (async () => {
      const now = (await look(this.uri, true)).get(name);
      if (now) return now;
      const e = await ask<Entry>(dir ? "dir" : "file", { uri: this.uri, name });
      (await look(this.uri)).set(name, e);
      return e;
    })().finally(() => making.delete(id));
    making.set(id, made);
    return made;
  }
  async getDirectoryHandle(name: string, opts?: { create?: boolean }) {
    return wrap(await this.entry(name, true, opts?.create));
  }
  async getFileHandle(name: string, opts?: { create?: boolean }) {
    return wrap(await this.entry(name, false, opts?.create));
  }
  async removeEntry(name: string) {
    const items = await look(this.uri);
    const e = items.get(name);
    if (!e) throw missing(name);
    await ask("remove", { uri: e.uri });
    items.delete(name);
    seen.delete(e.uri);
  }
  async *values() {
    for (const e of [...(await look(this.uri, true)).values()]) yield wrap(e);
  }
  async *entries() {
    for await (const h of this.values()) yield [h.name, h] as const;
  }
  async isSameEntry(other: unknown) {
    return (other as NativeDir)?.uri === this.uri;
  }
  async resolve() {
    return null;
  }
  async queryPermission(): Promise<PermissionState> {
    return (await ask<boolean>("allowed", { uri: this.uri })) ? "granted" : "denied";
  }
  requestPermission() {
    return this.queryPermission();
  }
}

/** Папка, сохранённая в IndexedDB: в приложении возвращается без методов — вернуть их. */
export function revive(handle: FileSystemDirectoryHandle): FileSystemDirectoryHandle {
  const h = handle as unknown as { native?: boolean; uri: string; name: string };
  return h.native && !(handle instanceof NativeDir) ? (new NativeDir(h.uri, h.name) as unknown as FileSystemDirectoryHandle) : handle;
}

// ── приём по Wi-Fi ───────────────────────────────────────────────
// Приложение слушает телефон в домашней сети, и компьютер приносит файлы прямо сюда. VPN не мешает:
// в локальную сеть он не лезет. Что принесли — зашифровано, чужому без кода не открыть.

const onEvent: Record<string, (v: unknown) => void> = {};

export interface Ear {
  urls: string[];
  say(text: string): void;
  close(): void;
}
/** Что пришло: 0 — компьютер подключился, 1 — посылка, 2 — компьютер ушёл */
export async function listenLan(hear: (kind: number, body: ArrayBuffer) => void): Promise<Ear | null> {
  if (!shell?.lanOpen) return null;
  const k = await key();
  let closed = false;
  let going = false;
  let more = false;
  onEvent.lan = async () => {
    more = true;
    if (going) return;
    going = true;
    try {
      while (more && !closed) {
        more = false;
        for (;;) {
          const b = await (await fetch(`/_lira/lan?k=${k}`, { cache: "no-store" })).arrayBuffer();
          if (!b.byteLength || closed) break;
          hear(new Uint8Array(b, 0, 1)[0], b.slice(1));
        }
      }
    } finally {
      going = false;
    }
  };
  const { port, token, ips } = unpack<{ port: number; token: string; ips: string[] }>(shell.lanOpen(k));
  return {
    urls: ips.map((ip) => `http://${ip}:${port}/${token}`),
    say: (text) => void shell.lanSay?.(k, text),
    close() {
      closed = true;
      shell.lanClose?.(k, token);
    },
  };
}

/** Имя телефона из его настроек. */
let phoneName = "";
export const deviceName = () => phoneName;

// ── подключение ───────────────────────────────────────────────────

function connect(app: Shell) {
  const put = (on: object, name: string, value: unknown) => Object.defineProperty(on, name, { value, configurable: true, writable: true });
  let order: Promise<unknown> = Promise.resolve();
  const tell = (fn: (k: string) => void) => {
    order = order.then(key).then(fn).catch((e) => console.warn("Приложение не ответило", e));
  };
  tell((k) => (phoneName = app.name ? unpack<string>(app.name(k)) : ""));
  put(window, "__liraApp", (name: string, v: unknown) => onEvent[name]?.(v));

  // Выбор папки
  put(window, "showDirectoryPicker", async () => {
    const k = await key();
    const got = await new Promise<Entry | null>((res) => {
      onEvent.folder = (v) => res(v as Entry | null);
      app.pick(k);
    });
    if (!got) throw new DOMException("Не выбрали", "AbortError");
    return new NativeDir(got.uri, got.name);
  });

  // Скачивание — в «Загрузки» телефона
  const save = (name: string) =>
    writable(
      () => ask<number>("save", { name }),
      (id) => ask("saved", { name: String(id) }),
    );
  put(window, "showSaveFilePicker", async (o: { suggestedName?: string }) => ({ createWritable: async () => save(o.suggestedName ?? "Лира") }));
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download || !/^(blob|data):/.test(this.href)) return click.call(this);
    const out = save(this.download);
    fetch(this.href)
      .then((r) => r.blob())
      .then((b) => out.write(b))
      .then(() => out.close())
      .catch((e) => console.warn("Не сохранилось", e));
  };

  // Страница в приложении «видна» и с погашенным экраном, иначе музыка бы встала.
  // Что экран погас на самом деле, говорит оболочка.
  let hidden = false;
  Object.defineProperty(document, "hidden", { get: () => hidden, configurable: true });
  Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible"), configurable: true });
  const turn = (v: boolean) => () => {
    if (hidden === v) return;
    hidden = v;
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  };
  onEvent.hidden = turn(true);
  onEvent.shown = turn(false);

  // «Не засыпать» — во время передачи; здесь работает и с погашенным экраном
  put(navigator, "wakeLock", {
    request: async () => {
      tell((k) => app.hold(k, true));
      return { release: async () => tell((k) => app.hold(k, false)) };
    },
  });

  media(app, put, tell, onEvent);

  // Полосы телефона вверху и внизу — в цвет сайта
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const paint = () => {
    if (/^#[0-9a-f]{6}$/i.test(meta?.content ?? "")) tell((k) => app.color(k, meta!.content));
  };
  if (meta) new MutationObserver(paint).observe(meta, { attributes: true });
  paint();
}

/** Шторка и экран блокировки: navigator.mediaSession поверх оболочки. */
function media(app: Shell, put: (on: object, name: string, value: unknown) => void, tell: (fn: (k: string) => void) => void, onEvent: Record<string, (v: unknown) => void>) {
  const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler | null>> = {};
  const send = (m: object) => tell((k) => app.media(k, JSON.stringify(m)));
  let meta: MediaMetadataInit | null = null;
  let state: MediaSessionPlaybackState = "none";
  let last = { duration: 0, position: 0, rate: 1, at: 0 };

  put(
    window,
    "MediaMetadata",
    class {
      constructor(init: MediaMetadataInit) {
        Object.assign(this, init);
      }
    },
  );

  const sendCover = async (m: MediaMetadataInit) => {
    const src = m.artwork?.[0]?.src;
    if (!src) return;
    const img = await createImageBitmap(await (await fetch(src)).blob());
    const k = Math.min(1, 512 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    img.close();
    if (meta === m) send({ cover: c.toDataURL("image/jpeg", 0.85).split(",", 2)[1] });
  };

  put(navigator, "mediaSession", {
    get metadata() {
      return meta;
    },
    set metadata(m: MediaMetadataInit | null) {
      meta = m;
      if (!m) {
        send({ stop: true });
        return;
      }
      send({ title: m.title ?? "", artist: m.artist ?? "" });
      sendCover(m).catch(() => {});
    },
    get playbackState() {
      return state;
    },
    set playbackState(s: MediaSessionPlaybackState) {
      if (s === state) return;
      state = s;
      last.at = 0; // место в треке отправить заново
      if (s !== "none") send({ playing: s === "playing" });
    },
    // Плеер сообщает место четыре раза в секунду, телефон считает сам: говорим, только когда разошлись
    setPositionState(p?: MediaPositionState) {
      if (!p) return;
      const { duration = 0, position = 0, playbackRate: rate = 1 } = p;
      const now = Date.now();
      const expect = last.position + (state === "playing" ? ((now - last.at) / 1000) * last.rate : 0);
      if (last.at && duration === last.duration && rate === last.rate && Math.abs(expect - position) < 1.5) return;
      last = { duration, position, rate, at: now };
      send({ duration, position, rate });
    },
    setActionHandler(a: MediaSessionAction, fn: MediaSessionActionHandler | null) {
      actions[a] = fn;
    },
  });
  onEvent.media = (v) => {
    for (const [a, t] of Object.entries(v as Record<string, number>)) actions[a as MediaSessionAction]?.({ action: a as MediaSessionAction, seekTime: t });
  };
}

if (shell) connect(shell);
