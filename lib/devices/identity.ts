// У каждого устройства своя пара ключей. Открытый лежит в общем списке, закрытый с устройства не уходит.
// Нужны, чтобы отключить потерянный телефон: новый общий ключ остальные получают так, что он его не прочтёт.
import { get, set } from "idb-keyval";
import { b64, unb64 } from "../base64";

const KEY = "lira:own-keys";
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;
let pair: Promise<CryptoKeyPair> | null = null;

const own = () =>
  (pair ??= (async () => {
    const old = await get<CryptoKeyPair>(KEY);
    if (old?.privateKey) return old;
    const made = await crypto.subtle.generateKey(CURVE, false, ["deriveKey"]);
    await set(KEY, made);
    return made;
  })().catch((e) => {
    pair = null;
    throw e;
  }));

export const myPub = async () => b64(new Uint8Array(await crypto.subtle.exportKey("raw", (await own()).publicKey)));

async function shared(pub: string) {
  const theirs = await crypto.subtle.importKey("raw", unb64(pub), CURVE, false, []);
  return crypto.subtle.deriveKey({ name: "ECDH", public: theirs }, (await own()).privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

/** Запечатать для устройства с этим открытым ключом: вскрыть сможет только оно, а оно поймёт, что это от нас */
export async function sealFor(pub: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await shared(pub), new TextEncoder().encode(text));
  return `${b64(iv)}.${b64(new Uint8Array(body))}`;
}
export async function openFrom(pub: string, sealed: string) {
  const [iv, body] = sealed.split(".").map(unb64);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await shared(pub), body));
}
