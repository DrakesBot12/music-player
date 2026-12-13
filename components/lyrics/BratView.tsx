"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Lyrics } from "@/lib/types";
import type { ResolvedStyle } from "@/lib/defaults";
import { BRAT_THEMES } from "@/lib/brat/themes";
import { layoutBrat } from "@/lib/brat/fit";
import { findLineIndex } from "@/lib/lyrics/lrc";
import { engine } from "@/lib/audio/engine";
import { BeatDetector } from "@/lib/audio/beat";
import { Visualizer } from "../visualizer/Visualizer";
import { luminance, readableOn } from "@/lib/theme/color";
import { BeatBars, Outro } from "./LyricsExtras";
import s from "./brat.module.css";

interface Props {
  lyrics: Lyrics | null;
  style: ResolvedStyle;
  offset: number;
  /** Текст до первой строки и когда текста нет */
  idleText: string;
  /** Отступ текстового блока слева, доля ширины (место под обложку) */
  leftInset?: number;
  /** Показать конкретный текст (предпросмотр в редакторе) */
  previewText?: string;
  /** Цвета живого фона (пятна) — цвета обложки */
  blobs?: string[];
  /** Цвет обложки — для фона «Обложка» */
  coverColor?: string;
  /** Под текстом лежит фон трека (картинка/видео) — сцену делаем прозрачной */
  media?: boolean;
  className?: string;
}

