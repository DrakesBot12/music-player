"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { holdRecord, moveRecord, releaseRecord } from "@/lib/audio/scratch";
import { getAudioUrl, useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { usePrefs, type VinylColor } from "@/store/prefs";
import { Cover } from "../ui/Cover";
import { useMediaQuery, useTrackColor, useTrackPalette } from "../hooks";
import { fmt } from "./seek";
import { useFlip } from "./useFlip";
import { StickerLayer } from "./Stickers";
import { StickerEditor, type EditorBox } from "./StickerEditor";
import { loadStickers, useStickers } from "@/store/stickers";
import { Icon } from "../ui/Icon";
import s from "./vinyl.module.css";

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

/** Скорость руки, при которой звук идёт как обычно, градусов в секунду */
const HAND = 70;

/** Насколько пластинка темнее живого фона — чтобы стеклянные кнопки на ней видели то же самое */
export const VINYL_DIM: Record<VinylColor, number> = { black: 0.78, cover: 0.5, clear: 0.3 };

/** Вращение рукой: at — куда перемотаем, x и y — где палец или курсор (внутри главного блока) */
export interface Scratch {
  turn: number;
  at: number;
  x: number;
  y: number;
  /** У кассеты — какую катушку держат */
  reel?: number;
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

/** Самый насыщенный цвет обложки, притемнённый так, чтобы белый текст на нём читался */
export function vinylOf(colors: string[]): string {
  let best = [24, 24, 28];
  let top = 14;
  for (const c of colors) {
    const n = parseInt(c.slice(1, 7), 16);
    if (Number.isNaN(n)) continue;
    const rgb = [n >> 16, (n >> 8) & 255, n & 255];
    const chroma = Math.max(...rgb) - Math.min(...rgb);
    if (chroma > top) [top, best] = [chroma, rgb];
  }
  const light = (best[0] * 0.3 + best[1] * 0.59 + best[2] * 0.11) / 62;
  const k = 1 / Math.max(1, light, Math.max(...best) / 150);
  return `rgb(${best.map((v) => Math.round(v * k)).join(" ")})`;
}

/** Случайные числа, но у одного и того же трека всегда одни и те же */
export function seeded(seed: string) {
  const g = { h: 2166136261 };
  for (const c of seed) g.h = Math.imul(g.h ^ c.charCodeAt(0), 16777619);
  return () => {
    g.h = (Math.imul(g.h ^ (g.h >>> 15), 2246822519) + 1) | 0;
    return ((g.h ^ (g.h >>> 13)) >>> 0) / 4294967296;
  };
}

/** Брызги: капли разлетаются от центра; у каждого трека свой рисунок, но всегда один и тот же */
function Splatter({ seed, colors }: { seed: string; colors: string[] }) {
  const drops = useMemo(() => {
    const rnd = seeded(seed);
    // мелкая пыль, капли покрупнее и длинные струи: тонкий хвост к центру, круглая голова наружу
    return Array.from({ length: 420 }, (_, i) => {
      const kind = i < 300 ? 0 : i < 375 ? 1 : 2;
      const a = rnd() * 360;
      const w = kind === 0 ? 0.04 + rnd() ** 3 * 0.16 : kind === 1 ? 0.14 + rnd() ** 2 * 0.4 : 0.12 + rnd() * 0.32;
      const tip = 19 + rnd() ** 0.7 * 29.5;
      const len = kind === 0 ? w * 2 : kind === 1 ? w * (2.5 + rnd() * 4) : 5 + rnd() * 13;
      const tail = Math.max(16, tip - len);
      const n = (v: number) => v.toFixed(2);
      const d = `M${n(tail)} 0Q${n(tip - w * 2)} ${n(-w * 0.5)} ${n(tip - w)} ${n(-w)}A${n(w)} ${n(w)} 0 1 1 ${n(tip - w)} ${n(w)}Q${n(tip - w * 2)} ${n(w * 0.5)} ${n(tail)} 0Z`;
      return { d, a, fill: colors[Math.floor(rnd() * colors.length)], o: 0.5 + rnd() * 0.45 };
    });
  }, [seed, colors]);
  return (
    <svg className={s.drops} viewBox="-50 -50 100 100">
      {drops.map((d, i) => (
        <path key={i} d={d.d} fill={d.fill} opacity={d.o} transform={`rotate(${d.a.toFixed(1)})`} />
      ))}
    </svg>
  );
}

/** Сама пластинка без иглы; крутятся края с переливами, этикетка и наклейки */
function Plate({ track, sheen, label, children }: { track: Track | null; sheen?: React.Ref<HTMLDivElement>; label?: React.Ref<HTMLDivElement>; children?: React.ReactNode }) {
  const drops = usePrefs((p) => p.vinylDrops);
  const palette = useTrackPalette(track);
  return (
    <>
      <div className={s.disc} />
      <div ref={sheen} className={s.sheen}>{drops && track && <Splatter seed={track.id} colors={palette} />}</div>
      <div className={s.grooves} />
      <div className={s.shine} />
      <div ref={label} className={s.label}>
        {track && <Cover key={track.id} track={track} full size="100%" radius={999} className={s.art} />}
        <i className={s.hole} />
      </div>
      {children}
    </>
  );
}

/** Карандаш рядом с «Настроить волну»: наклейки и рисунки на пластинке */
export function VinylPencil({ track, disc, className }: { track: Track; disc: React.RefObject<HTMLDivElement | null>; className: string }) {
  const [edit, setEdit] = useState<{ track: Track; box: EditorBox; label: string } | null>(null);
  const color = usePrefs((p) => p.vinylColor);
  const palette = useTrackPalette(edit?.track);
  const accent = useTrackColor(edit?.track);
  const open = () => {
    const el = disc.current;
    if (el) setEdit({ track, label: el.style.getPropertyValue("--label"), box: { w: el.offsetWidth, h: el.offsetWidth, round: "50%", buttons: [] } });
  };
  return (
    <>
      <button className={className} onClick={open} title="Наклейки и рисунки на пластинке" aria-haspopup="dialog">
        <Icon name="edit" size={18} />
      </button>
      {edit && (
        <StickerEditor track={edit.track} deck="vinyl" box={edit.box} onClose={() => setEdit(null)}>
          <div className={s.plate} data-color={color} style={{ "--vinyl": vinylOf([accent, ...palette]), "--label": edit.label } as React.CSSProperties}>
            <Plate track={edit.track} />
          </div>
        </StickerEditor>
      )}
    </>
  );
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
  const plate = useRef<HTMLDivElement>(null);
  const deco = useRef<HTMLDivElement>(null);
  const lifted = useRef(false);
  const color = usePrefs((p) => p.vinylColor);
  const rpm = usePrefs((p) => p.rpm);
  const face = useFlip(track, plate, lifted, calm || still);
  const palette = useTrackPalette(face);
  const accent = useTrackColor(face);
  const st = useRef({ angle: 0, speed: 0, arm: REST, held: null as number | null });
  const turn = scratch?.turn ?? null;
  const at = scratch?.at ?? null;
  const stickers = useStickers((x) => (face ? x.byId[face.id]?.vinyl : undefined));
  useFit(box);

  // наклейки нового трека нужны к моменту, когда пластинка перевернётся
  useEffect(() => {
    if (track) void loadStickers(track.id);
  }, [track]);

  // вернулись на главную, а музыка играет — игла уже на месте, а не опускается заново
  useLayoutEffect(() => {
    if (!usePlayer.getState().playing) return;
    const d = engine.duration || usePlayer.getState().duration;
    const v = st.current;
    v.arm = OUTER + (INNER - OUTER) * (d ? Math.min(1, engine.time() / d) : 0);
    arm.current?.setAttribute("transform", `translate(${AXIS.x} ${AXIS.y}) rotate(${v.arm.toFixed(3)})`);
  }, []);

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
        v.speed += ((spin ? rpm * 6 : 0) - v.speed) * (1 - Math.exp(-dt * (spin ? 3 : 2)));
        v.angle = (v.angle + v.speed * dt) % 360;
      }
      const d = engine.duration || usePlayer.getState().duration;
      const to = on && !lifted.current ? OUTER + (INNER - OUTER) * (d ? Math.min(1, (at ?? engine.time()) / d) : 0) : REST;
      v.arm = calm ? to : v.arm + (to - v.arm) * (1 - Math.exp(-dt * 5));
      const r = `rotate(${v.angle.toFixed(3)}deg)`;
      if (label.current) label.current.style.transform = r;
      if (sheen.current) sheen.current.style.transform = r;
      if (deco.current) deco.current.style.transform = r;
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
  }, [playing, calm, turn, at, still, rpm]);

  return (
    <div ref={box} className={s.vinyl} data-color={color} style={{ "--vinyl": vinylOf([accent, ...palette]) } as React.CSSProperties} aria-hidden>
      <div ref={plate} className={s.plate}>
        <Plate track={face} sheen={sheen} label={label}>
          {/* слой есть всегда, чтобы крутиться вместе со всем с самого начала */}
          <div ref={deco} className={s.deco}>
            <StickerLayer items={stickers} className={s.stickers} />
          </div>
        </Plate>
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
