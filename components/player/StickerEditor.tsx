"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Track } from "@/lib/types";
import {
  drawing,
  erase,
  findEmoji,
  MAX_IMAGES,
  MAX_POINTS,
  MAX_STICKERS,
  MAX_TEXT,
  NO_STICKERS,
  SHAPES,
  stickerSize,
  stickerZoom,
  type Deck,
  type Shape,
  type Sticker,
  type Stroke,
  type Tool,
} from "@/lib/stickers";
import { loadStickers, saveStickers, useStickers } from "@/store/stickers";
import { toast } from "@/store/ui";
import { Field, Seg, Slider } from "../panels/controls";
import { useTrackPalette } from "../hooks";
import { Icon } from "../ui/Icon";
import { useFocusTrap } from "../ui/focusTrap";
import { Placed, SHAPE_COLOR, StickerArt, StrokeArt, useBox } from "./Stickers";
import s from "./stickerEditor.module.css";

/** Размеры настоящей кассеты или пластинки: копия в редакторе такая же, чтобы наклейки легли туда же */
export interface EditorBox {
  w: number;
  h: number;
  /** Скругление: кассета — в пикселях, пластинка — круг */
  round: number | "50%";
  /** Где лежат кнопки плеера, от угла корпуса */
  buttons: { left: number; top: number; width: number; height: number; borderRadius: string }[];
}

type Tab = "shapes" | "emoji" | "text" | "draw";
type Brush = Tool | "eraser";
type P = { x: number; y: number };
/** Приближение: во сколько раз и куда сдвинуто от середины, px */
type View = P & { k: number };
const FLAT: View = { k: 1, x: 0, y: 0 };
const CLOSEST = 6;
type Action =
  | { kind: "draw"; stroke: Stroke }
  | { kind: "erase" }
  | { kind: "view"; p: P[]; from: View }
  | { kind: "move" | "size" | "turn" | "left" | "right" | "top" | "bottom" | "pinch"; id: string; from: Sticker; p: P[]; moved: boolean };

const NAMES: Record<Shape, string> = {
  blot: "Клякса",
  star: "Звезда",
  heart: "Сердечко",
  bolt: "Молния",
  smile: "Смайл",
  fire: "Огонь",
  flower: "Цветок",
  tape: "Скотч",
};
const EMOJI = [
  ..."😀😂🥹😍🥰😎🤩😜🤪😏🥲😭😤😡🤯🥶🥵😴🤡💀👻👽🤖😈😻🙈🦄🐸🐼🦊🐺🐝🦋🌸🌹🌻🍀🌴🌵🍄🌙🌟💫⚡🔥🌈🌊🍓🍒🍑🍕🍩🍭🧃🎧🎸🎹🥁🎤🎵🎶📼💿📻🎮🛹🚀🛸💎💰👑🎀🎈🎉💋💅👀🧠👍🤘🤙🙏💪💯💔💜🖤💚💙🧡✨",
  "❤️",
  "✌️",
  "☀️",
  "❄️",
  "☠️",
];
const COLORS = ["#ffffff", "#15151a", "#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#0a84ff", "#8e5cff", "#ff5fa2"];
const WIDTH: Record<Brush, number> = { pen: 12, marker: 34, spray: 80, eraser: 50 };
const HEX = /^#[0-9a-f]{6}$/i;
const uid = () => crypto.randomUUID();
const seed = () => Math.floor(Math.random() * 1e9);
const any = <T,>(list: T[]): T | undefined => list[Math.floor(Math.random() * list.length)];
/** Куда ложится новая наклейка: около середины и чуть криво */
const spot = () => ({ id: uid(), x: 0.36 + Math.random() * 0.28, y: 0.32 + Math.random() * 0.3, scale: 1, turn: Math.round(Math.random() * 24 - 12), wide: 1, tall: 1 });

const deg = (a: P, b: P) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
const far = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
/** Точки мазка: до десятых, иначе вблизи видно ступеньки */
const fine = (v: number) => Math.round(v * 10) / 10;
/** Почти ровно — ставим ровно */
const snap = (v: number) => {
  const r = Math.round(v / 90) * 90;
  return Math.abs(v - r) < 3.5 ? r : v;
};

function textSize(text: string) {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.font = "700 90px Caveat, cursive";
  return { w: Math.max(40, Math.round(ctx.measureText(text).width) + 16), h: 96 };
}

