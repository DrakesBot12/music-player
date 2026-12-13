// Наклейки и рисунки на кассете и пластинке трека. Лежат в папке трека: stickers.json.
export const STICKERS_JSON = "stickers.json";

export const SHAPES = ["blot", "star", "heart", "bolt", "smile", "fire", "flower", "tape"] as const;
export type Shape = (typeof SHAPES)[number];
export type Tool = "pen" | "marker" | "spray";

/** Мазок: точки x, y подряд, в единицах наклейки от её центра */
export interface Stroke {
  tool: Tool;
  color: string;
  width: number;
  points: number[];
}

interface Base {
  id: string;
  /** Центр — доля ширины и высоты корпуса: на телефоне кассета другой формы, а наклейка на том же месте */
  x: number;
  y: number;
  /** Во сколько раз крупнее исходного */
  scale: number;
  /** Поворот, градусы */
  turn: number;
  /** Растянута вширь и ввысь */
  wide: number;
  tall: number;
}
export type Sticker = Base &
  (
    | { kind: "shape"; shape: Shape; color: string; seed: number }
    | { kind: "letter"; text: string; color: string; seed: number }
    | { kind: "emoji"; text: string }
    | { kind: "text"; text: string; color: string; w: number; h: number }
    | { kind: "image"; src: string; w: number; h: number }
    | { kind: "draw"; strokes: Stroke[]; w: number; h: number }
  );

/** Что украшают: у кассеты и пластинки наклейки свои */
export type Deck = "cassette" | "vinyl";
export type Stickers = Record<Deck, Sticker[]>;
export const NO_STICKERS: Stickers = { cassette: [], vinyl: [] };

export const MAX_STICKERS = 150;
export const MAX_IMAGES = 20;
export const MAX_TEXT = 60;
/** Чисел в точках всех мазков одной кассеты */
export const MAX_POINTS = 60000;
const MAX_IMAGE_CHARS = 1_500_000;

/** Все эмодзи из строки; составные (семья, флаг, цвет кожи) остаются целыми */
export function findEmoji(v: string): string[] {
  const parts = [...new Intl.Segmenter("ru", { granularity: "grapheme" }).segment(v.slice(0, 400))].map((x) => x.segment);
  return parts.filter((x) => x.length <= 32 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(x));
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, or: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
const color = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : "#ffffff");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

function stroke(v: unknown): Stroke | null {
  if (!isObj(v) || !Array.isArray(v.points) || v.points.length < 2) return null;
  const points = v.points.slice(0, MAX_POINTS).map((n) => num(n, -4000, 4000, 0));
  if (points.length % 2) points.pop();
  return { tool: v.tool === "marker" || v.tool === "spray" ? v.tool : "pen", color: color(v.color), width: num(v.width, 1, 200, 10), points };
}

/** Файл могли принести с чужой музыкой: берём только своё, картинки — только внутри файла, без ссылок наружу */
export function sanitizeStickers(raw: unknown): Stickers {
  return isObj(raw) ? { cassette: side(raw.items), vinyl: side(raw.vinyl) } : NO_STICKERS;
}

function side(list: unknown): Sticker[] {
  if (!Array.isArray(list)) return [];
  const out: Sticker[] = [];
  let images = 0;
  let points = 0;
  for (const v of list.slice(0, MAX_STICKERS)) {
    if (!isObj(v)) continue;
    const base: Base = {
      id: crypto.randomUUID(),
      x: num(v.x, -0.5, 1.5, 0.5),
      y: num(v.y, -0.5, 1.5, 0.5),
      scale: num(v.scale, 0.05, 20, 1),
      turn: num(v.turn, -3600, 3600, 0),
      wide: num(v.wide, 0.02, 60, 1),
      tall: num(v.tall, 0.02, 60, 1),
    };
    const seed = num(v.seed, 0, 1e9, 1);
    const size = { w: num(v.w, 1, 4000, 100), h: num(v.h, 1, 4000, 100) };
    if (v.kind === "shape" && SHAPES.includes(v.shape as Shape)) out.push({ ...base, kind: "shape", shape: v.shape as Shape, color: color(v.color), seed });
    else if (v.kind === "letter" && text(v.text, 2)) out.push({ ...base, kind: "letter", text: text(v.text, 2), color: color(v.color), seed });
    else if (v.kind === "emoji" && findEmoji(text(v.text, 32))[0]) out.push({ ...base, kind: "emoji", text: findEmoji(text(v.text, 32))[0] });
    else if (v.kind === "text" && text(v.text, MAX_TEXT)) out.push({ ...base, kind: "text", text: text(v.text, MAX_TEXT), color: color(v.color), ...size });
    else if (
      v.kind === "image" &&
      typeof v.src === "string" &&
      v.src.length <= MAX_IMAGE_CHARS &&
      /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(v.src) &&
      images++ < MAX_IMAGES
    )
      out.push({ ...base, kind: "image", src: v.src, ...size });
    else if (v.kind === "draw" && Array.isArray(v.strokes)) {
      const strokes = v.strokes.map(stroke).filter((s): s is Stroke => !!s && (points += s.points.length) <= MAX_POINTS);
      if (strokes.length) out.push({ ...base, kind: "draw", strokes, ...size });
    }
  }
  return out;
}

