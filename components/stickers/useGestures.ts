"use client";
// Пальцы и мышь в редакторе наклеек: выбрать, двигать, тянуть за ручки, рисовать, стирать, приближать.
import { useRef, useState, type PointerEvent, type RefObject } from "react";
import { MAX_POINTS, MAX_STICKERS, type Sticker, type Stroke } from "@/lib/stickers";
import { toast } from "@/store/ui";
import { join, pan, pull, rub, stretch, untouched, type Canvas, type Grab, type Pan } from "./geometry";
import { fine, type Brush, type P, type View } from "./kit";
import type { Tab } from "./Tools";
import type { useItems } from "./useItems";

export type Action = { kind: "draw"; stroke: Stroke } | { kind: "erase" } | Pan | Grab;

export function useGestures({
  actRef,
  stage,
  list: { items, commit, change },
  sel,
  setSel,
  tab,
  setTab,
  brush,
  width,
  color,
  view,
  setView,
  canvas,
}: {
  /** Что делают прямо сейчас */
  actRef: RefObject<Action | null>;
  stage: RefObject<HTMLDivElement | null>;
  list: ReturnType<typeof useItems>;
  sel: string | null;
  setSel: (id: string | null) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  brush: Brush;
  width: number;
  color: string;
  view: View;
  setView: (v: View) => void;
  canvas: Canvas;
}) {
  const { unit } = canvas;
  const shell = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, P>());
  /** Рисунок, который продолжают: все мазки подряд — одна вещь */
  const going = useRef<string | null>(null);
  /** Мазок под пальцем и наклейка, которую двигают: до отпускания в историю не пишем */
  const [live, setLive] = useState<Stroke | null>(null);
  const [draft, setDraft] = useState<Sticker[] | null>(null);
  const shown = draft ?? items;
  const chosen = sel ? shown.find((x) => x.id === sel) : undefined;

  const at = (e: { clientX: number; clientY: number }): P => {
    const r = shell.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const ringAt = (p: P | null) => {
    const el = ring.current;
    if (!el) return;
    el.style.opacity = p ? "1" : "0";
    if (p) el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`;
  };

  const onPointerDown = (e: PointerEvent) => {
    // средней кнопкой двигают приближенное
    if (e.button > 0 && e.button !== 1) return;
    const p = at(e);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const fingers = [...touches.current.values()];
    stage.current?.setPointerCapture(e.pointerId);
    if (e.button === 1 || (fingers.length === 2 && (tab === "draw" || !chosen))) {
      // второй палец: это не мазок, а приближение — начатое не оставляем
      setLive(null);
      setDraft(null);
      ringAt(null);
      actRef.current = { kind: "view", p: fingers, from: view };
      return;
    }
    if (tab === "draw") {
      if (fingers.length > 1) return;
      if (brush === "eraser") {
        actRef.current = { kind: "erase" };
        setDraft(rub(items, p, width, canvas));
      } else {
        const stroke: Stroke = { tool: brush, color, width, points: [fine(p.x / unit), fine(p.y / unit)] };
        actRef.current = { kind: "draw", stroke };
        setLive(stroke);
      }
      ringAt(p);
      return;
    }
    if (fingers.length === 2 && chosen) {
      actRef.current = { kind: "pinch", id: chosen.id, from: chosen, p: fingers, moved: true };
      return;
    }
    const el = e.target as Element;
    const grip = el.closest("[data-grip]")?.getAttribute("data-grip") as Exclude<Grab["kind"], "pinch" | "move"> | null;
    if (grip && chosen) {
      actRef.current = { kind: grip, id: chosen.id, from: chosen, p: [p], moved: false };
      return;
    }
    const id = el.closest("[data-item]")?.getAttribute("data-item") ?? null;
    setSel(id);
    const from = items.find((x) => x.id === id);
    if (!from) {
      // приблизили и тянут за пустое место — двигаем всё
      if (view.k > 1) actRef.current = { kind: "view", p: fingers, from: view };
      return;
    }
    if (from.kind === "text") setTab("text");
    actRef.current = { kind: "move", id: from.id, from, p: [p], moved: false };
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = at(e);
    if (tab === "draw") ringAt(p);
    if (!touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const a = actRef.current;
    if (!a) return;
    const fingers = [...touches.current.values()];
    if (a.kind === "view") setView(pan(a, fingers, stage.current!.getBoundingClientRect()));
    else if (a.kind === "erase") setDraft((d) => rub(d ?? items, p, width, canvas));
    else if (a.kind === "draw") {
      const stroke = stretch(a.stroke, (e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]).map(at), unit, view.k);
      if (stroke === a.stroke) return;
      actRef.current = { kind: "draw", stroke };
      setLive(stroke);
    } else {
      const next = pull(a, p, fingers, canvas);
      if (!next) return;
      actRef.current = { ...a, moved: true };
      setDraft(change(a.id, next));
    }
  };

  const endStroke = (stroke: Stroke) => {
    setLive(null);
    const total = items.reduce((n, x) => n + (x.kind === "draw" ? x.strokes.reduce((m, y) => m + y.points.length, 0) : 0), 0);
    if (total + stroke.points.length > MAX_POINTS) {
      toast("Рисунок получился слишком большим: сотрите лишнее");
      return;
    }
    // продолжаем тот же рисунок, если его не трогали
    const same = untouched(items.find((x) => x.id === going.current));
    const made = join(same, stroke, canvas);
    if (!made) return;
    if (same) commit(items.map((x) => (x.id === same.id ? { ...made, id: same.id } : x)));
    else if (items.length < MAX_STICKERS) {
      going.current = made.id;
      commit([...items, made]);
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!touches.current.delete(e.pointerId)) return;
    const a = actRef.current;
    if (a?.kind === "view") {
      actRef.current = null;
      return;
    }
    if (!a || (a.kind === "pinch" && touches.current.size > 1)) return;
    if ((a.kind === "draw" || a.kind === "erase") && touches.current.size) return;
    actRef.current = null;
    if (e.pointerType !== "mouse") ringAt(null);
    if (a.kind === "draw") return endStroke(a.stroke);
    const next = draft;
    setDraft(null);
    if (next && (a.kind === "erase" ? next.length !== items.length || next.some((x, i) => x !== items[i]) : a.moved)) commit(next);
  };

  return {
    shell,
    ring,
    live,
    shown,
    chosen,
    /** Следующий мазок начнёт новый рисунок */
    newDrawing: () => {
      going.current = null;
    },
    on: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onPointerLeave: () => ringAt(null) },
  };
}
