"use client";
import { EQ_FREQS, EQ_PRESETS } from "@/lib/defaults";
import { useLibrary } from "@/store/library";
import s from "./equalizer.module.css";

/** Как называется готовая настройка с такими полосами */
export const eqPreset = (eq: number[]) => Object.entries(EQ_PRESETS).find(([, g]) => JSON.stringify(g) === JSON.stringify(eq))?.[0];

/** Готовые настройки и полосы эквалайзера: одни и те же в «Настройках» и во вкладке «Звук» */
export function Equalizer() {
  const eq = useLibrary((l) => l.data.settings.eq);
  const name = eqPreset(eq);
  const set = (next: number[]) =>
    useLibrary.getState().updateData((d) => {
      d.settings.eq = next;
    });
  return (
    <>
      <div className={s.presets}>
        {Object.entries(EQ_PRESETS).map(([n, gains]) => (
          <button key={n} className={`btn small ${n === name ? "primary" : ""}`} aria-pressed={n === name} onClick={() => set([...gains])}>
            {n}
          </button>
        ))}
      </div>
      <div className={s.eq}>
        {EQ_FREQS.map((f, i) => (
          <div key={f} className={s.band}>
            <span className={s.db}>
              {eq[i] > 0 ? "+" : ""}
              {eq[i]}
            </span>
            <input
              type="range"
              min={-12}
              max={12}
              step={1}
              value={eq[i]}
              className={s.vslider}
              aria-label={f >= 1000 ? `${f / 1000} кГц` : `${f} Гц`}
              aria-valuetext={`${eq[i]} дБ`}
              onChange={(e) => set(eq.map((g, j) => (j === i ? Number(e.target.value) : g)))}
            />
            <span className={s.freq}>{f >= 1000 ? `${f / 1000}k` : f}</span>
          </div>
        ))}
      </div>
    </>
  );
}
