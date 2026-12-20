// Коробка в облаке: лайки и плейлисты, зашифрованные на устройстве. Ключ есть только у своих
// устройств (приходит вместе с музыкой по QR-коду), база видит набор случайных букв.
import { b64, unb64 } from "../base64";
import { sb } from "../storage/cloud";

export const newKey = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const isKey = (v: unknown): v is string => typeof v === "string" && /^[\w-]{43}$/.test(v);

async function derive(key: string, what: string) {
  const raw = new Uint8Array([...new TextEncoder().encode(what), ...unb64(key)]);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
}
/** what — коробок у ключа две: сама библиотека и записка о переезде (moved.ts) */
const boxId = async (key: string, what = "lira-box") => [...(await derive(key, what))].map((x) => x.toString(16).padStart(2, "0")).join("");
const secret = async (key: string) => crypto.subtle.importKey("raw", await derive(key, "lira-key"), "AES-GCM", false, ["encrypt", "decrypt"]);

const through = (b: Uint8Array<ArrayBuffer>, t: CompressionStream | DecompressionStream) =>
  new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer().then((x) => new Uint8Array(x));

async function pack(key: string, value: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const small = await through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream("gzip"));
  const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await secret(key), small);
  return `${b64(iv)}.${b64(new Uint8Array(body))}`;
}
async function unpack(key: string, text: string): Promise<unknown> {
  const [iv, body] = text.split(".").map(unb64);
  const small = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await secret(key), body);
  return JSON.parse(new TextDecoder().decode(await through(new Uint8Array(small), new DecompressionStream("gzip"))));
}

/** null — коробки ещё нет; value === undefined — версия та же, что и known. */
export async function readBox(key: string, known: number, what?: string): Promise<{ rev: number; value?: unknown } | null> {
  const { data, error } = await (await sb()).rpc("sync_get", { box: await boxId(key, what), known });
  if (error) throw error;
  const row = data as { rev?: number; data?: string | null } | null;
  if (!row?.rev) return null;
  return { rev: row.rev, value: row.data ? await unpack(key, row.data) : undefined };
}

/** Новая версия; null — другое устройство успело записать раньше. */
export async function writeBox(key: string, expect: number, value: unknown, what?: string): Promise<number | null> {
  const { data, error } = await (await sb()).rpc("sync_put", { box: await boxId(key, what), expect, body: await pack(key, value) });
  if (error) throw error;
  return typeof data === "number" ? data : null;
}

export async function dropBox(key: string) {
  const { error } = await (await sb()).rpc("sync_drop", { box: await boxId(key) });
  if (error) throw error;
}
