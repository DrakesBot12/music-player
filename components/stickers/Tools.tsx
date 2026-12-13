"use client";
// Нижняя часть редактора наклеек: что добавить, чем рисовать, каким цветом.
import { useMemo } from "react";
import { findEmoji, MAX_TEXT, SHAPES, type Shape, type Sticker } from "@/lib/stickers";
import { Field, Seg, Slider } from "../panels/controls";
import { Icon } from "../ui/Icon";
import { SHAPE_COLOR, StickerArt } from "./Stickers";
import s from "./stickerEditor.module.css";
import { any, type Brush, COLORS, EMOJI, HEX, NAMES, seed, spot, textSize, uid } from "./kit";

export type Tab = "shapes" | "emoji" | "text" | "draw";
type Place = ReturnType<typeof spot>;

export function Shapes({ own, place, add, addImages }: { own: string[]; place: () => Place; add: (x: Sticker[]) => void; addImages: (files: FileList | null) => void }) {
  const addShape = (shape: Shape) => {
    const tone = shape === "blot" ? (any(own) ?? SHAPE_COLOR.blot) : SHAPE_COLOR[shape];
    add([{ ...place(), kind: "shape", shape, color: tone, seed: seed() }]);
  };
  return (
    <div className={s.shapes}>
      <label className={s.own} title="Своя картинка PNG или JPG">
        <Icon name="image" size={22} />
        <span>Своя</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          onChange={(e) => {
            addImages(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {SHAPES.map((x) => (
        <button key={x} className={s.shape} onClick={() => addShape(x)} title={NAMES[x]} aria-label={NAMES[x]}>
          <svg viewBox={x === "tape" ? "-105 -105 210 210" : x === "blot" ? "-75 -75 150 150" : "-60 -60 120 120"}>
            <StickerArt item={{ id: x, kind: "shape", shape: x, color: x === "blot" ? (own[0] ?? SHAPE_COLOR.blot) : SHAPE_COLOR[x], seed: 7, x: 0, y: 0, scale: 1, turn: 0, wide: 1, tall: 1 }} />
          </svg>
        </button>
      ))}
    </div>
  );
}

export function Emojis({ place, add }: { place: () => Place; add: (x: Sticker[]) => void }) {
  const addEmoji = (list: string[]) => list.length && add(list.map((x) => ({ ...place(), kind: "emoji", text: x })));
  return (
    <div className={s.emojis}>
      {/* ввели или вставили любой — он сразу на кассете */}
      <input className="input" placeholder="Вставьте любой" aria-label="Свой эмодзи" value="" onChange={(e) => addEmoji(findEmoji(e.target.value).slice(0, 10))} />
      {EMOJI.map((x) => (
        <button key={x} className={s.emoji} onClick={() => addEmoji([x])} aria-label={`Эмодзи ${x}`}>
          {x}
        </button>
      ))}
    </div>
  );
}

/** text — что набрали для новой надписи; chosen — выбранная надпись: её правят прямо в поле; letter — ширина буквы в долях кассеты */
export function Texts({
  text,
  setText,
  chosen,
  own,
  color,
  letter,
  place,
  add,
  change,
  unselect,
}: {
  text: string;
  setText: (v: string) => void;
  chosen: Extract<Sticker, { kind: "text" }> | null;
  own: string[];
  color: string;
  letter: number;
  place: () => Place;
  add: (x: Sticker[]) => void;
  change: (p: Partial<Sticker>) => void;
  unselect: () => void;
}) {
  const addText = () => {
    const t = text.trim();
    if (!t) return;
    add([{ ...place(), kind: "text", text: t, color, ...textSize(t), turn: -3 }]);
    setText("");
  };
  const addLetters = () => {
    const list = [...text.trim().toUpperCase()].slice(0, 24);
    if (!list.length) return;
    const step = Math.min(letter, 0.86 / list.length);
    const tones = [...own, "#ffffff", "#f1e9d8", "#15151a", "#ffcc00"];
    const scale = Math.min(1, step / letter);
    add(
      list
        .map((ch, i) => ({
          id: uid(),
          kind: "letter" as const,
          text: ch,
          color: any(tones)!,
          seed: seed(),
          x: 0.5 + (i - (list.length - 1) / 2) * step,
          y: 0.5 + (Math.random() - 0.5) * 0.03,
          scale,
          wide: 1,
          tall: 1,
          turn: Math.round(Math.random() * 16 - 8),
        }))
        .filter((x) => x.text.trim()),
    );
    setText("");
  };
  const write = (next: string) => {
    if (!chosen) return setText(next);
    // пустой выбранная надпись не бывает
    if (next.trim()) change({ text: next, ...textSize(next) });
  };
  return (
    <form
      className={s.write}
      onSubmit={(e) => {
        e.preventDefault();
        if (!chosen) addText();
      }}
    >
      <input className="input" maxLength={MAX_TEXT} placeholder="Что написать" aria-label="Надпись" value={chosen ? chosen.text : text} onChange={(e) => write(e.target.value)} />
      {chosen ? (
        <button type="button" className="btn" onClick={unselect}>
          Новая
        </button>
      ) : (
        <>
          <button className="btn" disabled={!text.trim()}>
            От руки
          </button>
          <button type="button" className="btn" disabled={!text.trim()} onClick={addLetters}>
            Буквами
          </button>
        </>
      )}
    </form>
  );
}

export function Brushes({ brush, setBrush, width, setWidth }: { brush: Brush; setBrush: (b: Brush) => void; width: number; setWidth: (v: number) => void }) {
  return (
    <div className={s.draw}>
      <Seg<Brush>
        value={brush}
        onChange={setBrush}
        options={[
          ["pen", "Кисть"],
          ["marker", "Маркер"],
          ["spray", "Баллончик"],
          ["eraser", "Ластик"],
        ]}
      />
      <Field label="Толщина">
        <Slider value={width} min={brush === "spray" ? 30 : 3} max={brush === "pen" ? 60 : brush === "marker" ? 90 : 200} onChange={setWidth} />
      </Field>
    </div>
  );
}

export function Colors({ own, value, off, onChange }: { own: string[]; value: string; off: boolean; onChange: (c: string) => void }) {
  const swatches = useMemo(() => [...new Set([...own.slice(0, 3), ...COLORS])], [own]);
  return (
    <div className={s.colors} data-off={off ? "" : undefined} role="group" aria-label="Цвет">
      {swatches.map((x) => (
        <button key={x} className={s.swatch} style={{ background: x }} aria-label={`Цвет ${x}`} aria-pressed={value.toLowerCase() === x.toLowerCase()} onClick={() => onChange(x)} disabled={off} />
      ))}
      <label className={s.any} title="Другой цвет">
        <input type="color" value={HEX.test(value) ? value : "#ffffff"} onChange={(e) => onChange(e.target.value)} disabled={off} aria-label="Другой цвет" />
      </label>
    </div>
  );
}