export function BratView({ lyrics, style, offset, idleText, leftInset = 0, previewText, blobs, coverColor, media, className }: Props) {
  const opts = style.brat;
  const theme = BRAT_THEMES[opts.theme] ?? BRAT_THEMES.green;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [idx, setIdx] = useState(-1);
  const [cycle, setCycle] = useState(0);
  const [fontsTick, setFontsTick] = useState(0);
  const pulseEl = useRef<HTMLDivElement>(null);

  // размер области
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    const bump = () => setFontsTick((x) => x + 1);
    document.fonts?.addEventListener?.("loadingdone", bump);
    document.fonts?.ready.then(bump);
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", bump);
    };
  }, []);

  // время → строка; бит → смена цветов (тема red) и пульс
  useEffect(() => {
    let raf = 0;
    let last = -2;
    let lastCycle = performance.now();
    const beat = new BeatDetector();
    // Аудит C-13: вспышки всего экрана — не чаще 2 раз в секунду (WCAG 2.3.1
    // разрешает до 3), а при «уменьшить движение» цвета не чередуются вовсе.
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loop = () => {
      if (lyrics && previewText == null) {
        const i = findLineIndex(lyrics.lines, engine.time() - offset);
        if (i !== last) {
          last = i;
          setIdx(i);
        }
      }
      const p = beat.update(engine);
      const now = performance.now();
      if (theme.cycle && !calm && !engine.paused && now - lastCycle > 500 && (beat.hit || now - lastCycle > 1000)) {
        lastCycle = now;
        setCycle((c) => c + 1);
      }
      if (style.beatPulse && !calm && pulseEl.current) pulseEl.current.style.transform = `scale(${1 + p * 0.05})`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [lyrics, offset, previewText, theme.cycle, style.beatPulse]);

  // Пустая строка: после последней — финал, между куплетами — полоски в такт.
  // Текст прошлой строки при этом уходит вверх и гаснет (как в классическом виде).
  const { first, last } = useMemo(() => {
    const ls = lyrics?.lines ?? [];
    let f = -1;
    let l = -1;
    ls.forEach((x, i) => {
      if (x.text.trim()) {
        if (f < 0) f = i;
        l = i;
      }
    });
    return { first: f, last: l };
  }, [lyrics]);
  const emptyNow = previewText == null && !!lyrics && idx >= 0 && !lyrics.lines[idx].text.trim();
  const phase: "outro" | "break" | null = emptyNow && idx > first && first >= 0 ? (idx > last ? "outro" : "break") : null;
  let prevText = "";
  if (phase && lyrics) for (let i = idx; i >= 0 && !prevText; i--) prevText = lyrics.lines[i].text.trim();
  const rawText =
    previewText ??
    (phase ? prevText : lyrics && idx >= 0 ? lyrics.lines[idx].text.trim() || idleText : idleText);
  const upper = opts.textCase === "upper" || ((opts.textCase ?? "theme") === "theme" && !!theme.upper);
  const text = upper ? rawText.toLocaleUpperCase() : rawText.toLocaleLowerCase();
  const family = opts.fontFamily || theme.font;

  const padX = size.w * 0.06;
  const padY = size.h * 0.12;
  const areaW = Math.max(0, size.w * (1 - leftInset) - padX * 2);
  const areaH = Math.max(0, size.h - padY * 2);

  const layout = useMemo(
    () =>
      areaW > 0
        ? layoutBrat(text, {
            width: areaW,
            height: areaH,
            family,
            weight: theme.weight,
            lineHeight: theme.lineHeight,
            stretch: opts.stretch,
            layout: theme.layout,
            maxRows: theme.layout === "center" ? 4 : 6,
          })
        : null,
    // fontsTick — пересчёт после загрузки шрифтов
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, areaW, areaH, family, theme, opts.stretch, fontsTick],
  );

  const [bg, fg] = theme.cycle ? theme.cycle[cycle % theme.cycle.length] : [theme.bg, theme.color];
  const bgMode = opts.bgMode ?? (opts.bg ? "color" : "theme");
  const onMedia = bgMode === "media" && !!media;
  const background =
    bgMode === "cover" && coverColor ? coverColor : bgMode === "color" && opts.bg ? opts.bg : onMedia ? "transparent" : bg;
  // фон не из темы — цвет текста подбираем сам (чёрный/белый), если свой не задан
  const color = opts.color || (onMedia ? "#fff" : bgMode === "theme" ? fg : readableOn(background));
  const live = (opts.live ?? (!!theme.glow && style.visualizer)) && !!blobs?.length;
  const own = bgMode === "color" && !!opts.bg;
  const darkBg = onMedia || luminance(background) < 0.2;
  const blur = opts.blur * ((layout?.size ?? 100) / 100);

  const stageStyle = { background } as CSSProperties;
  const mediaShadow = onMedia ? "0 2px 18px rgba(0,0,0,0.45)" : undefined;
  const blockStyle = {
    left: `calc(${leftInset * 100}% + ${padX}px)`,
    width: areaW,
    top: padY,
    height: areaH,
  } as CSSProperties;

  return (
    <div ref={box} className={`${s.stage} ${className ?? ""}`} style={stageStyle}>
      {live ? (
        <div className={`${s.viz} ${darkBg || own ? "" : s.vizSoft}`}>
          <Visualizer colors={own ? [background] : blobs!} tone={own ? "own" : "dark"} intensity={0.8} />
        </div>
      ) : null}
      <div className={s.block} style={blockStyle}>
        <div ref={pulseEl} className={s.pulse}>
          {layout && (
            <div
              key={phase ? `leave|${text}` : `${idx}|${text}`}
              className={`${s.text} ${phase ? s.leaveUp : ""} ${theme.strike ? s.strike : ""} ${theme.glow ? s.glow : ""}`}
              style={{
                color,
                fontFamily: family,
                fontWeight: theme.weight,
                filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined,
                transform: `scaleX(${opts.stretch * (theme.mirror ? -1 : 1)})`,
                width: areaW / opts.stretch,
                lineHeight: layout.lineHeight,
                textShadow: mediaShadow,
              }}
            >
              {layout.rows.map((row, r) => (
                <div
                  key={r}
                  className={s.row}
                  style={{
                    fontSize: row.size,
                    justifyContent:
                      theme.layout === "justify" && row.words.length > 1
                        ? "space-between"
                        : "center",
                    gap: theme.layout === "justify" ? undefined : "0.24em",
                  }}
                >
                  {row.words.map((w, j) => (
                    <span key={j}>{w}</span>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        {phase && (
          <div className={s.extra} style={{ color }}>
            {phase === "outro" ? <Outro key={idleText} /> : <BeatBars />}
          </div>
        )}
      </div>
    </div>
  );
}
