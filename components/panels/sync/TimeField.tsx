"use client";
import { useState } from "react";
import { formatTime } from "@/lib/lyrics/lrc";
import s from "../panels.module.css";
import { parseTimeInput } from "./lines";

export function TimeField({ value, onChange }: { value: number; onChange: (t: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value >= 0 ? formatTime(value) : "--:--.--");
  return (
    <input
      className={`${s.timeInput} ${value < 0 ? s.unset : ""}`}
      value={shown}
      onFocus={() => setText(value >= 0 ? formatTime(value) : "")}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text != null) {
          const t = parseTimeInput(text);
          // Без изменений — не трогаем строку (иначе лишний шаг в «Отменить»).
          if (t != null && t >= 0 && Math.abs(t - value) > 0.0005) onChange(t);
        }
        setText(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}
