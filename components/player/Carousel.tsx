"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { Track } from "@/lib/types";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { upNext } from "@/store/player/queue";
import { rideTo, riding, shiftOf, startDroplet, stopRide } from "./droplet";
import s from "./carousel.module.css";

const FAR = 70; // столько пикселей вбок — листаем
/** Увели и вернулись настолько назад — передумали, трек не меняем */
const BACK = 40;
/** Нижняя плашка: палец прошёл эту долю пути — соседняя уже стоит на месте */
const REACH = 0.68;
/** Плашка идёт за пальцем, к концу чуть быстрее него: иначе соседнюю не довести, не упёршись в край экрана */
const follow = (dx: number, step: number) => {
  const a = Math.abs(dx);
  return Math.sign(dx) * Math.min(step, a + ((1 / REACH - 1) * a * a) / (step * REACH));
};
const FLICK = 0.45; // или быстрый короткий взмах, пикселей в миллисекунду
const EASE = "transform 0.34s cubic-bezier(0.22, 0.8, 0.3, 1)";

/** Пока лента едет, у краёв экрана обложки тают; ending — едет на место, дальше края снова обычные */
function fade(root: HTMLElement | null, ending: boolean) {
  if (!root) return;
  root.dataset.moving = ending ? "ending" : "";
  if (ending) setTimeout(() => root.dataset.moving === "ending" && delete root.dataset.moving, 260);
}

/**
 * Телефон: лента «прошлый — текущий — следующий трек», как в ЯМ. Едет за пальцем целиком,
 * соседний трек уже виден. Влево — следующий, вправо — предыдущий; вертикальные жесты не трогаем.
 * Сосед стоит за краем экрана. drop — лента лежит в нижней плашке и отрывается от меню каплей.
 * Высоту ленте задаёт текущий трек.
 */
