"use client";
import { createContext, useContext } from "react";
import f from "../forms.module.css";

/** Подпись поля — имя для ползунков и кнопок внутри него */
const FieldLabel = createContext<string | undefined>(undefined);
const useFieldLabel = () => useContext(FieldLabel);

/** Не <label>: нажатие на подпись «нажимало» первую кнопку внутри (переключало вид, выключало пульс). */
export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className={f.field} role="group" aria-label={label} title={hint}>
      <span>{label}</span>
      <span className={f.fieldControl}>
        <FieldLabel.Provider value={label}>{children}</FieldLabel.Provider>
      </span>
    </div>
  );
}

export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const p = ((value - min) / (max - min)) * 100;
  const label = useFieldLabel();
  return (
    <>
      <input
        type="range"
        className="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--p": `${p}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        aria-valuetext={format ? format(value) : undefined}
      />
      <span className={f.value}>{format ? format(value) : value}</span>
    </>
  );
}

export function Color({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const safe = /^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff";
  const label = useFieldLabel() ?? "Цвет";
  return (
    <>
      <input type="color" value={safe} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      <input className="input" aria-label={`${label} (код)`} style={{ height: 34, width: 100, fontSize: 12 }} value={value} onChange={(e) => onChange(e.target.value)} />
    </>
  );
}

export function Switch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const label = useFieldLabel();
  return <button type="button" aria-label={label} className={`switch ${value ? "on" : ""}`} onClick={() => onChange(!value)} aria-pressed={value} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map(([v, l]) => (
        <button type="button" key={v} className={value === v ? "on" : ""} aria-pressed={value === v} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Section({ children }: { children: React.ReactNode }) {
  return <div className={f.section}>{children}</div>;
}
