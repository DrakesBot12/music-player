// Прямая связь двух устройств (WebRTC). Через Supabase они только знакомятся: пара коротких
// сообщений, зашифрованных ключом из QR-кода. Музыка идёт напрямую и на сервер не попадает.
// Если телефон — приложение Лиры в той же сети, компьютер несёт файлы ему напрямую по Wi-Fi (lan.ts).
import { codeKey, openRoom } from "../devices/room";
import { hearLan, reachLan, type Lan, type LanEar } from "./lan";

export interface LinkEvents {
  /** Соединились (в том числе заново после обрыва) */
  open(): void;
  /** Связь пропала; гость сам пробует снова */
  lost(): void;
  message(m: unknown): void;
  bytes(b: ArrayBuffer): void;
  /** Не получается даже познакомиться: нет интернета */
  offline(): void;
  /** Браузер спрашивает разрешение на домашнюю сеть */
  ask?(on: boolean): void;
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

type Signal = { hello: true; lan?: string[] } | { bye: true } | { n: string; sdp: RTCSessionDescriptionInit } | { n: string; ice: RTCIceCandidateInit };

/** host показывает QR-код и зовёт, guest по нему пришёл и стучится. */
export function openLink(role: "host" | "guest", code: string, on: LinkEvents): Link {
  const key = codeKey(code);

  let closed = false;
  let pc: RTCPeerConnection | null = null;
  let dc: RTCDataChannel | null = null;
  /** Номер попытки: сообщения прошлой попытки не мешают новой */
  let n = "";
  let since = 0;
  let wait: RTCIceCandidateInit[] = [];
  let lan: Lan | null = null;
  let ear: LanEar | null = null;
  let trying = false;
  const open = () => !!lan || !!ear?.on || dc?.readyState === "open";

  const signal = (m: Signal) => room.say(m);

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

  let inn: Promise<unknown> = Promise.resolve();
  const hear = async (m: Signal) => {
    if ("bye" in m) {
      if (ear?.on) ear.drop();
      return;
    }
    if ("hello" in m) {
      // уже соединены или как раз соединяемся — второй телефон не вклинится
      if (role !== "host" || trying || open() || (pc && Date.now() - since < 8000)) return;
      if (m.lan?.length) {
        trying = true;
        lan = await reachLan(m.lan, key, {
          ask: (v) => on.ask?.(v),
          message: on.message,
          lost() {
            if (closed || !lan) return;
            lan = null;
            signal({ bye: true });
            on.lost();
          },
        });
        trying = false;
        if (closed) return lan?.close();
        if (lan) return on.open();
      }
      n = crypto.randomUUID();
      const p = peer();
      await p.setLocalDescription();
      signal({ n, sdp: p.localDescription!.toJSON() });
    } else if ("sdp" in m) {
      if (role === "guest") {
        if (open()) return;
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

  const knock = () => {
    if (open() || (pc && Date.now() - since < 10_000)) return;
    signal({ hello: true, lan: ear?.urls });
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const room = openRoom(
    "transfer",
    code,
    {
      async ready() {
        if (role === "host" || timer) return;
        timer = setInterval(knock, 3000);
        ear = await hearLan(key, {
          open() {
            drop();
            on.open();
          },
          lost: () => on.lost(),
          message: on.message,
          bytes: on.bytes,
        });
        if (closed) return ear?.close();
        knock();
      },
      offline: () => !open() && on.offline(),
      hear(m) {
        inn = inn.then(() => (closed ? undefined : hear(m as Signal))).catch((e) => console.warn("Передача: знакомство сорвалось", e));
      },
    },
    role,
    role === "host" ? "guest" : "host",
  );

  return {
    send(m) {
      const s = JSON.stringify(m);
      if (lan) return lan.text(s);
      if (ear?.on) return ear.text(s);
      if (dc?.readyState !== "open") return;
      for (let i = 0; i < s.length; i += TEXT_CHUNK) dc.send((i + TEXT_CHUNK < s.length ? "+" : ".") + s.slice(i, i + TEXT_CHUNK));
    },
    async bytes(b) {
      if (lan) return lan.bytes(b);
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
      lan?.close();
      ear?.close();
      room.close();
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