export function Carousel({ track, drop = false, className, children }: { track: Track; drop?: boolean; className?: string; children: (t: Track, now: boolean) => ReactNode }) {
  const byId = useLibrary((l) => l.byId);
  const id = track.id;
  const next = usePlayer((p) => upNext(p)?.id ?? null);
  const prev = usePlayer((p) => (p.index > 0 ? p.queue[p.index - 1] : p.repeat === "all" && p.queue.length > 1 ? p.queue[p.queue.length - 1] : null));

  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  /** peak — самое дальнее место, куда палец увёл ленту (со знаком) */
  const touch = useRef<{ x: number; y: number; at: number; dx: number; side: boolean | null; peak: number } | null>(null);
  /** Отпустили: лента уехала к соседу и ждёт, пока плеер на него переключится */
  const going = useRef<{ dir: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  /** После свайпа «клик» не считается нажатием */
  const swipedAt = useRef(0);
  const shown = useRef({ id, prev, next });

  const step = () => ((strip.current?.offsetWidth ?? 0) + window.innerWidth) / 2;
  const droplet = () => {
    if (drop && root.current && strip.current) startDroplet(root.current, strip.current);
  };
  const move = (x: number, smooth: boolean) => {
    const el = strip.current;
    fade(root.current, smooth && !x);
    if (!el || (drop && smooth && rideTo(el, x))) return;
    if (drop) stopRide();
    el.style.transition = smooth ? EASE : "none";
    el.style.transform = `translate3d(${x}px, 0, 0)`;
  };

  // Трек сменился: соседи встали на новые места — сдвигаем ленту так, чтобы глаз этого не заметил, и доводим до середины.
  useLayoutEffect(() => {
    const was = shown.current;
    shown.current = { id, prev, next };
    const el = strip.current;
    if (was.id === id || !el) return;
    const swiped = going.current?.dir;
    if (going.current) clearTimeout(going.current.timer);
    going.current = null;
    const dir = was.id === prev && was.id === next ? (swiped ?? 1) : was.id === prev ? 1 : was.id === next ? -1 : 0;
    const x = shiftOf(el);
    const w = el.offsetWidth;
    fade(root.current, true);
    if (!dir || !w) {
      el.style.transition = "none";
      el.style.transform = "";
      return;
    }
    el.style.transition = "none";
    el.style.transform = `translate3d(${x + (dir * (w + window.innerWidth)) / 2}px, 0, 0)`;
    el.getBoundingClientRect(); // без этого браузер склеит оба сдвига в один
    // трек сменился сам или кнопкой — плашка отрывается так же
    if (drop && root.current && Math.abs(shiftOf(el)) > 1) startDroplet(root.current, el);
    if (drop && rideTo(el, 0)) return;
    el.style.transition = EASE;
    el.style.transform = "translate3d(0, 0, 0)";
  }, [id, prev, next, drop]);

  useLayoutEffect(
    () => () => {
      if (going.current) clearTimeout(going.current.timer);
    },
    [],
  );

  const end = (at: number, cancel = false) => {
    const t = touch.current;
    touch.current = null;
    if (!t?.side) return;
    swipedAt.current = at;
    if (going.current) return;
    if (!t.dx) return move(0, true);
    const to = t.dx < 0 ? next : prev;
    const speed = Math.abs(t.dx) / Math.max(1, at - t.at);
    const back = Math.abs(t.peak) - t.dx * Math.sign(t.peak) > BACK;
    if (cancel || back || !to || (Math.abs(t.dx) < FAR && !(Math.abs(t.dx) > 24 && speed > FLICK))) return move(0, true);
    go(t.dx < 0 ? 1 : -1, to);
  };

  /** Листнуть: лента уезжает к соседу, плеер переключается */
  const go = (dir: number, to: string) => {
    move(-dir * step(), true);
    // тот же трек (повтор из одного) или файл не нашёлся — лента возвращается сама
    const timer = setTimeout(
      () => {
        going.current = null;
        move(0, to !== id);
      },
      to === id ? 360 : 4000,
    );
    going.current = { dir, timer };
    const P = usePlayer.getState();
    if (dir > 0) void P.next();
    else void P.prev(true);
  };

  // ключ — сам трек: сосед, став текущим, не пересоздаётся, и обложка не мигает
  const slots: { key: string; t: Track; at: string }[] = [{ key: id, t: track, at: "now" }];
  for (const [other, at] of [
    [next, "next"],
    [prev, "prev"],
  ] as const) {
    const t = other ? byId[other] : null;
    if (t) slots.push({ key: slots.some((x) => x.key === t.id) ? `${t.id}:${at}` : t.id, t, at });
  }

  return (
    <div
      className={`${s.root} ${drop ? "" : s.wide} ${className ?? ""}`}
      ref={root}
      onTouchStart={(e) => {
        if (e.touches.length !== 1 || going.current) return;
        if ((e.target as HTMLElement).closest('[role="slider"], input')) return;
        usePlayer.getState().ensureNext(); // очередь кончается — сосед нужен уже сейчас
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, dx: 0, side: null, peak: 0 };
      }}
      onTouchMove={(e) => {
        const t = touch.current;
        if (!t) return;
        if (going.current || (drop && riding(strip.current))) {
          // плашка доезжает до места сама — палец начнёт новый счёт отсюда
          t.x = e.touches[0].clientX;
          t.dx = t.peak = 0;
          return;
        }
        const dx = e.touches[0].clientX - t.x;
        const dy = e.touches[0].clientY - t.y;
        // направление решаем один раз, после первых 10 пикселей
        if (t.side == null && Math.hypot(dx, dy) > 10) t.side = Math.abs(dx) > Math.abs(dy) * 1.4;
        if (!t.side) return;
        // каждый раз, а не только в начале: соседняя плашка встала на место — капля выключилась, повели обратно — нужна снова
        droplet();
        t.dx = dx;
        if (dx * t.peak < 0 || Math.abs(dx) > Math.abs(t.peak)) t.peak = dx;
        const free = !!(dx < 0 ? next : prev);
        move(!free ? dx * 0.25 : drop ? follow(dx, step()) : dx, false);
      }}
      onTouchEnd={(e) => end(e.timeStamp)}
      onTouchCancel={(e) => end(e.timeStamp, true)}
      onClickCapture={(e) => {
        if (e.timeStamp - swipedAt.current > 500) return;
        swipedAt.current = 0;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className={s.strip} ref={strip}>
        {slots.map(({ key, t, at }) => (
          <div key={key} className={s.slot} data-at={at} aria-hidden={at !== "now" || undefined} inert={at !== "now"}>
            {children(t, at === "now")}
          </div>
        ))}
      </div>
    </div>
  );
}
