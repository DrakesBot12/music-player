"use client";
import { useState } from "react";
import type { BratOptions, BratTheme, LyricStyle, StylePreset, Track } from "@/lib/types";
import { resolveStyle, splitStyle } from "@/lib/defaults";
import { BUILTIN_PRESETS } from "@/lib/lyrics/presets";
import { BRAT_ORDER, BRAT_THEMES } from "@/lib/brat/themes";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";
import { ContrastWarn, Field, Slider, Color, Switch, Seg, Section } from "../controls";
import { FontPicker } from "../FontPicker";
import { useTrackColor } from "../../hooks";
import s from "../panels.module.css";
import { BratSettings } from "./BratSettings";
import { shade } from "@/lib/theme/color";

// ── обычный режим ──────────────────────────────────────────────────

export function Basic({
  track,
  eff,
  layer,
  patch,
  patchBrat,
  applyPreset,
  savePreset,
}: {
  track: Track;
  eff: ReturnType<typeof resolveStyle>;
  layer: LyricStyle;
  patch: (p: Partial<LyricStyle>) => void;
  patchBrat: (p: Partial<BratOptions>) => void;
  applyPreset: (s: LyricStyle) => void;
  savePreset: () => void;
}) {
  const presets = useLibrary((l) => l.data.presets);
  const lib = useLibrary.getState();
  const [toDelete, setToDelete] = useState<StylePreset | null>(null);
  const key = (st: LyricStyle) => {
    const text = splitStyle(st).text;
    return JSON.stringify(Object.entries(text).filter(([k]) => k !== "display").sort(([a], [b]) => (a < b ? -1 : 1)));
  };
  const now = key(layer);
  const isPreset = (st: LyricStyle) => key(st) === now;
  const brat = eff.display === "brat";
  const wordMode = track.lyricsMode === "word";
  const coverColor = useTrackColor(track);
  // «Контур» (полый текст): видимый цвет — это цвет обводки
  const hollow = eff.strokeWidth > 0 && (eff.color === "transparent" || /^#[0-9a-f]{6}00$/i.test(eff.color));
  const textColor = hollow ? eff.strokeColor : eff.color;
  const bgNow = eff.background === "color" ? eff.backgroundColor : shade(coverColor, 0.42);
  // свои стили показываем там, к какому виду они относятся
  const mine = presets
    .map((p) => ({ p, r: resolveStyle(null, { artistStyles: {}, settings: { defaultStyle: p.style } as never }) }))
    .filter(({ r }) => (r.display === "brat") === brat);

  return (
    <>
      <Section>Показ текста</Section>
      <Field label="Вид">
        <Seg
          value={eff.display}
          onChange={(v) => patch({ display: v })}
          options={[
            ["lyrics", "Классический"],
            ["brat", "brat"],
          ]}
        />
      </Field>

      <Section>Стили</Section>
      <div className={brat ? s.themeGrid : s.presetGrid}>
        {!brat &&
          BUILTIN_PRESETS.filter((p) => p.style.display !== "brat").map((p) => (
            <button
              key={p.id}
              className={`${s.preset} ${isPreset(p.style) ? s.on : ""}`}
              style={{
                background: p.preview.bg,
                color: p.preview.color,
                fontFamily: p.preview.font,
                fontWeight: p.preview.weight,
                fontStyle: p.preview.italic ? "italic" : undefined,
                textTransform: p.preview.upper ? "uppercase" : undefined,
                WebkitTextStroke: p.id === "outline" ? "1px #fff" : undefined,
              }}
              onClick={() => applyPreset(p.style)}
            >
              <span style={{ color: p.id === "outline" ? "transparent" : undefined }}>{p.name}</span>
            </button>
          ))}
        {brat &&
          BRAT_ORDER.map((t) => {
            const th = BRAT_THEMES[t];
            return (
              <button
                key={t}
                className={`${s.themeBtn} ${eff.brat.theme === t ? s.on : ""}`}
                style={{
                  background: th.bg,
                  color: th.color,
                  fontFamily: th.font,
                  fontWeight: th.weight,
                  textTransform: th.upper ? "uppercase" : undefined,
                }}
                onClick={() => patch({ display: "brat", brat: { ...layer.brat, theme: t as BratTheme } as BratOptions })}
                title={th.name}
              >
                <span
                  style={{
                    filter: "blur(0.6px)",
                    transform: th.mirror ? "scaleX(-1)" : undefined,
                    textDecoration: th.strike ? "line-through" : undefined,
                    textShadow: th.glow ? `0 0 6px ${th.color}` : undefined,
                    display: "inline-block",
                  }}
                >
                  {th.name}
                </span>
              </button>
            );
          })}
        {mine.map(({ p, r }) => (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            className={`${brat ? s.themeBtn : s.preset} ${isPreset(p.style) ? s.on : ""}`}
            style={{
              background: r.display === "brat" ? r.brat.bg ?? (BRAT_THEMES[r.brat.theme] ?? BRAT_THEMES.green).bg : r.background === "color" ? r.backgroundColor : "#2a2a30",
              color: r.display === "brat" ? r.brat.color ?? (BRAT_THEMES[r.brat.theme] ?? BRAT_THEMES.green).color : r.color,
              fontFamily: r.fontFamily,
              fontWeight: r.fontWeight,
              fontStyle: r.italic ? "italic" : undefined,
              cursor: "pointer",
              position: "relative",
            }}
            onClick={() => applyPreset(p.style)}
          >
            <span className="ellipsis" style={{ maxWidth: "90%" }}>{p.name}</span>
            <button
              className={`icon-btn ${s.presetDel}`}
              style={{ width: 22, height: 22 }}
              title="Удалить стиль"
              onClick={(e) => {
                e.stopPropagation();
                setToDelete(p);
              }}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
        ))}
        <button className={brat ? s.themeBtn : s.preset} style={{ background: "var(--bg-2)", color: "var(--text-2)", fontSize: 13 }} onClick={savePreset}>
          <span>
            <Icon name="plus" size={16} />
            <br />
            Сохранить текущий
          </span>
        </button>
      </div>

      {toDelete && (
        <Modal title="Удалить стиль?" onClose={() => setToDelete(null)}>
          <p style={{ marginTop: 0 }}>
            Стиль «{toDelete.name}» исчезнет из списка. Треки, к которым он уже применён, своё оформление сохранят.
          </p>
          <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
            <button className="btn ghost" onClick={() => setToDelete(null)}>
              Отмена
            </button>
            <button
              className="btn danger"
              onClick={() => {
                const id = toDelete.id;
                lib.updateData((d) => {
                  d.presets = d.presets.filter((x) => x.id !== id);
                });
                setToDelete(null);
                toast("Стиль удалён");
              }}
            >
              Удалить
            </button>
          </div>
        </Modal>
      )}

      {brat && <BratSettings track={track} eff={eff} patch={patch} patchBrat={patchBrat} />}

      {!brat && (
        <>
      <Section>Шрифт</Section>
      <FontPicker value={eff.fontFamily} onChange={(fontFamily) => patch({ fontFamily })} weight={eff.fontWeight} italic={eff.italic} />
      <Field label="Жирность">
        <Slider value={eff.fontWeight} min={100} max={900} step={50} onChange={(fontWeight) => patch({ fontWeight })} />
      </Field>
      <Field label="Курсив">
        <Switch value={eff.italic} onChange={(italic) => patch({ italic })} />
      </Field>
      <Field label="Размер">
        <Slider value={eff.fontSize} min={18} max={140} onChange={(fontSize) => patch({ fontSize })} format={(v) => `${v}`} />
      </Field>
      <Field label="Между буквами">
        <Slider value={eff.letterSpacing} min={-0.08} max={0.3} step={0.005} onChange={(letterSpacing) => patch({ letterSpacing })} format={(v) => v.toFixed(3)} />
      </Field>
      <Field label="Между строками">
        <Slider value={eff.lineHeight} min={0.85} max={1.9} step={0.01} onChange={(lineHeight) => patch({ lineHeight })} format={(v) => v.toFixed(2)} />
      </Field>
      <Field label="Регистр">
        <Seg
          value={eff.textCase}
          onChange={(textCase) => patch({ textCase })}
          options={[
            ["none", "Аа"],
            ["uppercase", "АА"],
            ["lowercase", "аа"],
            ["capitalize", "Аа Аа"],
          ]}
        />
      </Field>
      <Field label="Выравнивание">
        <Seg
          value={eff.align}
          onChange={(align) => patch({ align })}
          options={[
            ["left", "Слева"],
            ["center", "По центру"],
            ["right", "Справа"],
          ]}
        />
      </Field>

      <Section>Цвет текста</Section>
      <Field label="Цвет" hint="Все строки сразу. Отдельно текущую и остальные — в «Расширенном»">
        <Color value={textColor} onChange={(c) => patch(hollow ? { strokeColor: c, dimColor: c } : { color: c, dimColor: c })} />
      </Field>
      <ContrastWarn fg={textColor} bg={bgNow} />

      <Section>Движение</Section>
      <Field label="Смена строки">
        <Seg
          value={eff.transition}
          onChange={(transition) => patch({ transition })}
          options={[
            ["scale", "Увеличение"],
            ["fade", "Затухание"],
            ["slide", "Пружина"],
          ]}
        />
      </Field>
      <Field label="Скорость">
        <Slider value={eff.transitionMs} min={200} max={1200} step={20} onChange={(transitionMs) => patch({ transitionMs })} format={(v) => `${v} мс`} />
      </Field>
      <Field label="Подсветка" hint="По словам — нужны тайминги слов (их можно расставить в «Синхронизации»); без них слова распределяются по строке примерно. Задаётся для этого трека.">
        <Seg
          value={wordMode ? "word" : "line"}
          onChange={(v) => useLibrary.getState().updateTrack(track.id, { lyricsMode: v })}
          options={[
            ["line", "По строкам"],
            ["word", "По словам"],
          ]}
        />
      </Field>
      {wordMode && (
        <Field label="Подсветка слов">
          <Seg
            value={eff.karaoke}
            onChange={(karaoke) => patch({ karaoke })}
            options={[
              ["sweep", "Заливка"],
              ["current", "Только текущее"],
            ]}
          />
        </Field>
      )}
      <Field label="Пульс в бит" hint="Экспериментально: текущая строка чуть подпрыгивает на долях — ловит и бас, и мелодию">
        <Switch value={eff.beatPulse} onChange={(beatPulse) => patch({ beatPulse })} />
        <span className="muted" style={{ fontSize: 11 }}>эксперимент</span>
      </Field>
        </>
      )}
    </>
  );
}
