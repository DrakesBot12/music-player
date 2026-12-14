// Прямая связь двух устройств (WebRTC). Через Supabase они только знакомятся: пара коротких
// сообщений, зашифрованных ключом из QR-кода. Музыка идёт напрямую и на сервер не попадает.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { sb } from "../storage/cloud";

export interface LinkEvents {
  /** Соединились (в том числе заново после обрыва) */
  open(): void;
  /** Связь пропала; гость сам пробует снова */
  lost(): void;
  message(m: unknown): void;
  bytes(b: ArrayBuffer): void;
  /** Не получается даже познакомиться: нет интернета */
  offline(): void;
}
export interface Link {
  send(m: unknown): void;
  /** Ждёт, пока соединение не разгрузится. Ошибка — связь оборвалась. */
  bytes(b: Uint8Array<ArrayBuffer>): Promise<void>;
  close(): void;
}

/** Куски, на которые режем файлы и длинные списки */
export const CHUNK = 64 * 1024;
const TEXT_CHUNK = 16 * 1024;
const BUFFER = 4 * 1024 * 1024;
const ICE = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Код для QR: половина — имя комнаты, половина — ключ. */
export const newCode = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const isCode = (s: string) => /^[\w-]{43}$/.test(s);

type Signal = { hello: true } | { n: string; sdp: RTCSessionDescriptionInit } | { n: string; ice: RTCIceCandidateInit };

/** host показывает QR-код и зовёт, guest по нему пришёл и стучится. */
export function openLink(role: "host" | "guest", code: string, on: LinkEvents): Link {
  const raw = unb64(code);
  const key = crypto.subtle.importKey("raw", raw.slice(16), "AES-GCM", false, ["encrypt", "decrypt"]);
  const other = role === "host" ? "guest" : "host";
  const ch: RealtimeChannel = sb().channel(`lira-transfer-${b64(raw.slice(0, 16))}`);

  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  /** Номер попытки: сообщения прошлой попытки не мешают новой */
  let n = "";
  let since = 0;
  let wait: RTCIceCandidateInit[] = [];
  let out: Promise<unknown> = Promise.resolve();
  let inn: Promise<unknown> = Promise.resolve();

  const signal = (m: Signal) => {
    out = out
      .then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key, new TextEncoder().encode(JSON.stringify(m)));
        if (!closed) await ch.send({ type: "broadcast", event: role, payload: { v: `${b64(iv)}.${b64(new Uint8Array(body))}` } });
      })
      .catch((e) => console.warn("Передача: сообщение не ушло", e));
  };

  const drop = () => {
    const was = dc?.readyState === "open" || dc?.readyState === "closing";
    const old = pc;
    pc = null;
    dc = null;
    old?.close();
    return was;
  };
  const lost = (of: RTCPeerConnection) => {
    if (closed || pc !== of) return;
    drop();
    on.lost();
  };

  const wire = (c: RTCDataChannel, of: RTCPeerConnection) => {
    dc = c;
    c.binaryType = "arraybuffer";
    c.bufferedAmountLowThreshold = BUFFER / 4;
    let text = "";
    c.onopen = () => pc === of && on.open();
    c.onclose = () => lost(of);
    c.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (pc !== of) return;
      if (typeof e.data !== "string") return on.bytes(e.data);
      text += e.data.slice(1);
      if (e.data[0] === "+") return; // продолжение следует
      const whole = text;
      text = "";
      on.message(JSON.parse(whole));
    };
  };

  const peer = () => {
    drop();
    wait = [];
    since = Date.now();
    const p = new RTCPeerConnection({ iceServers: ICE });
    const mine = n;
    pc = p;
    p.onicecandidate = (e) => e.candidate && pc === p && signal({ n: mine, ice: e.candidate.toJSON() });
    p.onconnectionstatechange = () => p.connectionState === "failed" && lost(p);
    if (role === "host") wire(p.createDataChannel("lira"), p);
    else p.ondatachannel = (e) => wire(e.channel, p);
    return p;
  };

  const hear = async (m: Signal) => {
    if ("hello" in m) {
      // уже соединены или как раз соединяемся — второй телефон не вклинится
      if (role !== "host" || dc?.readyState === "open" || (pc && Date.now() - since < 8000)) return;
      n = crypto.randomUUID();
      const p = peer();
      await p.setLocalDescription();
      signal({ n, sdp: p.localDescription!.toJSON() });
    } else if ("sdp" in m) {
      if (role === "guest") {
        if (dc?.readyState === "open") return;
        n = m.n;
        peer();
      } else if (m.n !== n) return;
      const p = pc;
      if (!p) return;
      await p.setRemoteDescription(m.sdp);
      for (const c of wait) await p.addIceCandidate(c);
      wait = [];
      if (role === "guest") {
        await p.setLocalDescription();
        signal({ n, sdp: p.localDescription!.toJSON() });
      }
    } else if (m.n === n && pc) {
      if (pc.remoteDescription) await pc.addIceCandidate(m.ice);
      else wait.push(m.ice);
    }
  };

  ch.on("broadcast", { event: other }, ({ payload }: { payload?: { v?: unknown } }) => {
    const v = payload?.v;
    if (typeof v !== "string") return;
    inn = inn
      .then(async () => {
        const [iv, body] = v.split(".").map(unb64);
        const text = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await key, body);
        if (!closed) await hear(JSON.parse(new TextDecoder().decode(text)) as Signal);
      })
      .catch((e) => console.warn("Передача: сообщение не разобрано", e));
  });

  const knock = () => {
    if (dc?.readyState === "open" || (pc && Date.now() - since < 10_000)) return;
    signal({ hello: true });
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  ch.subscribe((s) => {
    if (closed) return;
    if (s === "SUBSCRIBED") {
      if (role === "host" || timer) return;
      knock();
      timer = setInterval(knock, 3000);
    } else if (s !== "CLOSED" && dc?.readyState !== "open") on.offline();
  });

  return {
    send(m) {
      if (dc?.readyState !== "open") return;
      const s = JSON.stringify(m);
      for (let i = 0; i < s.length; i += TEXT_CHUNK) dc.send((i + TEXT_CHUNK < s.length ? "+" : ".") + s.slice(i, i + TEXT_CHUNK));
    },
    async bytes(b) {
      const c = dc;
      if (c)
        while (c.readyState === "open" && c.bufferedAmount > BUFFER)
          await new Promise<void>((ok) => {
            c.onbufferedamountlow = () => ok();
            setTimeout(ok, 250);
          });
      if (!c || c !== dc || c.readyState !== "open") throw new Error("Связь оборвалась");
      c.send(b);
    },
    close() {
      closed = true;
      clearInterval(timer);
      drop();
      void sb().removeChannel(ch);
    },
  };
}

/** Не давать экрану гаснуть: погаснет — браузер остановит страницу. Возвращает, как отпустить. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let off = false;
  const take = () => {
    if (off || document.visibilityState !== "visible") return;
    navigator.wakeLock?.request("screen").then(
      (l) => (off ? void l.release() : (lock = l)),
      () => {},
    );
  };
  take();
  document.addEventListener("visibilitychange", take);
  return () => {
    off = true;
    document.removeEventListener("visibilitychange", take);
    void lock?.release().catch(() => {});
  };
}
