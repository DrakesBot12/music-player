"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { Cover } from "../ui/Cover";
import { useMediaQuery } from "../hooks";
import { fmt } from "./seek";
import s from "./vinyl.module.css";

/** Градусов в секунду. Настоящая пластинка (33 об/мин) вдесятеро быстрее — на весь экран это бы мельтешило */
const SPEED = 24;
/** Секунд музыки на один оборот, когда крутят рукой */
const TURN = 40;

// Игла в координатах пластинки 100 × 100. Кончик идёт от края внутрь, не доходя до кнопок посередине.
const AXIS = { x: 101, y: 52 };
const ARM = 22;
const GAP = Math.hypot(50 - AXIS.x, 50 - AXIS.y);
const TO_CENTER = Math.atan2(50 - AXIS.y, 50 - AXIS.x) + 2 * Math.PI;
/** Поворот, при котором кончик стоит на расстоянии r от центра */
const angleAt = (r: number) => ((TO_CENTER - Math.acos((GAP ** 2 + ARM ** 2 - r ** 2) / (2 * GAP * ARM))) * 180) / Math.PI;
const [OUTER, INNER] = [angleAt(47), angleAt(38)];
const REST = angleAt(54);

/** Вращение рукой: at — куда перемотаем, x и y — где палец или курсор (внутри главного блока) */
export interface Scratch {
  turn: number;
  at: number;
  x: number;
  y: number;
}

/**
 * Размер под текущий текст: низ — чуть ниже кнопок, центр — не ниже верхнего края блока
 * (видна нижняя половина), этикетка кончается над именем исполнителя.
 */
function useFit(box: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = box.current;
    const inner = el?.offsetParent as HTMLElement | null;
    const hero = inner?.offsetParent as HTMLElement | null;
    if (!el || !inner || !hero) return;
    const fit = () => {
      const depth = inner.offsetTop + inner.offsetHeight + 14;
      const r = Math.max(hero.clientWidth * 0.44, depth);
      const name = inner.querySelector("h1");
      const free = name ? inner.offsetTop + name.offsetTop - 16 - (depth - r) : r;
      el.style.setProperty("--d", `${Math.round(r * 2)}px`);
      el.style.setProperty("--label", `${((Math.min(r * 0.3, Math.max(r * 0.16, free)) / r) * 100).toFixed(2)}%`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(inner);
    ro.observe(hero);
    return () => ro.disconnect();
  }, [box]);
}

/**
 * Большая пластинка на главной: свисает с верхнего края, остальное лежит на ней.
 * На паузе плавно тормозит, при запуске разгоняется; игла идёт внутрь вместе с треком.
 */
