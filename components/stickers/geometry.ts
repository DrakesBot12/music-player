// Счёт для редактора наклеек: что станет с наклейкой, рисунком и видом, когда тянут пальцем или мышью.
import { drawing, erase, stickerSize, stickerZoom, type Sticker, type Stroke } from "@/lib/stickers";
import { CLOSEST, deg, far, fine, snap, type P, type View } from "./kit";

/** Холст: размер на экране, единица (тысячная доля размера) и во сколько раз он больше настоящего */
export interface Canvas {
  w: number;
  h: number;
  unit: number;
  zoom: number;
}

export type Side = "left" | "right" | "top" | "bottom";
export type Grab = { kind: "move" | "size" | "turn" | "pinch" | Side; id: string; from: Sticker; p: P[]; moved: boolean };
export type Pan = { kind: "view"; p: P[]; from: View };

/** Стереть ластиком толщиной width всё, что под точкой */
export const rub = (items: Sticker[], p: P, width: number, { w, h, unit }: Canvas) =>
  items.reduce<Sticker[]>((out, x) => {
    if (x.kind !== "draw") return [...out, x];
    const z = stickerZoom(x, w, h);
    const [dx, dy, a] = [p.x - x.x * w, p.y - x.y * h, (-x.turn * Math.PI) / 180];
    const [px, py] = [(dx * Math.cos(a) - dy * Math.sin(a)) / z / x.wide, (dx * Math.sin(a) + dy * Math.cos(a)) / z / x.tall];
    const strokes = erase(x.strokes, px, py, (width * unit) / 2 / z / Math.sqrt(x.wide * x.tall));
    if (strokes === x.strokes) return [...out, x];
    return strokes.length ? [...out, { ...x, strokes }] : out;
  }, []);

/** От мелкой крошки до двух кассет */
const limit = (x: Sticker, scale: number, { w, h, unit, zoom }: Canvas) => {
  const size = stickerSize(x);
  const big = Math.max(size.w, size.h) * unit;
  return Math.min((Math.max(w, h) * 2) / big, Math.max((14 * zoom) / big, scale));
};

/** Что поменяется у наклейки; null — пока ничего */
export function pull(a: Grab, p: P, fingers: P[], c: Canvas): Partial<Sticker> | null {
  const { w, h, zoom } = c;
  const { from } = a;
  const mid = { x: from.x * w, y: from.y * h };
  switch (a.kind) {
    case "move": {
      if (!a.moved && far(a.p[0], p) < 3) return null;
      // совсем за край не увозим — потом не достать
      const keep = (v: number) => Math.min(1.02, Math.max(-0.02, v));
      return { x: keep(from.x + (p.x - a.p[0].x) / w), y: keep(from.y + (p.y - a.p[0].y) / h) };
    }
    case "turn":
      return { turn: snap(from.turn + deg(mid, p) - deg(mid, a.p[0])) };
    case "size":
      return { scale: limit(from, (from.scale * far(mid, p)) / Math.max(8, far(mid, a.p[0])), c) };
    case "pinch": {
      const [q1, q2] = fingers;
      if (!q2) return null;
      return {
        scale: limit(from, (from.scale * far(q1, q2)) / Math.max(8, far(a.p[0], a.p[1])), c),
        turn: snap(from.turn + deg(q1, q2) - deg(a.p[0], a.p[1])),
        x: from.x + (q1.x + q2.x - a.p[0].x - a.p[1].x) / 2 / w,
        y: from.y + (q1.y + q2.y - a.p[0].y - a.p[1].y) / 2 / h,
      };
    }
    default: {
      // тянут за сторону: противоположная стоит на месте
      const flat = a.kind === "left" || a.kind === "right";
      const sign = a.kind === "left" || a.kind === "top" ? -1 : 1;
      const r = (from.turn * Math.PI) / 180;
      const [ux, uy] = flat ? [Math.cos(r) * sign, Math.sin(r) * sign] : [-Math.sin(r) * sign, Math.cos(r) * sign];
      const was = (flat ? stickerSize(from).w : stickerSize(from).h) * stickerZoom(from, w, h);
      const now = Math.min(Math.max(w, h) * 2, Math.max(8 * zoom, was + (p.x - a.p[0].x) * ux + (p.y - a.p[0].y) * uy));
      const shift = (now - was) / 2;
      return { x: from.x + (ux * shift) / w, y: from.y + (uy * shift) / h, ...(flat ? { wide: (from.wide * now) / was } : { tall: (from.tall * now) / was }) };
    }
  }
}

/** Вид после сдвига одним пальцем или щипка двумя; r — место под редактор на экране */
export function pan(a: Pan, [q1, q2]: P[], r: DOMRect): View {
  const [p1, p2] = a.p;
  const two = p2 && q2;
  const k = two ? Math.min(CLOSEST, Math.max(1, (a.from.k * far(q1, q2)) / Math.max(8, far(p1, p2)))) : a.from.k;
  const mid = (u: P, v: P | undefined, on: "x" | "y") => (v ? (u[on] + v[on]) / 2 : u[on]) - (on === "x" ? r.left + r.width / 2 : r.top + r.height / 2);
  const go = (on: "x" | "y") => mid(q1, two && q2, on) - ((mid(p1, two && p2, on) - a.from[on]) * k) / a.from.k;
  return { k, x: go("x"), y: go("y") };
}

/** Продлить мазок до новых точек; k — приближение */
export function stretch(stroke: Stroke, to: P[], unit: number, k: number): Stroke {
  const points = [...stroke.points];
  // частые точки: линия не рубится на быстром движении, а ластик стирает ровно
  const gap = stroke.tool === "spray" ? stroke.width / 7 : Math.max(3 / k, stroke.width / 4 / Math.sqrt(k));
  for (const q of to) {
    const [x, y] = [q.x / unit, q.y / unit];
    const [px, py] = [points[points.length - 2], points[points.length - 1]];
    const n = Math.floor(Math.hypot(x - px, y - py) / gap);
    for (let i = 1; i <= n; i++) points.push(fine(px + ((x - px) * i) / n), fine(py + ((y - py) * i) / n));
  }
  return points.length === stroke.points.length ? stroke : { ...stroke, points };
}

/** Рисунок, к которому можно дорисовывать: его не двигали и не тянули */
export const untouched = (x: Sticker | undefined) => (x?.kind === "draw" && x.turn === 0 && x.scale === 1 && x.wide === 1 && x.tall === 1 ? x : null);

/** Новый мазок вместе с прежним рисунком — одна вещь */
export function join(old: ReturnType<typeof untouched>, stroke: Stroke, { w, h, unit }: Canvas) {
  const [cx, cy] = old ? [(old.x * w) / unit, (old.y * h) / unit] : [0, 0];
  const was = old ? old.strokes.map((x) => ({ ...x, points: x.points.map((v, i) => v + (i % 2 ? cy : cx)) })) : [];
  return drawing([...was, stroke], w, h);
}
