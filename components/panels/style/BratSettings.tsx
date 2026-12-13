"use client";
import type { BratOptions, LyricStyle, Track } from "@/lib/types";
import { resolveStyle } from "@/lib/defaults";
import { BRAT_THEMES } from "@/lib/brat/themes";
import { ContrastWarn, Field, Slider, Color, Switch, Seg, Section } from "../controls";
import { FontPicker } from "../FontPicker";
import { useTrackColor } from "../../hooks";
import { readableOn } from "@/lib/theme/color";

// ── brat: те же разделы, что у классического ─────────────────────

export function BratSettings({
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
      <Field label="Пульс в бит" hint="Текст чуть подпрыгивает на долях">
        <Switch value={eff.beatPulse} onChange={(beatPulse) => patch({ beatPulse })} />
      </Field>
    </>
  );
}