export function Vinyl({ track, box, scratch, still }: { track: Track | null; box: React.RefObject<HTMLDivElement | null>; scratch: Scratch | null; still: boolean }) {
  const playing = usePlayer((p) => p.playing);
  const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
  const label = useRef<HTMLDivElement>(null);
  const sheen = useRef<HTMLDivElement>(null);
  const arm = useRef<SVGGElement>(null);
  const st = useRef({ angle: 0, speed: 0, arm: REST, held: null as number | null });
  const turn = scratch?.turn ?? null;
  const at = scratch?.at ?? null;
  useFit(box);

  useEffect(() => {
    const on = playing || turn != null;
    const spin = playing && !calm;
    const draw = (dt: number) => {
      const v = st.current;
      if (turn != null) {
        v.held ??= v.angle;
        v.angle = v.held + turn;
        v.speed = 0;
      } else {
        v.held = null;
        v.speed += ((spin ? SPEED : 0) - v.speed) * (1 - Math.exp(-dt * (spin ? 3 : 2)));
        v.angle = (v.angle + v.speed * dt) % 360;
      }
      const d = engine.duration || usePlayer.getState().duration;
      const to = on ? OUTER + (INNER - OUTER) * (d ? Math.min(1, (at ?? engine.time()) / d) : 0) : REST;
      v.arm = calm ? to : v.arm + (to - v.arm) * (1 - Math.exp(-dt * 5));
      const r = `rotate(${v.angle.toFixed(3)}deg)`;
      if (label.current) label.current.style.transform = r;
      if (sheen.current) sheen.current.style.transform = r;
      arm.current?.setAttribute("transform", `translate(${AXIS.x} ${AXIS.y}) rotate(${v.arm.toFixed(3)})`);
      return on || v.speed > 0.2 || Math.abs(to - v.arm) > 0.02;
    };
    if (still) return;
    let was = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - was) / 1000);
      was = now;
      raf = draw(dt) ? requestAnimationFrame(loop) : 0;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, calm, turn, at, still]);

  return (
    <div ref={box} className={s.vinyl} aria-hidden>
      <div className={s.disc} />
      <div ref={sheen} className={s.sheen} />
      <div className={s.shine} />
      <div ref={label} className={s.label}>
        {track && <Cover key={track.id} track={track} full size="100%" radius={999} className={s.art} />}
        <i className={s.hole} />
      </div>
      <svg className={s.arm} viewBox="0 0 100 100">
        <circle cx={AXIS.x} cy={AXIS.y} r="2.1" fill="#1b1b1f" stroke="rgba(255,255,255,.18)" strokeWidth=".14" />
        <g ref={arm} transform={`translate(${AXIS.x} ${AXIS.y}) rotate(${REST})`}>
          <rect x="-3.2" y="-.75" width="2.1" height="1.5" rx=".4" fill="#8d8f97" />
          <path d={`M-1.4 0H${ARM - 3.2}l1.4 .4`} fill="none" stroke="#d9dade" strokeWidth=".42" strokeLinecap="round" strokeLinejoin="round" />
          <rect x={ARM - 2.1} y="-.15" width="2.6" height="1.2" rx=".32" fill="#f1f1f4" />
          <circle r=".9" fill="#d9dade" />
          <circle r=".35" fill="#55565d" />
        </g>
      </svg>
    </div>
  );
}

/** Кнопки, ссылки и таблетка плеера на пластинке живут своей жизнью */
const OWN = "button, a, input, [role=slider], [role=link], [data-lg-glass]";

/**
 * Перемотка вращением: круг по часовой — 40 секунд вперёд. Пока крутят, музыка играет дальше,
 * перематываем при отпускании. Просто нажатие ничего не меняет.
 */
export function useScratch(disc: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  const st = useRef<{ cx: number; cy: number; x: number; y: number; last: number; turn: number; from: number; on: boolean } | null>(null);
  const [scratch, setScratch] = useState<Scratch | null>(null);
  const timeOf = (g: { from: number; turn: number }) => {
    const d = engine.duration || usePlayer.getState().duration;
    return Math.max(0, Math.min(Math.max(0, d - 1), g.from + (g.turn / 360) * TURN));
  };
  const end = () => {
    st.current = null;
    setScratch(null);
  };
  const handlers = {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      if (e.button !== 0 || !disc.current || (e.target as Element).closest(OWN)) return;
      const r = disc.current.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const far = Math.hypot(e.clientX - cx, e.clientY - cy);
      // у самой оси угол скачет, а за краем — уже не пластинка
      if (far < r.width * 0.06 || far > r.width / 2) return;
      st.current = { cx, cy, x: e.clientX, y: e.clientY, last: Math.atan2(e.clientY - cy, e.clientX - cx), turn: 0, from: engine.time(), on: false };
    },
    onPointerMove(e: React.PointerEvent<HTMLElement>) {
      const g = st.current;
      if (!g) return;
      if (!g.on) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
        g.on = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const now = Math.atan2(e.clientY - g.cy, e.clientX - g.cx);
      let d = now - g.last;
      if (d > Math.PI) d -= 2 * Math.PI;
      else if (d < -Math.PI) d += 2 * Math.PI;
      g.last = now;
      g.turn += (d * 180) / Math.PI;
      const r = e.currentTarget.getBoundingClientRect();
      setScratch({ turn: g.turn, at: timeOf(g), x: e.clientX - r.left, y: e.clientY - r.top });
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
