"use client";
import { useMemo, useState } from "react";
import type { LyricStyle, PartStyle, Track } from "@/lib/types";
import { resolveStyle } from "@/lib/defaults";
import { splitWords } from "@/lib/lyrics/lrc";
import { useLibrary } from "@/store/library";
import { useLyrics } from "@/store/lyrics";
import { ContrastWarn, Field, Slider, Color, Switch, Seg, Section } from "../controls";
import { type Scope } from "../useStyleLayer";
import { FontPicker } from "../FontPicker";
import { useTrackColor } from "../../hooks";
import s from "../panels.module.css";
import { shade } from "@/lib/theme/color";

// ── расширенный режим ─────────────────────────────────────────────

export function Advanced({
  track,
  eff,
  patch,
  scope,
}: {
  track: Track;
  eff: ReturnType<typeof resolveStyle>;
  patch: (p: Partial<LyricStyle>) => void;
  scope: Scope;
}) {
  const lyrics = useLyrics((l) => (l.trackId === track.id ? l.lyrics : null));
  const [sel, setSel] = useState<{ line: number; word: number | null } | null>(null);
  const overrides = track.overrides ?? {};
  const lib = useLibrary.getState();

  const key = sel ? (sel.word == null ? String(sel.line) : `${sel.line}:${sel.word}`) : null;
  const current: PartStyle | undefined = sel ? (sel.word == null ? overrides.lines?.[key!] : overrides.words?.[key!]) : undefined;

  const setPart = (p: PartStyle | undefined) => {
    if (!sel || !key) return;
    const next = { lines: { ...(overrides.lines ?? {}) }, words: { ...(overrides.words ?? {}) } };
    const bucket = sel.word == null ? next.lines : next.words;
    if (p && Object.values(p).some((v) => v !== undefined)) bucket[key] = p;
    else delete bucket[key];
    lib.updateTrack(track.id, { overrides: next });
  };
  const patchPart = (p: Partial<PartStyle>) => setPart({ ...(current ?? {}), ...p });

  const lines = useMemo(() => lyrics?.lines ?? [], [lyrics]);
  const coverColor = useTrackColor(track);

  return (
    <>
      <Section>Цвет и глубина</Section>
      <Field label="Текущая строка">
        <Color value={eff.color} onChange={(color) => patch({ color })} />
      </Field>
      <ContrastWarn fg={eff.color} bg={eff.background === "color" ? eff.backgroundColor : shade(coverColor, 0.42)} />
      <Field label="Остальные строки">
        <Color value={eff.dimColor} onChange={(dimColor) => patch({ dimColor })} />
      </Field>
      <Field label="Яркость остальных">
        <Slider value={eff.dimOpacity} min={0.05} max={1} step={0.01} onChange={(dimOpacity) => patch({ dimOpacity })} format={(v) => `${Math.round(v * 100)}%`} />
      </Field>
      <Field label="Текущая крупнее">
        <Slider value={eff.activeScale} min={1} max={1.45} step={0.01} onChange={(activeScale) => patch({ activeScale })} format={(v) => `×${v.toFixed(2)}`} />
      </Field>
      <Field label="Размытие соседних">
        <Slider value={eff.inactiveBlur} min={0} max={4} step={0.1} onChange={(inactiveBlur) => patch({ inactiveBlur })} format={(v) => `${v}px`} />
      </Field>
      <Field label="Тень">
        <Slider value={eff.shadow} min={0} max={1} step={0.05} onChange={(shadow) => patch({ shadow })} format={(v) => `${Math.round(v * 100)}%`} />
      </Field>
      {eff.shadow > 0 && (
        <Field label="Цвет тени">
          <Color value={eff.shadowColor} onChange={(shadowColor) => patch({ shadowColor })} />
        </Field>
      )}
      <Field label="Обводка">
        <Slider value={eff.strokeWidth} min={0} max={4} step={0.25} onChange={(strokeWidth) => patch({ strokeWidth })} format={(v) => `${v}px`} />
      </Field>
      {eff.strokeWidth > 0 && (
        <Field label="Цвет обводки">
          <Color value={eff.strokeColor} onChange={(strokeColor) => patch({ strokeColor })} />
        </Field>
      )}

      <Section>Отдельные строки и слова</Section>
      {scope !== "track" && <div className="muted" style={{ fontSize: 12 }}>Стили строк и слов задаются только для конкретного трека.</div>}
      {!lines.length && <div className="muted" style={{ fontSize: 13 }}>У трека нет текста.</div>}
      {scope === "track" && lines.length > 0 && (
        <>
          <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>
            Нажмите на номер строки, чтобы выбрать строку целиком, или на слово. Помеченные снизу уже имеют свой стиль.
          </div>
          <div className={s.partList}>
            {lines.map((l, i) => {
              const ws = l.words?.map((w) => w.text) ?? splitWords(l.text);
              const lineOn = sel?.line === i && sel.word == null;
              return (
                <div key={i} className={`${s.partLine} ${lineOn ? s.on : ""} ${overrides.lines?.[i] ? s.styled : ""}`}>
                  <span className={s.partNum} onClick={() => setSel({ line: i, word: null })}>
                    {i + 1}
                  </span>
                  {ws.map((w, j) => (
                    <span
                      key={j}
                      className={`${s.partWord} ${sel?.line === i && sel.word === j ? s.on : ""} ${overrides.words?.[`${i}:${j}`] ? s.styled : ""}`}
                      onClick={() => setSel({ line: i, word: j })}
                    >
                      {w.trim() || "♪"}
                    </span>
                  ))}
                </div>
              );
            })}
          </div>
          {sel && lines[sel.line] && (
            <div style={{ marginTop: 10 }}>
              <div className="row" style={{ marginBottom: 4 }}>
                <b className="grow">{sel.word == null ? `Строка ${sel.line + 1}` : `Слово «${(lines[sel.line].words?.[sel.word]?.text ?? splitWords(lines[sel.line].text)[sel.word] ?? "").trim()}»`}</b>
                {current && (
                  <button className="btn small ghost" onClick={() => setPart(undefined)}>
                    Убрать стиль
                  </button>
                )}
              </div>
              <FontPicker value={current?.fontFamily ?? ""} onChange={(fontFamily) => patchPart({ fontFamily: fontFamily || undefined })} weight={current?.fontWeight ?? 700} italic={!!current?.italic} compact />
              <Field label="Цвет">
                <Color value={current?.color ?? eff.color} onChange={(color) => patchPart({ color })} />
              </Field>
              <Field label="Жирность">
                <Slider value={current?.fontWeight ?? eff.fontWeight} min={100} max={900} step={50} onChange={(fontWeight) => patchPart({ fontWeight })} />
              </Field>
              <Field label="Курсив">
                <Switch value={!!current?.italic} onChange={(italic) => patchPart({ italic })} />
              </Field>
              <Field label="Масштаб">
                <Slider value={current?.scale ?? 1} min={0.5} max={2} step={0.05} onChange={(scale) => patchPart({ scale })} format={(v) => `×${v.toFixed(2)}`} />
              </Field>
              <Field label="Между буквами">
                <Slider value={current?.letterSpacing ?? eff.letterSpacing} min={-0.08} max={0.4} step={0.005} onChange={(letterSpacing) => patchPart({ letterSpacing })} format={(v) => v.toFixed(3)} />
              </Field>
              <Field label="Регистр">
                <Seg
                  value={current?.textCase ?? "none"}
                  onChange={(textCase) => patchPart({ textCase })}
                  options={[
                    ["none", "Аа"],
                    ["uppercase", "АА"],
                    ["lowercase", "аа"],
                  ]}
                />
              </Field>
              <Field label="Обводка">
                <Slider value={current?.strokeWidth ?? 0} min={0} max={4} step={0.25} onChange={(strokeWidth) => patchPart({ strokeWidth })} format={(v) => `${v}px`} />
              </Field>
            </div>
          )}
        </>
      )}
    </>
  );
}
