"use client";
// Мелочи редактора наклеек: наборы, размеры, счёт углов и чтение своих картинок.
import { type Shape, type Tool } from "@/lib/stickers";

export type Brush = Tool | "eraser";
export type P = { x: number; y: number };
/** Приближение: во сколько раз и куда сдвинуто от середины, px */
export type View = P & { k: number };
export const FLAT: View = { k: 1, x: 0, y: 0 };
export const CLOSEST = 6;

export const NAMES: Record<Shape, string> = {
  blot: "Клякса",
  star: "Звезда",
  heart: "Сердечко",
  bolt: "Молния",
  smile: "Смайл",
  fire: "Огонь",
  flower: "Цветок",
  tape: "Скотч",
};
export const EMOJI = [
  ..."😀😂🥹😍🥰😎🤩😜🤪😏🥲😭😤😡🤯🥶🥵😴🤡💀👻👽🤖😈😻🙈🦄🐸🐼🦊🐺🐝🦋🌸🌹🌻🍀🌴🌵🍄🌙🌟💫⚡🔥🌈🌊🍓🍒🍑🍕🍩🍭🧃🎧🎸🎹🥁🎤🎵🎶📼💿📻🎮🛹🚀🛸💎💰👑🎀🎈🎉💋💅👀🧠👍🤘🤙🙏💪💯💔💜🖤💚💙🧡✨",
  "❤️",
  "✌️",
  "☀️",
  "❄️",
  "☠️",
];
export const COLORS = ["#ffffff", "#15151a", "#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#0a84ff", "#8e5cff", "#ff5fa2"];
export const WIDTH: Record<Brush, number> = { pen: 12, marker: 34, spray: 80, eraser: 50 };
export const HEX = /^#[0-9a-f]{6}$/i;
export const uid = () => crypto.randomUUID();
export const seed = () => Math.floor(Math.random() * 1e9);
export const any = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];
/** Куда ложится новая наклейка: около середины и чуть криво */
export const spot = () => ({ id: uid(), x: 0.36 + Math.random() * 0.28, y: 0.32 + Math.random() * 0.3, scale: 1, turn: Math.round(Math.random() * 24 - 12), wide: 1, tall: 1 });

export const deg = (a: P, b: P) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
export const far = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
/** Точки мазка: до десятых, иначе вблизи видно ступеньки */
export const fine = (v: number) => Math.round(v * 10) / 10;
/** Почти ровно — ставим ровно */
export const snap = (v: number) => {
  const r = Math.round(v / 90) * 90;
  return Math.abs(v - r) < 3.5 ? r : v;
};

export function textSize(text: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = "700 90px Caveat, cursive";
  return { w: Math.max(40, Math.round(ctx.measureText(text).width) + 16), h: 96 };
}

/** Своя картинка: ужимаем, чтобы папка трека не распухла; прозрачность остаётся */
export async function readImage(file: File) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 700 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * k));
  canvas.height = Math.max(1, Math.round(bmp.height * k));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  let src = canvas.toDataURL("image/webp", 0.88);
  // Safari не умеет сохранять webp и молча отдаёт png
  if (!src.startsWith("data:image/webp") && file.type === "image/jpeg") src = canvas.toDataURL("image/jpeg", 0.88);
  const z = 260 / Math.max(canvas.width, canvas.height);
  return { src, w: Math.round(canvas.width * z), h: Math.round(canvas.height * z) };
}
