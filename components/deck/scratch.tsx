"use client";
// Скретч: пластинку или катушку кассеты крутят рукой, и это перемотка.
import { useEffect, useRef, useState } from "react";
import { engine } from "@/lib/audio/engine";
import { holdRecord, moveRecord, releaseRecord } from "@/lib/audio/scratch";
import { getAudioUrl, useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { usePrefs } from "@/store/prefs";
import { fmt } from "../player/seek";
import s from "./vinyl.module.css";

/** Секунд музыки на один оборот, когда крутят рукой */
const TURN = 40;

/** Скорость руки, при которой звук идёт как обычно, градусов в секунду */
const HAND = 70;

/** Вращение рукой: at — куда перемотаем, x и y — где палец или курсор (внутри главного блока) */
export interface Scratch {
  turn: number;
  at: number;
  x: number;
  y: number;
  /** У кассеты — какую катушку держат */
  reel?: number;
}

/** Кнопки, ссылки и таблетка плеера на пластинке живут своей жизнью */
const OWN = "button, a, input, [role=slider], [role=link], [data-lg-glass]";

/**
 * Перемотка вращением: круг по часовой — 40 секунд вперёд. Пока крутят, музыка играет дальше,
 * перематываем при отпускании. Просто нажатие ничего не меняет.
 * disc = null — кассета: крутят ближайшую катушку [data-reel], вперёд — против часовой, как идёт плёнка.
 */
export function useScratch(disc: React.RefObject<HTMLDivElement | null> | null, enabled: boolean) {
  const dir = disc ? 1 : -1;
  const st = useRef<{ cx: number; cy: number; x: number; y: number; last: number; turn: number; from: number; on: boolean; when: number; loud: boolean; reel?: number } | null>(null);
  const [scratch, setScratch] = useState<Scratch | null>(null);
  const timeOf = (g: { from: number; turn: number }) => {
    const d = engine.duration || usePlayer.getState().duration;
    return Math.max(0, Math.min(Math.max(0, d - 1), g.from + ((g.turn * dir) / 360) * TURN));
  };
  const end = () => {
    if (st.current?.loud) {
      releaseRecord();
      engine.hush(false);
    }
    st.current = null;
    setScratch(null);
  };
  // ушли со страницы, не отпустив пластинку, — музыка не должна остаться немой
  useEffect(
    () => () => {
      if (!st.current?.loud) return;
      releaseRecord();
      engine.hush(false);
    },
    [],
  );
  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.button !== 0 || (e.target as Element).closest(OWN)) return;
      const round = disc ? (disc.current ? [disc.current] : []) : [...e.currentTarget.querySelectorAll("[data-reel]")];
      const near = round
        .map((el, reel) => {
          const r = el.getBoundingClientRect();
          const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
          return { cx, cy, w: r.width, reel, far: Math.hypot(e.clientX - cx, e.clientY - cy) };
        })
        .sort((a, b) => a.far - b.far)[0];
      // у самой оси угол скачет, а за краем — уже не пластинка (катушку можно брать и за плёнку вокруг)
      if (!near || near.far < near.w * 0.06 || near.far > near.w * (disc ? 0.5 : 1.7)) return;
      const { cx, cy } = near;
      st.current = { cx, cy, x: e.clientX, y: e.clientY, last: Math.atan2(e.clientY - cy, e.clientX - cx), turn: 0, from: engine.time(), on: false, when: e.timeStamp, loud: false, reel: disc ? undefined : near.reel };
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      const g = st.current;
      if (!g) return;
      if (!g.on) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
        g.on = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        const lib = useLibrary.getState();
        const t = lib.byId[usePlayer.getState().currentId() ?? ""];
        // с телефона облачный трек ради скретча второй раз не качаем
        if (t && usePrefs.getState().scratchSound && (lib.kind !== "cloud" || e.pointerType === "mouse")) {
          g.loud = true;
          engine.hush(true);
          void holdRecord(t.id, () => getAudioUrl(t));
        }
      }
      const now = Math.atan2(e.clientY - g.cy, e.clientX - g.cx);
      let d = now - g.last;
      if (d > Math.PI) d -= 2 * Math.PI;
      else if (d < -Math.PI) d += 2 * Math.PI;
      g.last = now;
      const deg = (d * 180) / Math.PI;
      g.turn += deg;
      if (g.loud) moveRecord(timeOf(g), (deg * dir) / Math.max(0.004, (e.timeStamp - g.when) / 1000) / (disc ? HAND : HAND * 2));
      g.when = e.timeStamp;
      const r = e.currentTarget.getBoundingClientRect();
      setScratch({ turn: g.turn, at: timeOf(g), x: e.clientX - r.left, y: e.clientY - r.top, reel: g.reel });
    },
    onPointerUp() {
      const g = st.current;
      if (g?.on) usePlayer.getState().seek(timeOf(g));
      end();
    },
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
  return { scratch, handlers: enabled ? handlers : null };
}

/** Куда перемотаем — рядом с курсором, пока крутят */
export function ScratchTime({ scratch }: { scratch: Scratch | null }) {
  return scratch && <div className={s.time} style={{ left: scratch.x, top: scratch.y }}>{fmt(scratch.at)}</div>;
}
