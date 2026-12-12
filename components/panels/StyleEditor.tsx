"use client";
import { useEffect, useMemo, useState } from "react";
import type { BratOptions, BratTheme, LyricStyle, PartStyle, StylePreset, Track } from "@/lib/types";
import { primaryArtist, resolveStyle } from "@/lib/defaults";
import { BUILTIN_PRESETS, PRESET_GOOGLE_FONTS } from "@/lib/presets";
import { BRAT_ORDER, BRAT_THEMES } from "@/lib/brat/themes";
import { splitWords } from "@/lib/lyrics/lrc";
import { loadGoogleFont } from "@/lib/fonts";
import { sanitizeOverrides, sanitizeStyle } from "@/lib/meta";
import { useLibrary } from "@/store/library";
import { useLyrics } from "@/store/lyrics";
import { toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { Field, Slider, Color, Switch, Seg, Section } from "./controls";
import { FontPicker } from "./FontPicker";
import { useTrackColor, shade } from "../hooks";
import { contrast, readableOn, POOR_CONTRAST } from "@/lib/color";
import s from "./panels.module.css";

type Scope = "track" | "artist" | "all";

export function StyleEditor({ track }: { track: Track }) {
  const data = useLibrary((l) => l.data);
  const [scope, setScope] = useState<Scope>("track");
  const [mode, setMode] = useState<"basic" | "advanced">("basic");
  const eff = resolveStyle(track, data);
  const artistKey = primaryArtist(track.artist);
  const lib = useLibrary.getState();

  useEffect(() => {
    PRESET_GOOGLE_FONTS.forEach(loadGoogleFont);
  }, []);

  const layer: LyricStyle =
    (scope === "track" ? track.style : scope === "artist" ? data.artistStyles[artistKey] : data.settings.defaultStyle) ?? {};

  const writeLayer = (next: LyricStyle | undefined) => {
    if (scope === "track") lib.setTrackStyle(track.id, next);
    else
      lib.updateData((d) => {
        if (scope === "artist") {
          if (next) d.artistStyles[artistKey] = next;
          else delete d.artistStyles[artistKey];
        } else d.settings.defaultStyle = next ?? {};
      });
  };
  const patch = (p: Partial<LyricStyle>) => writeLayer({ ...layer, ...p });
  const patchBrat = (p: Partial<BratOptions>) => patch({ brat: { ...eff.brat, ...layer.brat, ...p } });

  const applyPreset = (st: LyricStyle) => {
    writeLayer({ ...st });
    toast("Стиль применён");
  };

  const savePreset = () => {
    const name = prompt("Название стиля", `Мой стиль ${data.presets.length + 1}`);
    if (!name) return;
    const p: StylePreset = { id: crypto.randomUUID(), name, style: { ...layer } };
    lib.updateData((d) => {
      d.presets.push(p);
    });
    toast("Стиль сохранён");
  };

  const exportStyle = () => {
    const blob = new Blob([JSON.stringify({ msc: "style", style: layer, overrides: scope === "track" ? track.overrides : undefined }, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `стиль — ${track.title}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const importStyle = async (file?: File) => {
    if (!file) return;
    try {
      // чужой файл: берём только известные поля с допустимыми значениями
      const json = JSON.parse(await file.text());
      const style = sanitizeStyle(json?.style);
      if (!style) throw new Error();
      writeLayer(style);
      const overrides = sanitizeOverrides(json.overrides);
      if (scope === "track" && overrides) void lib.updateTrack(track.id, { overrides });
      toast("Стиль загружен");
    } catch {
      toast("Это не файл стиля");
    }
  };

  const scopeHint =
    scope === "track"
      ? "Только этот трек."
      : scope === "artist"
        ? `Все треки «${track.artist.split(",")[0]}», у которых нет своего стиля.`
        : "Все треки, у которых нет своего стиля и стиля исполнителя.";

  return (
    <>
      <div className={s.block}>
        <Seg<Scope>
          value={scope}
          onChange={setScope}
          options={[
            ["track", "Этот трек"],
            ["artist", "Исполнитель"],
            ["all", "Для всех"],
          ]}
        />
        <div className="muted" style={{ fontSize: 12 }}>{scopeHint}</div>
        <Seg
          value={mode}
          onChange={setMode}
          options={[
            ["basic", "Обычный"],
            ["advanced", "Расширенный"],
          ]}
        />
      </div>

      {mode === "basic" ? (
        <Basic track={track} eff={eff} layer={layer} patch={patch} patchBrat={patchBrat} applyPreset={applyPreset} savePreset={savePreset} />
      ) : (
        <Advanced track={track} eff={eff} patch={patch} scope={scope} />
      )}

      <Section>Файл стиля</Section>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn small" onClick={exportStyle}>
          <Icon name="download" size={14} /> Экспорт
        </button>
        <label className="btn small">
          <Icon name="upload" size={14} /> Импорт
          <input type="file" accept="application/json,.json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void importStyle(f);
            }} />
        </label>
        <button
          className="btn small ghost danger"
          onClick={() => {
            writeLayer(undefined);
            // режим подсветки хранится в треке, а не в стиле — сбрасываем его отдельно (по умолчанию по строкам)
            if (track.lyricsMode === "word") useLibrary.getState().updateTrack(track.id, { lyricsMode: "line" });
            toast("Стиль сброшен");
          }}
        >
          Сбросить
        </button>
      </div>
    </>
  );
}

// ── обычный режим ──────────────────────────────────────────────────

function Basic({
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
  const isPreset = (st: LyricStyle) => JSON.stringify(st) === JSON.stringify(layer);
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
                onClick={() => patch({ display: "brat", brat: { ...eff.brat, theme: t as BratTheme } })}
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
      <SpeedFields eff={eff} patch={patch} />
      <Field label="Пульс в бит" hint="Экспериментально: текущая строка чуть подпрыгивает на долях — ловит и бас, и мелодию">
        <Switch value={eff.beatPulse} onChange={(beatPulse) => patch({ beatPulse })} />
        <span className="muted" style={{ fontSize: 11 }}>эксперимент</span>
      </Field>

      <Section>Фон</Section>
      <Field label="Фон экрана">
        <Seg
          value={eff.background}
          onChange={(background) => patch({ background })}
          options={[
            ["cover", "Цвет обложки"],
            ["color", "Свой цвет"],
          ]}
        />
      </Field>
      {eff.background === "color" && (
        <Field label="Цвет фона">
          <Color value={eff.backgroundColor} onChange={(backgroundColor) => patch({ backgroundColor })} />
        </Field>
      )}
      {eff.background === "color" && <ContrastWarn fg={eff.color} bg={eff.backgroundColor} />}
      <Field label="Живой фон" hint="Цветные пятна из цветов обложки, которые дышат под музыку (когда нет своего фона)">
        <Switch value={eff.visualizer} onChange={(visualizer) => patch({ visualizer })} />
      </Field>
        </>
      )}
    </>
  );
}

// ── предупреждение о плохом контрасте ─────────────────────────────

/** Свой цвет текста почти сливается с фоном — подсказываем. Крестик прячет до смены цветов. */
function ContrastWarn({ fg, bg }: { fg: string; bg: string }) {
  const key = `${fg}|${bg}`.toLowerCase();
  const [hidden, setHidden] = useState<string | null>(null);
  if (hidden === key || contrast(fg, bg) >= POOR_CONTRAST) return null;
  return (
    <div className={s.warn} role="status">
      <span>На этом фоне текст будет плохо читаться — попробуйте {readableOn(bg) === "#000000" ? "тёмный" : "светлый"} цвет текста или другой фон.</span>
      <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => setHidden(key)} title="Скрыть">
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

// ── скорость воспроизведения ──────────────────────────────────────

const SPEEDS = ["0.75", "1", "1.25", "1.5", "2"] as const;

function SpeedFields({ eff, patch }: { eff: ReturnType<typeof resolveStyle>; patch: (p: Partial<LyricStyle>) => void }) {
  return (
    <>
      <Field label="Скорость" hint="Ускоряет или замедляет музыку — текст идёт по времени трека и остаётся в синхроне">
        <Seg
          value={String(eff.speed)}
          onChange={(v) => patch({ speed: Number(v) })}
          options={SPEEDS.map((v) => [v, `×${v.replace(".", ",")}`] as [string, string])}
        />
      </Field>
      <Field label="Точно">
        <Slider value={eff.speed} min={0.5} max={2} step={0.05} onChange={(speed) => patch({ speed })} format={(v) => `×${v.toFixed(2).replace(".", ",")}`} />
      </Field>
      {eff.speed !== 1 && (
        <Field label="Сохранять тон" hint="Выкл — как speed up: голос выше. Вкл — тот же тон, только быстрее или медленнее">
          <Switch value={eff.keepPitch} onChange={(keepPitch) => patch({ keepPitch })} />
        </Field>
      )}
    </>
  );
}

// ── brat: те же разделы, что у классического ─────────────────────

function BratSettings({
  track,
  eff,
  patch,
  patchBrat,
}: {
  track: Track;
  eff: ReturnType<typeof resolveStyle>;
  patch: (p: Partial<LyricStyle>) => void;
  patchBrat: (p: Partial<BratOptions>) => void;
}) {
  const o = eff.brat;
  const th = BRAT_THEMES[o.theme] ?? BRAT_THEMES.green;
  const bgMode = o.bgMode ?? (o.bg ? "color" : "theme");
  const bgOptions: [NonNullable<BratOptions["bgMode"]>, string][] = [
    ["theme", "Тема"],
    ["cover", "Обложка"],
    ["color", "Свой цвет"],
  ];
  if (track.background) bgOptions.push(["media", "Фон трека"]);
  const coverColor = useTrackColor(track);
  // какой фон сейчас под текстом (у мигающих тем и фона-картинки — неизвестно)
  const bgNow = bgMode === "cover" ? coverColor : bgMode === "color" ? (o.bg ?? th.bg) : bgMode === "theme" && !th.cycle ? th.bg : null;
  const autoColor = bgMode === "theme" ? th.color : bgMode === "media" ? "#ffffff" : bgNow ? readableOn(bgNow) : th.color;

  return (
    <>
      <Section>Шрифт</Section>
      <FontPicker value={o.fontFamily ?? ""} onChange={(fontFamily) => patchBrat({ fontFamily })} weight={th.weight} italic={false} />
      {o.fontFamily && (
        <button className="btn small ghost" onClick={() => patchBrat({ fontFamily: undefined })}>
          Шрифт темы
        </button>
      )}
      <Field label="Регистр">
        <Seg
          value={o.textCase ?? "theme"}
          onChange={(textCase) => patchBrat({ textCase })}
          options={[
            ["theme", "Как в теме"],
            ["upper", "АА"],
            ["lower", "аа"],
          ]}
        />
      </Field>
      <Field label="Растяжение">
        <Slider value={o.stretch} min={0.6} max={1.6} step={0.01} onChange={(stretch) => patchBrat({ stretch })} format={(v) => `×${v.toFixed(2)}`} />
      </Field>
      <Field label="Размытие">
        <Slider value={o.blur} min={0} max={5} step={0.1} onChange={(blur) => patchBrat({ blur })} format={(v) => `${v}`} />
      </Field>

      <Section>Цвет текста</Section>
      <Field label="Цвет" hint="«Авто» — цвет темы, а на обложке и своём фоне — чёрный или белый, что лучше читается">
        <Color value={o.color ?? autoColor} onChange={(color) => patchBrat({ color })} />
        {o.color && (
          <button className="btn small ghost" onClick={() => patchBrat({ color: undefined })}>
            Авто
          </button>
        )}
      </Field>
      {o.color && bgNow && <ContrastWarn fg={o.color} bg={bgNow} />}

      <Section>Движение</Section>
      <SpeedFields eff={eff} patch={patch} />
      <Field label="Пульс в бит" hint="Текст чуть подпрыгивает на долях">
        <Switch value={eff.beatPulse} onChange={(beatPulse) => patch({ beatPulse })} />
      </Field>

      <Section>Фон</Section>
      <Field label="Фон экрана">
        <Seg value={bgMode} onChange={(m) => patchBrat({ bgMode: m, bg: m === "color" ? (o.bg ?? th.bg) : o.bg })} options={bgOptions} />
      </Field>
      {bgMode === "color" && (
        <Field label="Цвет фона">
          <Color value={o.bg ?? th.bg} onChange={(bg) => patchBrat({ bg })} />
        </Field>
      )}
      {o.color && bgNow && bgMode !== "theme" && <ContrastWarn fg={o.color} bg={bgNow} />}
      {bgMode === "media" && !track.background && (
        <div className="muted" style={{ fontSize: 12 }}>У трека нет своего фона — добавьте его в «Текст → Фон трека».</div>
      )}
      <Field label="Живой фон" hint="Цветные пятна из цветов обложки, которые дышат под музыку">
        <Switch value={o.live ?? (!!th.glow && eff.visualizer)} onChange={(live) => patchBrat({ live })} />
      </Field>
    </>
  );
}

// ── расширенный режим ─────────────────────────────────────────────

function Advanced({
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
