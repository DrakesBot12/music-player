"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { LyricLine, LyricWord, Lyrics, PartStyle, TrackStyleOverrides } from "@/lib/types";
import type { ResolvedStyle } from "@/lib/defaults";
import { findLineIndex, splitWords } from "@/lib/lyrics/lrc";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { BeatDetector } from "@/lib/audio/beat";
import { useLeaving } from "../ui/Swap";
import { BeatBars, Outro } from "./LyricsExtras";
import s from "./lyrics.module.css";

interface Props {
  lyrics: Lyrics;
  style: ResolvedStyle;
  overrides?: TrackStyleOverrides;
  wordMode: boolean;
  offset: number; // сек, + — текст позже
  /** Где держать активную строку по высоте (0–1) */
  anchor?: number;
  /** Клик по строке перематывает */
  seekable?: boolean;
  /** Предпросмотр в редакторе: не привязываться к реальному времени */
  previewIndex?: number;
  className?: string;
}

/** Слова с таймингом: из файла или оценкой по длине слов. */
function wordsFor(line: LyricLine): LyricWord[] {
  if (line.words?.length) return line.words;
  const parts = splitWords(line.text);
  const sing = Math.max(0.8, Math.min(line.end - line.time, line.text.length * 0.075 + 0.5));
  const total = parts.reduce((a, p) => a + p.trim().length + 1, 0);
  let t = line.time;
  return parts.map((p) => {
    const d = (sing * (p.trim().length + 1)) / total;
    const w = { text: p, time: t, end: t + d };
    t += d;
    return w;
  });
}

function partCss(p: PartStyle | undefined): CSSProperties | undefined {
  if (!p) return undefined;
  return {
    fontFamily: p.fontFamily,
    fontWeight: p.fontWeight,
    fontStyle: p.italic ? "italic" : undefined,
    color: p.color,
    letterSpacing: p.letterSpacing != null ? `${p.letterSpacing}em` : undefined,
    textTransform: p.textCase && p.textCase !== "none" ? p.textCase : undefined,
    WebkitTextStroke: p.strokeWidth ? `${p.strokeWidth}px ${p.strokeColor ?? "#000"}` : undefined,
    display: p.scale && p.scale !== 1 ? "inline-block" : undefined,
    transform: p.scale && p.scale !== 1 ? `scale(${p.scale})` : undefined,
  };
}

