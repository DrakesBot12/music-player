"use client";
// Бегущий текст, каждый кадр: текущая строка, отсчёт до первой, подсветка слов и пульс в бит.
import { useEffect, useRef, useState } from "react";
import type { LyricLine, LyricWord } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { BeatDetector } from "@/lib/audio/beat";
import { findLineIndex } from "@/lib/lyrics/lrc";

export function useLyricsClock({
  lines,
  words,
  wordMode,
  offset,
  beatPulse,
  firstTextIdx,
  off,
}: {
  lines: LyricLine[];
  words: (LyricWord[] | null)[];
  wordMode: boolean;
  offset: number;
  beatPulse: boolean;
  /** Первая строка со словами */
  firstTextIdx: number;
  /** Текст уходит: замираем */
  off: boolean;
}) {
  const wordEls = useRef<(HTMLSpanElement | null)[]>([]);
  const pulseEl = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState(-1);
  const activeRef = useRef(-1);
  /** Отсчёт 3-2-1 вместо точек в последние 3 с перед первой строкой (если вступление длиннее 3 с). 0 — точки. */
  const [count, setCount] = useState(0);
  const countRef = useRef(0);

  useEffect(() => {
    if (off) return;
    let raf = 0;
    let lastWord = -2;
    let lastFirst: HTMLSpanElement | null = null;
    const beat = new BeatDetector();
    const pulse = beatPulse && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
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
  }, [lines, words, wordMode, offset, beatPulse, off, firstTextIdx]);

  return { active, count, wordEls, pulseEl };
}
