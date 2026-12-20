// Комната: короткие зашифрованные сообщения между своими устройствами. Supabase их только разносит
// и прочитать не может. Работает и через VPN: оба устройства сами выходят в интернет.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { b64, unb64 } from "../base64";
import { sb } from "../storage/cloud";

export interface Room {
  say(m: unknown): void;
  close(): void;
}
export interface RoomEvents {
  ready(): void;
  offline(): void;
  hear(m: unknown): void;
}

/** Код для QR: половина — имя комнаты, половина — ключ. */
export const newCode = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const isCode = (s: unknown): s is string =>
  typeof s === "string" && /^[\w-]{43}$/.test(s);
export const codeKey = (code: string) =>
  crypto.subtle.importKey("raw", unb64(code).slice(16), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

/** mine, theirs — чтобы передающий и принимающий не путали, кто говорит; в общей комнате все равны */
export function openRoom(
  name: string,
  code: string,
  on: RoomEvents,
  mine = "m",
  theirs = "m",
): Room {
  const key = codeKey(code);
  let ch: RealtimeChannel | null = null;
  let closed = false;
  /** Вошли: до этого говорить некому, о себе расскажем в ready */
  let up = false;
  let out: Promise<unknown> = Promise.resolve();
  let inn: Promise<unknown> = Promise.resolve();

  void sb().then((c) => {
    if (closed) return;
    ch = c.channel(`lira-${name}-${b64(unb64(code).slice(0, 16))}`);
    ch.on(
      "broadcast",
      { event: theirs },
      ({ payload }: { payload?: { v?: unknown } }) => {
        const v = payload?.v;
        if (typeof v !== "string") return;
        inn = inn
          .then(async () => {
            const [iv, body] = v.split(".").map(unb64);
            const text = await crypto.subtle.decrypt(
              { name: "AES-GCM", iv },
              await key,
              body,
            );
            if (!closed) on.hear(JSON.parse(new TextDecoder().decode(text)));
          })
          .catch((e) => console.warn("Сообщение не разобрано", e));
      },
    );
    ch.subscribe((s) => {
      if (closed) return;
      up = s === "SUBSCRIBED";
      if (up) on.ready();
      else if (s !== "CLOSED") on.offline();
    });
  });

  return {
    say(m) {
      out = out
        .then(async () => {
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const body = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            await key,
            new TextEncoder().encode(JSON.stringify(m)),
          );
          if (!closed && up && ch)
            await ch.send({
              type: "broadcast",
              event: mine,
              payload: { v: `${b64(iv)}.${b64(new Uint8Array(body))}` },
            });
        })
        .catch((e) => console.warn("Сообщение не ушло", e));
    },
    close() {
      // последнее «пока» должно успеть уйти
      void out.finally(() => {
        closed = true;
        if (ch) void sb().then((c) => c.removeChannel(ch!));
      });
    },
  };
}