export function LyricsView({ lyrics, style, overrides, wordMode, offset, anchor = 0.42, seekable = true, previewIndex, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const lineEls = useRef<(HTMLDivElement | null)[]>([]);
  const wordEls = useRef<(HTMLSpanElement | null)[]>([]);
  const pulseEl = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(-1);
  const activeRef = useRef(-1);
  const userScroll = useRef(0);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWheel = useRef(0);
  const seek = usePlayer((p) => p.seek);
  const playing = usePlayer((p) => p.playing);
  /** Текст уходит при смене трека — замираем, чтобы строки не дёргались во время затухания */
  const leaving = useLeaving();

  const lines = lyrics.lines;
  /** Как в ЯМ: если пару секунд ничего не трогают, уже спетые строки прячутся. */
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (previewIndex != null) return;
    let timer: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), 3500);
    };
    const evs = ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, wake, { passive: true }));
    timer = setTimeout(() => setIdle(true), 3500);
    return () => {
      clearTimeout(timer);
      evs.forEach((e) => window.removeEventListener(e, wake));
    };
  }, [previewIndex]);
  const lastTextIdx = useMemo(() => lines.findLastIndex((l) => l.text.trim()), [lines]);
  const firstTextIdx = useMemo(() => lines.findIndex((l) => l.text.trim()), [lines]);
  /** До первой строки — три прыгающие точки по центру, текст стоит под ними. */
  const introEl = useRef<HTMLDivElement>(null);
  /** Отсчёт 3-2-1 вместо точек в последние 3 с перед первой строкой (если вступление длиннее 3 с). 0 — точки. */
  const [count, setCount] = useState(0);
  const countRef = useRef(0);
  const track = usePlayer((p) => p.queue[p.index]);
  const shown = previewIndex ?? active;

  // Слова считаем один раз на текст.
  const words = useMemo(() => lines.map((l) => (wordMode || overrides?.words ? wordsFor(l) : null)), [lines, wordMode, overrides?.words]);

  const transition = style.transition;
  const scaleIn = transition === "scale" ? style.activeScale : 1;

  /** Расставить строки: каждая едет к своей позиции, ниже активной — с задержкой волной. */
  const layout = useCallback(
    (instant = false) => {
      const el = box.current;
      if (!el) return;
      const H = el.clientHeight;
      const idx = Math.max(0, shown);
      const target = lineEls.current[idx];
      if (!target) return;
      const center = target.offsetTop + target.offsetHeight / 2;
      // во вступлении первая строка уходит под точки
      const introShift = shown < 0 ? target.offsetHeight / 2 + (introEl.current?.offsetHeight ?? 0) / 2 + 8 : 0;
      const y = H * anchor - center - userScroll.current + introShift;
      lineEls.current.forEach((ln, i) => {
        if (!ln) return;
        const d = i - shown;
        const delay = instant ? 0 : transition === "fade" ? 0 : Math.min(Math.abs(d), 8) * (d > 0 ? 32 : 14);
        ln.style.transitionDelay = `${delay}ms`;
        ln.style.transform = `translate3d(0, ${y}px, 0) scale(${d === 0 ? 1 : 1 / scaleIn})`;
      });
    },
    [shown, anchor, scaleIn, transition],
  );

  /** Последняя расстановка — для наблюдателей, которых незачем пересоздавать на каждой строке. */
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  /** Сбросить ручную прокрутку и одним плавным движением, без «волны», встать на текущую строку. */
  const glide = useCallback(() => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    userScroll.current = 0;
    lineEls.current.forEach((ln) => ln && (ln.style.transitionDuration = "480ms"));
    layout(true);
    scrollTimer.current = setTimeout(() => {
      lineEls.current.forEach((ln) => ln && (ln.style.transitionDuration = ""));
      scrollTimer.current = null;
    }, 520);
  }, [layout]);

  /** Вернуться к текущей строке после ручной прокрутки. */
  const returnToCurrent = useCallback(() => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = null;
    if (!userScroll.current) return false;
    glide();
    return true;
  }, [glide]);

  /** Нажали на строку: прокрутку сбрасываем сразу — выбранная строка встаёт по центру, как текущая. */
  const jumpRef = useRef(false);
  const jumpTo = (time: number, i: number) => {
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = null;
    if (i === shown) glide();
    else jumpRef.current = true;
    seek(Math.max(0, time));
  };

  const lastShown = useRef(shown);
  const placed = useRef(false);
  useLayoutEffect(() => {
    // первая расстановка — без анимации, иначе строки съезжаются из одной точки
    if (!placed.current) {
      placed.current = true;
      lineEls.current.forEach((ln) => ln && (ln.style.transition = "none"));
      layout(true);
      void box.current?.offsetHeight;
      lineEls.current.forEach((ln) => ln && (ln.style.transition = ""));
      return;
    }
    // строка сменилась, а текст прокручен рукой и колёсико уже не крутят — едем к текущей
    if (shown !== lastShown.current) {
      lastShown.current = shown;
      if (jumpRef.current) {
        jumpRef.current = false;
        glide();
        return;
      }
      if (userScroll.current && performance.now() - lastWheel.current > 1200 && returnToCurrent()) return;
    }
    layout();
  }, [layout, returnToCurrent, glide, shown, lines, style.fontSize, style.lineHeight, style.fontFamily, style.letterSpacing, style.fontWeight]);

  // Нажали «играть» после прокрутки — сразу возвращаемся к текущей строке.
  const wasPlaying = useRef(playing);
  useEffect(() => {
    if (playing && !wasPlaying.current) returnToCurrent();
    wasPlaying.current = playing;
  }, [playing, returnToCurrent]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => layoutRef.current(true));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Шрифт догрузился — высота строк другая.
  useEffect(() => {
    let alive = true;
    document.fonts?.ready.then(() => alive && layoutRef.current(true));
    return () => {
      alive = false;
    };
  }, [style.fontFamily, lines]);

  // Покадровый цикл: активная строка, подсветка слова, пульс.
  useEffect(() => {
    if (previewIndex != null || leaving) return;
    let raf = 0;
    let lastWord = -2;
    let lastFirst: HTMLSpanElement | null = null;
    const beat = new BeatDetector();
    const pulse = style.beatPulse && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loop = () => {
      const t = engine.time() - offset;
      const idx = findLineIndex(lines, t);
      if (idx !== activeRef.current) {
        activeRef.current = idx;
        lastWord = -2;
        setActive(idx);
      }
      let c = 0;
      const first = firstTextIdx >= 0 ? lines[firstTextIdx] : null;
      if (first && first.time > 3 && idx < firstTextIdx) {
        const left = first.time - t;
        if (left > 0 && left <= 3) c = Math.ceil(left);
      }
      if (c !== countRef.current) {
        countRef.current = c;
        setCount(c);
      }
      const ws = idx >= 0 ? words[idx] : null;
      if (ws && wordMode) {
        let wi = -1;
        for (let i = 0; i < ws.length; i++) if (ws[i].time <= t) wi = i;
        for (let i = 0; i < ws.length; i++) {
          const el = wordEls.current[i];
          if (!el) continue;
          if (i === wi) {
            const w = ws[i];
            const p = Math.max(0, Math.min(1, (t - w.time) / Math.max(0.08, Math.min(w.end, w.time + 1.6) - w.time)));
            el.style.setProperty("--w", `${(p * 100).toFixed(1)}%`);
          }
          if (wi !== lastWord || wordEls.current[0] !== lastFirst) {
            el.dataset.s = i < wi ? "past" : i === wi ? "now" : "next";
            if (i < wi) el.style.setProperty("--w", "100%");
            if (i > wi) el.style.setProperty("--w", "0%");
          }
        }
        lastWord = wi;
        lastFirst = wordEls.current[0];
      }
      if (pulse && pulseEl.current) {
        const p = beat.update(engine);
        pulseEl.current.style.transform = `scale(${1 + p * 0.045})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [lines, words, wordMode, offset, style.beatPulse, previewIndex, leaving, firstTextIdx]);

  // Ручная прокрутка колёсиком: через 3 с текст сам возвращается к текущей строке.
  // Дальше 20rem за первую и последнюю строку не уезжаем — текст не теряется с экрана.
  const onWheel = (e: React.WheelEvent) => scrollBy(e.deltaY, "120ms");

  // Телефон: текст листают пальцем (вверх-вниз). Свайп вбок — это смена трека, его не трогаем.
  const touch = useRef<{ y: number; x: number; vert: boolean | null; moved: boolean } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touch.current = { y: t.clientY, x: t.clientX, vert: null, moved: false };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = touch.current;
    if (!s) return;
    const t = e.touches[0];
    const dy = t.clientY - s.y;
    if (s.vert == null) {
      if (Math.hypot(t.clientX - s.x, dy) < 8) return;
      s.vert = Math.abs(dy) >= Math.abs(t.clientX - s.x);
    }
    if (!s.vert) return;
    s.moved = true;
    scrollBy(-dy, "0ms");
    s.y = t.clientY;
    s.x = t.clientX;
  };
  /** После листания «клик» по строке не перематывает трек */
  const onClickCapture = (e: React.MouseEvent) => {
    if (!touch.current?.moved) return;
    touch.current = null;
    e.preventDefault();
    e.stopPropagation();
  };

  const scrollBy = (delta: number, ms: string) => {
    const el = box.current;
    const target = lineEls.current[Math.max(0, shown)];
    const last = lineEls.current[lines.length - 1];
    if (!el || !target || !last) return;
    const H = el.clientHeight;
    const margin = 20 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    const base = H * anchor - (target.offsetTop + target.offsetHeight / 2); // сдвиг без прокрутки
    const textEnd = last.offsetTop + last.offsetHeight;
    // y — сдвиг всех строк: верх текста не ниже margin, низ не выше H - margin
    let lo = H - margin - textEnd;
    let hi = margin;
    lo = Math.min(lo, base);
    hi = Math.max(hi, base);
    const y = Math.max(lo, Math.min(hi, base - (userScroll.current + delta)));
    userScroll.current = base - y;
    lastWheel.current = performance.now();
    lineEls.current.forEach((ln) => ln && (ln.style.transitionDuration = ms));
    layout(true);
    if (scrollTimer.current) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(returnToCurrent, 3000);
  };

  // Контур — SVG-фильтром по силуэту букв, а не -webkit-text-stroke:
  // у переменных шрифтов stroke обводит каждую часть буквы и даёт линии внутри.
  const filterId = "ol" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const strokeW = style.strokeWidth || 0;
  const hollow = strokeW > 0 && (style.color === "transparent" || /^#[0-9a-f]{6}00$/i.test(style.color));

  const fs = style.fontSize;
  const vars = {
    "--fs": fs,
    "--lh": style.lineHeight,
    "--ls": `${style.letterSpacing}em`,
    "--fw": style.fontWeight,
    "--ff": style.fontFamily,
    // полый текст: заливку берём цвета контура, а фильтр оставляет от неё только кольцо
    "--c": hollow ? style.strokeColor : style.color,
    "--dim": style.dimColor,
    "--dimop": style.dimOpacity,
    "--blur": `${style.inactiveBlur}px`,
    "--ms": `${style.transitionMs}ms`,
    "--align": style.align,
    "--origin": style.align === "left" ? "left center" : style.align === "right" ? "right center" : "center center",
    // запас по краям: «Пульс» раздувает текущую строку на 4,5 % — иначе её края обрезаются у края колонки
    "--pad-l": style.beatPulse ? (style.align === "left" ? "0%" : style.align === "right" ? "4.5%" : "2.3%") : "0%",
    "--pad-r": style.beatPulse ? (style.align === "right" ? "0%" : style.align === "left" ? "4.5%" : "2.3%") : "0%",
    "--outline": strokeW ? `url(#${filterId})` : undefined,
    "--shadow": style.shadow ? `drop-shadow(0 0.05em ${(0.25 * style.shadow).toFixed(2)}em ${hexA(style.shadowColor, style.shadow)})` : undefined,
    fontStyle: style.italic ? "italic" : "normal",
    textTransform: style.textCase === "none" ? undefined : style.textCase,
  } as CSSProperties;

  return (
    <div
      ref={box}
      className={`${s.lyrics} ${s["t_" + transition]} ${className ?? ""}`}
      style={vars}
      onWheel={onWheel}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onClickCapture={onClickCapture}
      data-karaoke={wordMode ? style.karaoke : undefined}
      data-outline={strokeW > 0 ? (hollow ? "hollow" : "solid") : undefined}
    >
      {strokeW > 0 && (
        <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
          <filter id={filterId} x="-10%" y="-30%" width="120%" height="160%" colorInterpolationFilters="sRGB">
            {hollow ? (
              <>
                {/* кольцо шириной strokeW по краю силуэта: расширенный минус суженный */}
                <feMorphology in="SourceAlpha" operator="dilate" radius={strokeW / 2} result="outer" />
                <feMorphology in="SourceAlpha" operator="erode" radius={strokeW / 2} result="inner" />
                <feComposite in="outer" in2="inner" operator="out" result="ring" />
                <feFlood floodColor={style.strokeColor} />
                <feComposite in2="ring" operator="in" />
              </>
            ) : (
              <>
                {/* обводка снаружи, заливка поверх — тоже без внутренних линий */}
                <feMorphology in="SourceAlpha" operator="dilate" radius={strokeW} result="outer" />
                <feFlood floodColor={style.strokeColor} />
                <feComposite in2="outer" operator="in" result="stroke" />
                <feMerge>
                  <feMergeNode in="stroke" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </>
            )}
          </filter>
        </svg>
      )}
      {previewIndex == null && (
        <div ref={introEl} className={`${s.introDots} ${shown < 0 ? s.introOn : ""}`} style={{ top: `${anchor * 100}%` }} aria-hidden>
          {count && shown < 0 ? (
            <span key={count} className={s.count}>
              {count}
            </span>
          ) : (
            <span className={s.dotsInner}>
              <i />
              <i />
              <i />
            </span>
          )}
        </div>
      )}
      {lines.map((line, i) => {
        const d = i - shown;
        const ad = Math.abs(d);
        const isActive = d === 0;
        const empty = !line.text.trim();
        const falloff = shown < 0 && i < 3 ? 0.8 : Math.max(0.12, 1 - (ad - 1) * 0.2);
        const lineStyle: CSSProperties = {
          opacity: isActive ? 1 : idle && d < 0 && previewIndex == null ? 0 : style.dimOpacity * falloff,
          filter: isActive || ad > 5 ? "none" : `blur(calc(var(--blur) * ${Math.min(ad, 3)}))`,
          ...partCss(overrides?.lines?.[i]),
        };
        const ws = words[i];
        return (
          <div
            key={i}
            ref={(el) => {
              lineEls.current[i] = el;
            }}
            className={`${s.line} ${isActive ? s.active : ""} ${empty ? s.dots : ""}`}
            style={lineStyle}
            onClick={seekable ? () => jumpTo(line.time + offset + 0.01, i) : undefined}
          >
            {/* проигрыш и финал — без стиля строк (контур, тень, пульс): это интерфейс, а не текст песни */}
            <div className={`${s.inner} ${empty ? s.plain : ""}`} ref={isActive && !empty ? pulseEl : undefined}>
              {empty ? (
                // проигрыш — полоски в такт, после последней строки — финал
                isActive && !leaving && i > firstTextIdx ? (
                  i > lastTextIdx ? <Outro key={track} /> : <BeatBars />
                ) : isActive && i < firstTextIdx && count ? (
                  <span key={count} className={s.count}>
                    {count}
                  </span>
                ) : (
                  <span className={s.dotsInner}>
                    <i />
                    <i />
                    <i />
                  </span>
                )
              ) : ws ? (
                ws.map((w, j) => (
                  <span
                    key={j}
                    ref={
                      isActive
                        ? (el) => {
                            wordEls.current[j] = el;
                          }
                        : undefined
                    }
                    className={s.word}
                    data-s={isActive ? "next" : undefined}
                    style={partCss(overrides?.words?.[`${i}:${j}`])}
                  >
                    {w.text}
                  </span>
                ))
              ) : (
                line.text
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function hexA(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.min(1, a).toFixed(2)})`;
}