export const stickersFile = ({ cassette, vinyl }: Stickers) => {
  const bare = (list: Sticker[]) => list.map((x) => ({ ...x, id: undefined }));
  return JSON.stringify({ version: 1, items: bare(cassette), vinyl: bare(vinyl) });
};

/** Размер до scale, в тех же единицах: корень из площади кассеты или пластинки — 1000 */
export function stickerSize(s: Sticker): { w: number; h: number } {
  const { w, h } = plainSize(s);
  return { w: w * s.wide, h: h * s.tall };
}

function plainSize(s: Sticker): { w: number; h: number } {
  if (s.kind === "shape") return s.shape === "tape" ? { w: 190, h: 46 } : { w: 110, h: 110 };
  if (s.kind === "letter") return { w: 74, h: 84 };
  if (s.kind === "emoji") return { w: 108, h: 108 };
  return { w: s.w, h: s.h };
}

/** Во сколько раз наклейка на экране крупнее своих единиц (w × h — корпус в пикселях) */
export function stickerZoom(s: Sticker, w: number, h: number) {
  const k = Math.sqrt(w * h) / 1000;
  if (s.kind !== "draw") return k * s.scale;
  // рисунок во всю кассету на кассете другой формы ужимаем, а не обрезаем
  return Math.min(k * s.scale, (w * 1.02) / (s.w * s.wide), (h * 1.02) / (s.h * s.tall));
}

/** Мазки → один рисунок: центр в середине, точки от него. w × h — корпус в пикселях */
export function drawing(strokes: Stroke[], w: number, h: number): Extract<Sticker, { kind: "draw" }> | null {
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes)
    for (let i = 0; i < s.points.length; i += 2) {
      const r = s.width / 2;
      x1 = Math.min(x1, s.points[i] - r);
      x2 = Math.max(x2, s.points[i] + r);
      y1 = Math.min(y1, s.points[i + 1] - r);
      y2 = Math.max(y2, s.points[i + 1] + r);
    }
  if (x1 > x2) return null;
  const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
  const k = Math.sqrt(w * h) / 1000;
  const n = (v: number) => Math.round(v * 10) / 10;
  return {
    id: crypto.randomUUID(),
    kind: "draw",
    x: (cx * k) / w,
    y: (cy * k) / h,
    scale: 1,
    turn: 0,
    wide: 1,
    tall: 1,
    w: n(x2 - x1),
    h: n(y2 - y1),
    strokes: strokes.map((s) => ({ ...s, points: s.points.map((p, i) => n(p - (i % 2 ? cy : cx))) })),
  };
}

/** Ластик: вынуть точки рядом с (x, y); мазок рвётся на куски */
export function erase(strokes: Stroke[], x: number, y: number, r: number): Stroke[] {
  let hit = false;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const far = (r + (s.tool === "spray" ? s.width * 0.3 : s.width / 2)) ** 2;
    let run: number[] = [];
    const runs: number[][] = [];
    for (let i = 0; i < s.points.length; i += 2) {
      if ((s.points[i] - x) ** 2 + (s.points[i + 1] - y) ** 2 < far) {
        if (run.length) runs.push(run);
        run = [];
      } else run.push(s.points[i], s.points[i + 1]);
    }
    if (run.length) runs.push(run);
    if (runs.length === 1 && runs[0].length === s.points.length) out.push(s);
    else {
      hit = true;
      for (const points of runs) out.push({ ...s, points });
    }
  }
  return hit ? out : strokes;
}