/** Своя картинка: ужимаем, чтобы папка трека не распухла; прозрачность остаётся */
async function readImage(file: File) {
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

// события из портала всплывают к родителю по React: без этого пластинка под редактором ловила бы мышь на скретч
const hush = (e: React.SyntheticEvent) => e.stopPropagation();
const quiet = { onPointerDown: hush, onPointerMove: hush, onPointerUp: hush, onPointerCancel: hush, onClick: hush };

/** Наклейки и рисунки: на весь экран; children — копия того, что украшают, в настоящем размере */
export function StickerEditor({ track, deck, box, onClose, children }: { track: Track; deck: Deck; box: EditorBox; onClose: () => void; children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusTrap(root);
  const palette = useTrackPalette(track);
  const own = useMemo(() => palette.filter((x) => HEX.test(x)), [palette]);
  const [items, setItems] = useState<Sticker[]>(() => (useStickers.getState().byId[track.id] ?? NO_STICKERS)[deck]);
  const [past, setPast] = useState<Sticker[][]>([]);
  const [future, setFuture] = useState<Sticker[][]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("shapes");
  const [brush, setBrush] = useState<Brush>("pen");
  const [widths, setWidths] = useState(WIDTH);
  const [color, setColor] = useState(own[0] ?? "#ff3b30");
  const [text, setText] = useState("");
  /** Мазок под пальцем и наклейка, которую двигают: до отпускания в историю не пишем */
  const [live, setLive] = useState<Stroke | null>(null);
  const [draft, setDraft] = useState<Sticker[] | null>(null);

  // ── сохранение: при выходе и когда вкладку прячут ──
  const latest = useRef({ items, dirty: false });
  const save = useCallback(() => {
    const v = latest.current;
    if (!v.dirty) return;
    v.dirty = false;
    void saveStickers(track.id, deck, v.items);
  }, [track.id, deck]);
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && save();
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      save();
    };
  }, [save]);
  useEffect(() => {
    // открыли раньше, чем наклейки прочитались из папки
    if (useStickers.getState().byId[track.id]) return;
    let on = true;
    void loadStickers(track.id).then(() => {
      const got = useStickers.getState().byId[track.id]?.[deck];
      if (!on || !got || latest.current.dirty) return;
      latest.current.items = got;
      setItems(got);
    });
    return () => {
      on = false;
    };
  }, [track.id, deck]);

  const put = (next: Sticker[]) => {
    setItems(next);
    latest.current = { items: next, dirty: true };
  };
  const commit = (next: Sticker[]) => {
    if (next === items) return;
    setPast([...past.slice(-60), items]);
    setFuture([]);
    put(next);
  };
  const undo = () => {
    if (!past.length) return;
    setFuture([items, ...future]);
    put(past[past.length - 1]);
    setPast(past.slice(0, -1));
  };
  const redo = () => {
    if (!future.length) return;
    setPast([...past, items]);
    put(future[0]);
    setFuture(future.slice(1));
  };

  // ── место на экране ──
  const act = useRef<Action | null>(null);
  const { ref: stage, box: room } = useBox<HTMLDivElement>();
  const fit = room ? Math.min((room.w - 24) / box.w, (room.h - 40) / box.h, 1.5) : 0;
  const [seen, setView] = useState(FLAT);
  /** Сдвигать можно, пока точка под курсором держится на месте и край не ушёл внутрь экрана дальше 80 px */
  const held = (v: View): View => {
    const k = Math.min(CLOSEST, Math.max(1, v.k));
    if (!room || k < 1.01) return FLAT;
    const far = (full: number, see: number) => Math.max((full * fit * (k - 1)) / 2, (full * fit * k - see) / 2 + 80);
    const [mx, my] = [far(box.w, room.w), far(box.h, room.h)];
    return { k, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  };
  const view = held(seen);
  // приближение — это просто больший размер: линии остаются чёткими, а ручки прежними
  const zoom = fit * view.k;
  const [w, h] = [box.w * zoom, box.h * zoom];
  /** Приблизить до k так, чтобы точка под курсором осталась на месте; без неё — к середине экрана */
  const zoomTo = (k: number, on?: { clientX: number; clientY: number }) => {
    const r = stage.current?.getBoundingClientRect();
    const [cx, cy] = on && r ? [on.clientX - r.left - r.width / 2, on.clientY - r.top - r.height / 2] : [0, 0];
    const next = Math.min(CLOSEST, Math.max(1, k));
    setView(held({ k: next, x: cx - ((cx - view.x) * next) / view.k, y: cy - ((cy - view.y) * next) / view.k }));
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (act.current) return;
    if (e.shiftKey || (e.deltaX && !e.ctrlKey)) return setView(held({ ...view, x: view.x - (e.deltaX || e.deltaY), y: view.y - (e.deltaX ? e.deltaY : 0) }));
    // щипок на тачпаде приходит колесом с Ctrl и мелким шагом
    zoomTo(view.k * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.ctrlKey ? 0.01 : 0.002)), e);
  };
  const wheel = useRef(onWheel);
  useEffect(() => {
    wheel.current = onWheel;
  });
  useEffect(() => {
    const el = stage.current;
    const on = (e: WheelEvent) => wheel.current(e);
    // React вешает колесо пассивно, а странице под редактором листаться нельзя
    el?.addEventListener("wheel", on, { passive: false });
    return () => el?.removeEventListener("wheel", on);
  }, [stage]);
  const unit = Math.sqrt(w * h) / 1000;
  const shell = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const at = (e: { clientX: number; clientY: number }): P => {
    const r = shell.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const shown = draft ?? items;
  const chosen = sel ? shown.find((x) => x.id === sel) : undefined;
  const change = (id: string, p: Partial<Sticker>) => items.map((x) => (x.id === id ? ({ ...x, ...p } as Sticker) : x));

  // ── добавить ──
  /** Приблизили — новая ложится туда, куда смотрят, и помельче */
  const place = () => {
    const p = spot();
    const on = (v: number, by: number, full: number) => Math.min(0.97, Math.max(0.03, 0.5 - by / full + (v - 0.5) / view.k));
    return view.k === 1 ? p : { ...p, x: on(p.x, view.x, w), y: on(p.y, view.y, h), scale: 1 / view.k };
  };
  const add = (x: Sticker[]) => {
    if (items.length + x.length > MAX_STICKERS) {
      toast(`Помещается ${MAX_STICKERS} наклеек`);
      return;
    }
    commit([...items, ...x]);
    setSel(x.length === 1 ? x[0].id : null);
  };
  const addShape = (shape: Shape) => {
    const tone = shape === "blot" ? (any(own) ?? SHAPE_COLOR.blot) : SHAPE_COLOR[shape];
    add([{ ...place(), kind: "shape", shape, color: tone, seed: seed() }]);
  };
  const addEmoji = (list: string[]) => list.length && add(list.map((x) => ({ ...place(), kind: "emoji", text: x })));
  const addText = () => {
    const t = text.trim();
    if (!t) return;
    add([{ ...place(), kind: "text", text: t, color, ...textSize(t), turn: -3 }]);
    setText("");
  };
  const addLetters = () => {
    const list = [...text.trim().toUpperCase()].slice(0, 24);
    if (!list.length) return;
    const step = Math.min(76 * unit, (w * 0.86) / list.length) / w;
    const tones = [...own, "#ffffff", "#f1e9d8", "#15151a", "#ffcc00"];
    const scale = Math.min(1, (step * w) / (76 * unit));
    add(
      list
        .map((ch, i) => ({
          id: uid(),
          kind: "letter" as const,
          text: ch,
          color: any(tones)!,
          seed: seed(),
          x: 0.5 + (i - (list.length - 1) / 2) * step,
          y: 0.5 + (Math.random() - 0.5) * 0.03,
          scale,
          wide: 1,
          tall: 1,
          turn: Math.round(Math.random() * 16 - 8),
        }))
        .filter((x) => x.text.trim()),
    );
    setText("");
  };
  const addImages = async (files: FileList | null) => {
    const list = [...(files ?? [])];
    const good = list.filter((x) => ["image/png", "image/jpeg", "image/webp"].includes(x.type));
    if (good.length < list.length) toast("Нужна картинка PNG или JPG");
    const left = MAX_IMAGES - items.filter((x) => x.kind === "image").length;
    if (good.length > left) toast(`Своих картинок помещается ${MAX_IMAGES}`);
    try {
      const got = await Promise.all(good.slice(0, Math.max(0, left)).map(readImage));
      if (got.length) add(got.map((x) => ({ ...place(), kind: "image", ...x, turn: 0 })));
    } catch {
      toast("Картинка не открылась");
    }
  };

  // ── с выбранной ──
  const move = (by: 1 | -1) => {
    const i = items.findIndex((x) => x.id === sel);
    const j = i + by;
    if (i < 0 || j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    commit(next);
  };
  const copy = () => {
    if (chosen) add([{ ...chosen, id: uid(), x: chosen.x + 24 / box.w, y: chosen.y + 24 / box.h }]);
  };
  const remove = () => {
    if (!chosen) return;
    commit(items.filter((x) => x.id !== sel));
    setSel(null);
  };
  const paint = (next: string) => {
    setColor(next);
    if (!chosen || tab === "draw") return;
    if (chosen.kind === "draw") commit(change(chosen.id, { strokes: chosen.strokes.map((x) => ({ ...x, color: next })) }));
    else if ("color" in chosen) commit(change(chosen.id, { color: next }));
  };
  const write = (next: string) => {
    if (chosen?.kind !== "text") return setText(next);
    // выбранную надпись правят прямо в поле; пустой она не бывает
    if (next.trim()) commit(change(chosen.id, { text: next, ...textSize(next) }));
  };

  // ── пальцы и мышь ──
  const touches = useRef(new Map<number, P>());
  /** Рисунок, который продолжают: все мазки подряд — одна вещь */
  const going = useRef<string | null>(null);

  const ringAt = (p: P | null) => {
    const el = ring.current;
    if (!el) return;
    el.style.opacity = p ? "1" : "0";
    if (p) el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
  };
  const rub = (from: Sticker[], p: P) =>
    from.reduce<Sticker[]>((out, x) => {
      if (x.kind !== "draw") return [...out, x];
      const z = stickerZoom(x, w, h);
      const [dx, dy, a] = [p.x - x.x * w, p.y - x.y * h, (-x.turn * Math.PI) / 180];
      const [px, py] = [(dx * Math.cos(a) - dy * Math.sin(a)) / z / x.wide, (dx * Math.sin(a) + dy * Math.cos(a)) / z / x.tall];
      const strokes = erase(x.strokes, px, py, (widths.eraser * unit) / 2 / z / Math.sqrt(x.wide * x.tall));
      if (strokes === x.strokes) return [...out, x];
      return strokes.length ? [...out, { ...x, strokes }] : out;
    }, []);
  /** От мелкой крошки до двух кассет */
  const limit = (x: Sticker, scale: number) => {
    const size = stickerSize(x);
    const big = Math.max(size.w, size.h) * unit;
    return Math.min((Math.max(w, h) * 2) / big, Math.max((14 * zoom) / big, scale));
  };

  const onDown = (e: React.PointerEvent) => {
    // средней кнопкой двигают приближенное
    if (e.button > 0 && e.button !== 1) return;
    const p = at(e);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.current?.setPointerCapture(e.pointerId);
    if (e.button === 1 || (touches.current.size === 2 && (tab === "draw" || !chosen))) {
      // второй палец: это не мазок, а приближение — начатое не оставляем
      setLive(null);
      setDraft(null);
      ringAt(null);
      act.current = { kind: "view", p: [...touches.current.values()], from: view };
      return;
    }
    if (tab === "draw") {
      if (touches.current.size > 1) return;
      if (brush === "eraser") {
        act.current = { kind: "erase" };
        setDraft(rub(items, p));
      } else {
        const stroke: Stroke = { tool: brush, color, width: widths[brush], points: [fine(p.x / unit), fine(p.y / unit)] };
        act.current = { kind: "draw", stroke };
        setLive(stroke);
      }
      ringAt(p);
      return;
    }
    if (touches.current.size === 2 && chosen) {
      act.current = { kind: "pinch", id: chosen.id, from: chosen, p: [...touches.current.values()], moved: true };
      return;
    }
    const el = e.target as Element;
    const grip = el.closest("[data-grip]")?.getAttribute("data-grip") as Exclude<Action["kind"], "draw" | "erase" | "view" | "pinch" | "move"> | null;
    if (grip && chosen) {
      act.current = { kind: grip, id: chosen.id, from: chosen, p: [p], moved: false };
      return;
    }
    const id = el.closest("[data-item]")?.getAttribute("data-item") ?? null;
    setSel(id);
    const from = items.find((x) => x.id === id);
    if (!from) {
      // приблизили и тянут за пустое место — двигаем всё
      if (view.k > 1) act.current = { kind: "view", p: [...touches.current.values()], from: view };
      return;
    }
    if (from.kind === "text") setTab("text");
    act.current = { kind: "move", id: from.id, from, p: [p], moved: false };
  };

  const onMove = (e: React.PointerEvent) => {
    const p = at(e);
    if (tab === "draw") ringAt(p);
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const a = act.current;
    if (!a) return;
    if (a.kind === "view") {
      const [q1, q2] = [...touches.current.values()];
      const [p1, p2] = a.p;
      const two = p2 && q2;
      const k = two ? Math.min(CLOSEST, Math.max(1, (a.from.k * far(q1, q2)) / Math.max(8, far(p1, p2)))) : a.from.k;
      const r = stage.current!.getBoundingClientRect();
      const mid = (u: P, v: P | undefined | 0, on: "x" | "y") => (v ? (u[on] + v[on]) / 2 : u[on]) - (on === "x" ? r.left + r.width / 2 : r.top + r.height / 2);
      const go = (on: "x" | "y") => mid(q1, two && q2, on) - ((mid(p1, two && p2, on) - a.from[on]) * k) / a.from.k;
      setView(held({ k, x: go("x"), y: go("y") }));
      return;
    }
    if (a.kind === "erase") {
      setDraft((d) => rub(d ?? items, p));
      return;
    }
    if (a.kind === "draw") {
      const points = [...a.stroke.points];
      // частые точки: линия не рубится на быстром движении, а ластик стирает ровно
      const gap = a.stroke.tool === "spray" ? a.stroke.width / 7 : Math.max(3 / view.k, a.stroke.width / 4 / Math.sqrt(view.k));
      for (const q of e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]) {
        const to = at(q);
        const [x, y] = [to.x / unit, to.y / unit];
        const [px, py] = [points[points.length - 2], points[points.length - 1]];
        const n = Math.floor(Math.hypot(x - px, y - py) / gap);
        for (let i = 1; i <= n; i++) points.push(fine(px + ((x - px) * i) / n), fine(py + ((y - py) * i) / n));
      }
      if (points.length === a.stroke.points.length) return;
      const stroke = { ...a.stroke, points };
      act.current = { kind: "draw", stroke };
      setLive(stroke);
      return;
    }
    const { from } = a;
    const mid = { x: from.x * w, y: from.y * h };
    let next: Partial<Sticker>;
    if (a.kind === "move") {
      if (!a.moved && far(a.p[0], p) < 3) return;
      // совсем за край не увозим — потом не достать
      const keep = (v: number) => Math.min(1.02, Math.max(-0.02, v));
      next = { x: keep(from.x + (p.x - a.p[0].x) / w), y: keep(from.y + (p.y - a.p[0].y) / h) };
    } else if (a.kind === "left" || a.kind === "right" || a.kind === "top" || a.kind === "bottom") {
      // тянут за сторону: противоположная стоит на месте
      const flat = a.kind === "left" || a.kind === "right";
      const sign = a.kind === "left" || a.kind === "top" ? -1 : 1;
      const r = (from.turn * Math.PI) / 180;
      const [ux, uy] = flat ? [Math.cos(r) * sign, Math.sin(r) * sign] : [-Math.sin(r) * sign, Math.cos(r) * sign];
      const was = (flat ? stickerSize(from).w : stickerSize(from).h) * stickerZoom(from, w, h);
      const now = Math.min(Math.max(w, h) * 2, Math.max(8 * zoom, was + (p.x - a.p[0].x) * ux + (p.y - a.p[0].y) * uy));
      const shift = (now - was) / 2;
      next = { x: from.x + (ux * shift) / w, y: from.y + (uy * shift) / h, ...(flat ? { wide: (from.wide * now) / was } : { tall: (from.tall * now) / was }) };
    } else if (a.kind === "turn") next = { turn: snap(from.turn + deg(mid, p) - deg(mid, a.p[0])) };
    else if (a.kind === "size") next = { scale: limit(from, (from.scale * far(mid, p)) / Math.max(8, far(mid, a.p[0]))) };
    else {
      const [q1, q2] = [...touches.current.values()];
      if (!q2) return;
      next = {
        scale: limit(from, (from.scale * far(q1, q2)) / Math.max(8, far(a.p[0], a.p[1]))),
        turn: snap(from.turn + deg(q1, q2) - deg(a.p[0], a.p[1])),
        x: from.x + (q1.x + q2.x - a.p[0].x - a.p[1].x) / 2 / w,
        y: from.y + (q1.y + q2.y - a.p[0].y - a.p[1].y) / 2 / h,
      };
    }
    act.current = { ...a, moved: true };
    setDraft(change(a.id, next));
  };

  const endStroke = (stroke: Stroke) => {
    setLive(null);
    const total = items.reduce((n, x) => n + (x.kind === "draw" ? x.strokes.reduce((m, y) => m + y.points.length, 0) : 0), 0);
    if (total + stroke.points.length > MAX_POINTS) {
      toast("Рисунок получился слишком большим: сотрите лишнее");
      return;
    }
    // продолжаем тот же рисунок, если его не трогали
    const old = items.find((x) => x.id === going.current);
    const same = old?.kind === "draw" && old.turn === 0 && old.scale === 1 && old.wide === 1 && old.tall === 1 ? old : null;
    const [cx, cy] = same ? [(same.x * w) / unit, (same.y * h) / unit] : [0, 0];
    const was = same ? same.strokes.map((x) => ({ ...x, points: x.points.map((v, i) => v + (i % 2 ? cy : cx)) })) : [];
    const made = drawing([...was, stroke], w, h);
    if (!made) return;
    if (same) commit(items.map((x) => (x.id === same.id ? { ...made, id: same.id } : x)));
    else if (items.length < MAX_STICKERS) {
      going.current = made.id;
      commit([...items, made]);
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!touches.current.delete(e.pointerId)) return;
    const a = act.current;
    if (a?.kind === "view") {
      act.current = null;
      return;
    }
    if (!a || (a.kind === "pinch" && touches.current.size > 1)) return;
    if ((a.kind === "draw" || a.kind === "erase") && touches.current.size) return;
    act.current = null;
    if (e.pointerType !== "mouse") ringAt(null);
    if (a.kind === "draw") return endStroke(a.stroke);
    const next = draft;
    setDraft(null);
    if (next && (a.kind === "erase" ? next.length !== items.length || next.some((x, i) => x !== items[i]) : a.moved)) commit(next);
  };

  const pick = (t: Tab) => {
    setTab(t);
    going.current = null;
    if (t === "draw" || (t === "text" && chosen?.kind !== "text")) setSel(null);
  };

  // клавиши редактора; остальное (пробел — пауза) работает как обычно
  const onKey = (e: KeyboardEvent) => {
    const on = e.target as HTMLElement;
    const stop = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      stop();
      if (chosen) setSel(null);
      else onClose();
      return;
    }
    if (on.closest("input:not([type=range]):not([type=color])")) return;
    if ((e.ctrlKey || e.metaKey) && (e.code === "KeyZ" || e.code === "KeyY")) {
      stop();
      if (e.code === "KeyY" || e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && ["Equal", "NumpadAdd", "Minus", "NumpadSubtract", "Digit0", "Numpad0"].includes(e.code)) {
      stop();
      zoomTo(/0$/.test(e.code) ? 1 : view.k * (/Equal|Add/.test(e.code) ? 1.4 : 1 / 1.4));
      return;
    }
    // под редактором ничего не открываем и треки не листаем
    if (e.code === "KeyF" || (e.shiftKey && e.key.startsWith("Arrow") && !chosen)) return stop();
    if (!chosen || on.closest("input")) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      stop();
      remove();
    } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyD") {
      stop();
      copy();
    } else if (e.key.startsWith("Arrow")) {
      stop();
      const d = e.shiftKey ? 10 : 2;
      const x = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
      const y = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
      commit(change(chosen.id, { x: chosen.x + x / w, y: chosen.y + y / h }));
    }
  };
  const key = useRef(onKey);
  useEffect(() => {
    key.current = onKey;
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => key.current(e);
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  const swatches = useMemo(() => [...new Set([...own.slice(0, 3), ...COLORS])], [own]);
  const tone = tab !== "draw" && chosen && "color" in chosen ? chosen.color : color;
  const tinted = tab === "draw" ? brush !== "eraser" : chosen ? chosen.kind !== "image" && chosen.kind !== "emoji" : tab === "text";
  const size = chosen && stickerSize(chosen);
  const z = chosen ? stickerZoom(chosen, w, h) : 1;

  // ручка поворота ушла за край экрана — переносим её на другую сторону
  const up = chosen && size ? (size.h * z) / 2 + 52 : 0;
  const a = ((chosen?.turn ?? 0) * Math.PI) / 180;
  const [kx, ky] = chosen ? [chosen.x * w + view.x + Math.sin(a) * up, chosen.y * h + view.y - Math.cos(a) * up] : [0, 0];
  const low = !!room && (kx < (w - room.w) / 2 || kx > (w + room.w) / 2 || ky < (h - room.h) / 2 || ky > (h + room.h) / 2);

  return createPortal(
    <div ref={root} className={s.root} {...quiet} role="dialog" aria-modal="true" aria-label={deck === "vinyl" ? "Наклейки на пластинке" : "Наклейки на кассете"} tabIndex={-1}>
      <div className={s.top}>
        <button className={s.round} onClick={undo} disabled={!past.length} title="Отменить (Ctrl+Z)">
          <Icon name="undo" />
        </button>
        <button className={s.round} onClick={redo} disabled={!future.length} title="Вернуть (Ctrl+Shift+Z)">
          <Icon name="redo" />
        </button>
        {items.length > 0 && (
          <button
            className="btn small ghost"
            onClick={() => {
              commit([]);
              setSel(null);
            }}
          >
            Очистить
          </button>
        )}
        <span className={`ellipsis ${s.name}`}>{track.title}</span>
        <button className="btn primary" onClick={onClose}>
          Готово
        </button>
      </div>

      <div className={s.zoom}>
        <div>
          <button className={s.round} onClick={() => zoomTo(view.k / 1.5)} disabled={view.k === 1} title="Отдалить (Ctrl −)">
            <Icon name="minus" size={18} />
          </button>
          <button className={s.percent} onClick={() => zoomTo(1)} disabled={view.k === 1} title="Показать целиком (Ctrl 0)">
            {Math.round(view.k * 100)}%
          </button>
          <button className={s.round} onClick={() => zoomTo(view.k * 1.5)} disabled={view.k >= CLOSEST} title="Приблизить (Ctrl +)">
            <Icon name="plus" size={18} />
          </button>
        </div>
      </div>

      <div
        ref={stage}
        className={s.stage}
        data-draw={tab === "draw" ? "" : undefined}
        data-near={view.k > 1 ? "" : undefined}
        onMouseDown={(e) => e.button === 1 && e.preventDefault()}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => ringAt(null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          void addImages(e.dataTransfer.files);
        }}
        data-own-drop
      >
        {zoom > 0 && (
          <div ref={shell} className={s.shell} style={{ width: w, height: h, transform: view.k > 1 ? `translate(${view.x}px, ${view.y}px)` : undefined }}>
            <div className={s.copy} style={{ width: box.w, height: box.h, transform: `scale(${zoom})` }} inert>
              {children}
            </div>
            <div className={s.art} style={{ borderRadius: typeof box.round === "number" ? box.round * zoom : box.round }}>
              <svg width={w} height={h}>
                {shown.map((x) => {
                  const b = stickerSize(x);
                  return (
                    <Placed key={x.id} item={x} w={w} h={h} data-item={x.id}>
                      {x.kind !== "draw" && <rect x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} fill="transparent" />}
                      <StickerArt item={x} touch />
                    </Placed>
                  );
                })}
                {live && (
                  <g transform={`scale(${unit})`}>
                    <StrokeArt stroke={live} />
                  </g>
                )}
              </svg>
            </div>
            {zoom > 0 &&
              box.buttons.map((x, i) => (
                <span key={i} className={s.ghost} style={{ left: x.left * zoom, top: x.top * zoom, width: x.width * zoom, height: x.height * zoom, borderRadius: x.borderRadius }} />
              ))}
            {chosen && size && tab !== "draw" && (
              <div
                className={s.frame}
                data-item={chosen.id}
                style={{
                  width: Math.max(44, size.w * z + 12),
                  height: Math.max(44, size.h * z + 12),
                  transform: `translate(${chosen.x * w}px, ${chosen.y * h}px) translate(-50%, -50%) rotate(${chosen.turn}deg)`,
                }}
              >
                <span data-grip="turn" className={s.turn} data-low={low ? "" : undefined} title="Повернуть">
                  <Icon name="rotate" size={16} />
                </span>
                {["left", "right", "top", "bottom"].map((x) => (
                  <i key={x} data-grip={x} className={s.pull} title="Растянуть" />
                ))}
                {["tl", "tr", "bl", "br"].map((x) => (
                  <i key={x} data-grip="size" data-at={x} className={s.grip} />
                ))}
              </div>
            )}
            {tab === "draw" && <div ref={ring} className={s.ring} style={{ width: widths[brush] * unit, height: widths[brush] * unit }} />}
          </div>
        )}
      </div>

      <div className={s.tools}>
        {chosen && tab !== "draw" && (
          <div className={s.bar}>
            <button className={s.round} onClick={() => move(1)} disabled={items[items.length - 1]?.id === sel} title="На слой выше">
              <Icon name="up" size={18} />
            </button>
            <button className={s.round} onClick={() => move(-1)} disabled={items[0]?.id === sel} title="На слой ниже">
              <Icon name="down" size={18} />
            </button>
            <button className="btn small ghost" onClick={copy} title="Ещё одна такая же (Ctrl+D)">
              Копия
            </button>
            <button className={s.round} onClick={remove} title="Удалить (Delete)">
              <Icon name="trash" size={18} />
            </button>
          </div>
        )}
        <Seg<Tab>
          value={tab}
          onChange={pick}
          options={[
            ["shapes", "Наклейки"],
            ["emoji", "Эмодзи"],
            ["text", "Надписи"],
            ["draw", "Рисунок"],
          ]}
        />
        {tab === "shapes" && (
          <div className={s.shapes}>
            <label className={s.own} title="Своя картинка PNG или JPG">
              <Icon name="image" size={22} />
              <span>Своя</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => {
                  void addImages(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            {SHAPES.map((x) => (
              <button key={x} className={s.shape} onClick={() => addShape(x)} title={NAMES[x]} aria-label={NAMES[x]}>
                <svg viewBox={x === "tape" ? "-105 -105 210 210" : x === "blot" ? "-75 -75 150 150" : "-60 -60 120 120"}>
                  <StickerArt item={{ id: x, kind: "shape", shape: x, color: x === "blot" ? (own[0] ?? SHAPE_COLOR.blot) : SHAPE_COLOR[x], seed: 7, x: 0, y: 0, scale: 1, turn: 0, wide: 1, tall: 1 }} />
                </svg>
              </button>
            ))}
          </div>
        )}
        {tab === "emoji" && (
          <div className={s.emojis}>
            {/* ввели или вставили любой — он сразу на кассете */}
            <input className="input" placeholder="Вставьте любой" aria-label="Свой эмодзи" value="" onChange={(e) => addEmoji(findEmoji(e.target.value).slice(0, 10))} />
            {EMOJI.map((x) => (
              <button key={x} className={s.emoji} onClick={() => addEmoji([x])} aria-label={`Эмодзи ${x}`}>
                {x}
              </button>
            ))}
          </div>
        )}
        {tab === "text" && (
          <form
            className={s.write}
            onSubmit={(e) => {
              e.preventDefault();
              if (chosen?.kind !== "text") addText();
            }}
          >
            <input className="input" maxLength={MAX_TEXT} placeholder="Что написать" aria-label="Надпись" value={chosen?.kind === "text" ? chosen.text : text} onChange={(e) => write(e.target.value)} />
            {chosen?.kind === "text" ? (
              <button type="button" className="btn" onClick={() => setSel(null)}>
                Новая
              </button>
            ) : (
              <>
                <button className="btn" disabled={!text.trim()}>
                  От руки
                </button>
                <button type="button" className="btn" disabled={!text.trim()} onClick={addLetters}>
                  Буквами
                </button>
              </>
            )}
          </form>
        )}
        {tab === "draw" && (
          <div className={s.draw}>
            <Seg<Brush>
              value={brush}
              onChange={setBrush}
              options={[
                ["pen", "Кисть"],
                ["marker", "Маркер"],
                ["spray", "Баллончик"],
                ["eraser", "Ластик"],
              ]}
            />
            <Field label="Толщина">
              <Slider value={widths[brush]} min={brush === "spray" ? 30 : 3} max={brush === "pen" ? 60 : brush === "marker" ? 90 : 200} onChange={(v) => setWidths({ ...widths, [brush]: v })} />
            </Field>
          </div>
        )}
        <div className={s.colors} data-off={tinted ? undefined : ""} role="group" aria-label="Цвет">
          {swatches.map((x) => (
            <button key={x} className={s.swatch} style={{ background: x }} aria-label={`Цвет ${x}`} aria-pressed={tone.toLowerCase() === x.toLowerCase()} onClick={() => paint(x)} disabled={!tinted} />
          ))}
          <label className={s.any} title="Другой цвет">
            <input type="color" value={HEX.test(tone) ? tone : "#ffffff"} onChange={(e) => paint(e.target.value)} disabled={!tinted} aria-label="Другой цвет" />
          </label>
        </div>
      </div>
    </div>,
    document.body,
  );
}
