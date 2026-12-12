"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { engine } from "@/lib/audio/engine";
import { upNext, usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useCurrentTrack, useTrackPalette } from "../hooks";
import { Cover } from "../ui/Cover";
import s from "./lyrics.module.css";

const BARS = 7;
// полосы частот по логарифмической шкале: от баса до верха
const BANDS = Array.from({ length: BARS }, (_, i) => {
  const lo = 60 * Math.pow(8000 / 60, i / BARS);
  const hi = 60 * Math.pow(8000 / 60, (i + 1) / BARS);
  return [lo, hi] as const;
});

/** Проигрыш: живые полоски в такт музыке, цветами обложки. */
export function BeatBars() {
  const track = useCurrentTrack();
  const palette = useTrackPalette(track);
  const els = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const level = new Array(BARS).fill(0.22);
    let raf = 0;
    const tick = () => {
      const playing = usePlayer.getState().playing;
      for (let i = 0; i < BARS; i++) {
        // верхние полосы тише от природы — подтягиваем, чтобы прыгали все
        const e = playing ? Math.min(1, engine.energy(BANDS[i][0], BANDS[i][1]) * (1 + i * 0.22)) : 0;
        const target = 0.22 + Math.pow(e, 1.4) * 0.78;
        level[i] += (target - level[i]) * (target > level[i] ? 0.55 : 0.18);
        const el = els.current[i];
        if (el) el.style.transform = `scaleY(${level[i].toFixed(3)})`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <span className={s.bars} aria-hidden>
      {Array.from({ length: BARS }, (_, i) => (
        <i
          key={i}
          ref={(el) => {
            els.current[i] = el;
          }}
          style={{ background: palette.length > 1 ? palette[i % palette.length] : undefined }}
        />
      ))}
    </span>
  );
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// Конфетти: одинаковые от раза к разу «случайные» числа — без Math.random в рендере.
const rnd = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const GLYPHS = ["♪", "♫", "♬", "✦", "•", "♩", "✧"];
const BURST = Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * Math.PI * 2 + rnd(i, 1) * 0.5;
  const r = 140 + rnd(i, 2) * 220;
  return {
    g: GLYPHS[i % GLYPHS.length],
    dx: Math.cos(a) * r,
    dy: Math.sin(a) * r * 0.62 - 60,
    rot: (rnd(i, 3) - 0.5) * 300,
    size: 0.9 + rnd(i, 4) * 1.3,
    delay: rnd(i, 5) * 0.25,
  };
});
const FLOAT = Array.from({ length: 9 }, (_, i) => ({
  g: GLYPHS[i % 3],
  x: (rnd(i, 6) - 0.5) * 640,
  size: 0.9 + rnd(i, 7),
  dur: 5 + rnd(i, 8) * 4,
  delay: rnd(i, 9) * 6,
}));

/** Отсчёт до следующего трека. Отдельно от финала, чтобы 4 раза в секунду перерисовывался только он. */
function Countdown() {
  const left = usePlayer((p) => Math.max(0, p.duration - p.time));
  // полный круг — сколько оставалось, когда финал появился
  const [total] = useState(() => Math.max(1, left));
  return (
    <span className={s.ring} title={`через ${fmt(left)}`}>
      <svg viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="15" className={s.ringBg} />
        <circle cx="18" cy="18" r="15" className={s.ringFg} style={{ strokeDashoffset: 94.25 * (1 - Math.min(1, left / total)) }} />
      </svg>
      <span>{Math.ceil(left)}</span>
    </span>
  );
}

/** Конец песни: ноты разлетаются, выплывают титры и «Дальше» с отсчётом до следующего трека. */
export function Outro() {
  const track = useCurrentTrack();
  const palette = useTrackPalette(track);
  const nextId = usePlayer((p) => (p.repeat === "one" ? p.queue[p.index] : upNext(p)?.id));
  const next = useLibrary((l) => (nextId ? l.byId[nextId] : undefined));
  const color = (i: number) => palette[i % palette.length];
  const ref = useRef<HTMLDivElement>(null);

  // текст тёмный — значит, фон светлый: ноты и подложку делаем под светлый фон
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const m = getComputedStyle(el).color.match(/[\d.]+/g);
    const [r, g, b] = (m ?? ["255", "255", "255"]).map(Number);
    el.classList.toggle(s.outroLight, 0.299 * r + 0.587 * g + 0.114 * b < 128);
  });

  // очередь кончилась — плеер всё равно включит случайный трек; выбираем его сейчас, чтобы показать
  useEffect(() => {
    if (!nextId) usePlayer.getState().ensureNext();
  }, [nextId]);

  return (
    <div ref={ref} className={s.outro} onClick={(e) => e.stopPropagation()}>
      <div className={s.confetti} aria-hidden>
        {BURST.map((p, i) => (
          <span
            key={i}
            className={s.burst}
            style={
              {
                "--dx": `${p.dx}px`,
                "--dy": `${p.dy}px`,
                "--rot": `${p.rot}deg`,
                animationDelay: `${p.delay}s`,
                fontSize: `${p.size}em`,
                color: color(i),
              } as CSSProperties
            }
          >
            {p.g}
          </span>
        ))}
        {FLOAT.map((p, i) => (
          <span
            key={`f${i}`}
            className={s.float}
            style={{ left: `calc(50% + ${p.x}px)`, fontSize: `${p.size}em`, animationDuration: `${p.dur}s`, animationDelay: `${1.2 + p.delay}s`, color: color(i + 1) }}
          >
            {p.g}
          </span>
        ))}
      </div>

      {track && (
        <div className={s.credits}>
          <div className={s.creditsTitle}>{track.title}</div>
          <div className={s.creditsArtist}>{track.artist}</div>
        </div>
      )}

      {next && (
        <button className={s.upNext} onClick={() => usePlayer.getState().next()} title="Включить сейчас">
          <Cover track={next} size={56} radius={8} />
          <span className={s.upNextText}>
            <span className={s.upNextLabel}>{next.id === track?.id ? "Ещё раз" : "Дальше"}</span>
            <span className={`${s.upNextTitle} ellipsis`}>{next.title}</span>
            <span className={`${s.upNextArtist} ellipsis`}>{next.artist}</span>
          </span>
          <Countdown />
        </button>
      )}
    </div>
  );
}
