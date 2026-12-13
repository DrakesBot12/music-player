"use client";
// Бегущий текст: расстановка строк, прокрутка рукой и возврат к текущей строке.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { LyricLine } from "@/lib/types";
import type { ResolvedStyle } from "@/lib/defaults";
import { usePlayer } from "@/store/player";

/** shown — текущая строка (-1 — вступление), anchor — где её держать по высоте (0–1) */
export function useLineScroll(lines: LyricLine[], shown: number, anchor: number, style: ResolvedStyle) {
  const box = useRef<HTMLDivElement>(null);
  const lineEls = useRef<(HTMLDivElement | null)[]>([]);
  /** Точки и отсчёт до первой строки */
  const introEl = useRef<HTMLDivElement>(null);
  const userScroll = useRef(0);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastWheel = useRef(0);
  const seek = usePlayer((p) => p.seek);
  const playing = usePlayer((p) => p.playing);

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

  return { box, lineEls, introEl, jumpTo, on: { onWheel, onTouchStart, onTouchMove, onClickCapture } };
}
