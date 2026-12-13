"use client";
import { useState } from "react";
import type { LyricStyle, Track } from "@/lib/types";
import { FX } from "@/lib/audio/fx";
import { DEFAULT_SETTINGS, primaryArtist, resolveStyle } from "@/lib/defaults";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { eqPreset, Equalizer } from "../settings/Equalizer";
import { Field, PanelReset, Section, Seg, Slider, Switch } from "./controls";
import s from "./panels.module.css";

type Sound = Pick<LyricStyle, "fx" | "fxLevel" | "speed" | "keepPitch">;
const KEYS = ["fx", "fxLevel", "speed", "keepPitch"] as const;
const SPEEDS = ["0.75", "1", "1.25", "1.5", "2"] as const;

/** Всё сразу одной кнопкой: скорость, тон и эффект */
const READY: { name: string; hint: string; sound: Required<Sound> }[] = [
  { name: "Slowed + reverb", hint: "Медленнее, ниже и с эхом", sound: { speed: 0.85, keepPitch: false, fx: "hall", fxLevel: 0.6 } },
  { name: "Nightcore", hint: "Быстрее и выше", sound: { speed: 1.25, keepPitch: false, fx: "off", fxLevel: 0.6 } },
];

const hasSound = (st?: LyricStyle) => !!st && KEYS.some((k) => st[k] !== undefined);
const strip = (st?: LyricStyle): LyricStyle | undefined => {
  if (!st) return undefined;
  const next = { ...st };
  for (const k of KEYS) delete next[k];
  return Object.keys(next).length ? next : undefined;
};

export function SoundPanel({ track }: { track: Track }) {
  const data = useLibrary((l) => l.data);
  const lib = useLibrary.getState();
  const artist = primaryArtist(track.artist);
  // действует общая настройка — её и открываем
  const [scope, setScope] = useState<"track" | "all">(() =>
    hasSound(data.settings.defaultStyle) && !hasSound(track.style) && !hasSound(data.artistStyles[artist]) ? "all" : "track",
  );
  const eff = resolveStyle(track, data);
  const own = scope === "track" ? hasSound(track.style) : hasSound(data.settings.defaultStyle);

  /** Записать звук треку или всем. «Для всех» снимает своё у этого трека — иначе его было бы не слышно */
  const write = (p: Sound | null) => {
    if (scope === "track") {
      lib.setTrackStyle(track.id, p ? { ...track.style, ...p } : strip(track.style));
      return;
    }
    const now: Sound = { fx: eff.fx, fxLevel: eff.fxLevel, speed: eff.speed, keepPitch: eff.keepPitch };
    if (hasSound(track.style)) lib.setTrackStyle(track.id, strip(track.style));
    lib.updateData((d) => {
      const rest = strip(d.artistStyles[artist]);
      if (rest) d.artistStyles[artist] = rest;
      else delete d.artistStyles[artist];
      d.settings.defaultStyle = { ...strip(d.settings.defaultStyle), ...(p ? { ...now, ...p } : {}) };
    });
  };
  const isOn = (x: Required<Sound>) => x.speed === eff.speed && x.keepPitch === eff.keepPitch && x.fx === eff.fx && (x.fx === "off" || x.fxLevel === eff.fxLevel);
  const plain = eff.fx === "off" && eff.speed === 1;
  const { eq, eqEnabled } = data.settings;
  const eqTouched = eqEnabled || eq.some((x) => x !== 0);
  const reset = () => {
    write(null);
    // эквалайзер общий, поэтому из «Этого трека» его не трогаем
    if (scope === "all")
      lib.updateData((d) => {
        d.settings.eq = [...DEFAULT_SETTINGS.eq];
        d.settings.eqEnabled = false;
      });
    toast(scope === "track" ? "Звук трека сброшен" : "Общий звук и эквалайзер сброшены");
  };

  return (
    <>
      <PanelReset
        onClick={reset}
        off={!own && !(scope === "all" && eqTouched)}
        title={scope === "track" ? "Вернуть обычный звук этому треку. Эквалайзер общий, он останется" : "Вернуть обычный звук всем и выключить эквалайзер"}
      />
      <div className={s.block}>
        <Seg
          value={scope}
          onChange={setScope}
          options={[
            ["track", "Этот трек"],
            ["all", "Для всех"],
          ]}
        />
        <div className="muted" style={{ fontSize: 12 }}>
          {scope === "track"
            ? own || plain
              ? "Лира запомнит звук этого трека."
              : "Сейчас действует общая настройка. Измените здесь, и у трека будет своя."
            : "Все треки, у которых не выбрано своё."}
        </div>
      </div>

      <Section>Обработка</Section>
      <div className={s.fxGrid} role="group" aria-label="Обработка звука">
        {FX.map((x) => {
          // «Обычный» — как записано: и без обработки, и с обычной скоростью (после Nightcore и Slowed)
          const on = x.id === "off" ? plain : eff.fx === x.id;
          return (
            <button key={x.id} className={`${s.fx} ${on ? s.on : ""}`} aria-pressed={on} onClick={() => write(x.id === "off" ? { fx: "off", speed: 1 } : { fx: x.id })}>
              <b>{x.name}</b>
              <small>{x.hint}</small>
            </button>
          );
        })}
      </div>
      {eff.fx !== "off" && (
        <Field label="Сила">
          <Slider value={eff.fxLevel} min={0.05} max={1} step={0.05} onChange={(fxLevel) => write({ fxLevel })} format={(v) => `${Math.round(v * 100)}%`} />
        </Field>
      )}

      <Section>Скорость</Section>
      <div className={s.fxGrid} style={{ marginBottom: 10 }}>
        {READY.map((r) => (
          <button key={r.name} className={`${s.fx} ${isOn(r.sound) ? s.on : ""}`} aria-pressed={isOn(r.sound)} onClick={() => write(isOn(r.sound) ? { speed: 1, fx: "off" } : r.sound)}>
            <b>{r.name}</b>
            <small>{r.hint}</small>
          </button>
        ))}
      </div>
      <Field label="Скорость" hint="Ускоряет или замедляет музыку — текст идёт по времени трека и остаётся в синхроне">
        <Seg
          value={String(eff.speed)}
          onChange={(v) => write({ speed: Number(v) })}
          options={SPEEDS.map((v) => [v, `×${v.replace(".", ",")}`] as [string, string])}
        />
      </Field>
      <Field label="Точно">
        <Slider value={eff.speed} min={0.5} max={2} step={0.05} onChange={(speed) => write({ speed })} format={(v) => `×${v.toFixed(2).replace(".", ",")}`} />
      </Field>
      {eff.speed !== 1 && (
        <Field label="Сохранять тон" hint="Выкл — голос выше или ниже вместе со скоростью. Вкл — тот же тон, только быстрее или медленнее">
          <Switch value={eff.keepPitch} onChange={(keepPitch) => write({ keepPitch })} />
        </Field>
      )}

      <Section>Эквалайзер</Section>
      <Field label="Включён">
        <Switch
          value={eqEnabled}
          onChange={(v) =>
            lib.updateData((d) => {
              d.settings.eqEnabled = v;
            })
          }
        />
        <span className="muted" style={{ fontSize: 12 }}>{eqEnabled ? `${eqPreset(eq) ?? "Свой"} · для всех треков` : "Для всех треков"}</span>
      </Field>
      {eqEnabled && (
        <div style={{ marginTop: 10 }}>
          <Equalizer />
        </div>
      )}
    </>
  );
}
