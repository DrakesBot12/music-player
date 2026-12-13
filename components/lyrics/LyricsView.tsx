"use client";
import { useId, useMemo } from "react";
import type { CSSProperties } from "react";
import type { Lyrics, TrackStyleOverrides } from "@/lib/types";
import type { ResolvedStyle } from "@/lib/defaults";
import { usePlayer } from "@/store/player";
import { useLeaving } from "../ui/Swap";
import { isHollow, partCss, styleVars, wordsFor } from "./lineStyle";
import { BeatBars, Outro } from "./LyricsExtras";
import { OutlineFilter } from "./OutlineFilter";
import { useIdle } from "./useIdle";
import { useLineScroll } from "./useLineScroll";
import { useLyricsClock } from "./useLyricsClock";
import s from "./lyrics.module.css";

interface Props {
  lyrics: Lyrics;
  style: ResolvedStyle;
  overrides?: TrackStyleOverrides;
  wordMode: boolean;
  offset: number; // сек, + — текст позже
  /** Где держать активную строку по высоте (0–1) */
  anchor?: number;
}

export function LyricsView({ lyrics, style, overrides, wordMode, offset, anchor = 0.42 }: Props) {
  /** Текст уходит при смене трека — замираем, чтобы строки не дёргались во время затухания */
  const leaving = useLeaving();
  const track = usePlayer((p) => p.queue[p.index]);
  const lines = lyrics.lines;
  const idle = useIdle();
  const lastTextIdx = useMemo(() => lines.findLastIndex((l) => l.text.trim()), [lines]);
  const firstTextIdx = useMemo(() => lines.findIndex((l) => l.text.trim()), [lines]);
  // Слова считаем один раз на текст.
  const words = useMemo(() => lines.map((l) => (wordMode || overrides?.words ? wordsFor(l) : null)), [lines, wordMode, overrides?.words]);
  const { active: shown, count, wordEls, pulseEl } = useLyricsClock({ lines, words, wordMode, offset, beatPulse: style.beatPulse, firstTextIdx, off: leaving });
  const { box, lineEls, introEl, jumpTo, on } = useLineScroll(lines, shown, anchor, style);

  const filterId = "ol" + useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const strokeW = style.strokeWidth || 0;
  const hollow = isHollow(style);

  return (
    <div
      ref={box}
      className={`${s.lyrics} ${s["t_" + style.transition]}`}
      style={styleVars(style, filterId)}
      {...on}
      data-karaoke={wordMode ? style.karaoke : undefined}
      data-outline={strokeW > 0 ? (hollow ? "hollow" : "solid") : undefined}
    >
      {strokeW > 0 && <OutlineFilter id={filterId} width={strokeW} color={style.strokeColor} hollow={hollow} />}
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
      {lines.map((line, i) => {
        const d = i - shown;
        const ad = Math.abs(d);
        const isActive = d === 0;
        const empty = !line.text.trim();
        const falloff = shown < 0 && i < 3 ? 0.8 : Math.max(0.12, 1 - (ad - 1) * 0.2);
        const lineStyle: CSSProperties = {
          opacity: isActive ? 1 : idle && d < 0 ? 0 : style.dimOpacity * falloff,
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
            onClick={() => jumpTo(line.time + offset + 0.01, i)}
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
