"use client";
import { engine } from "@/lib/audio/engine";
import { formatTime } from "@/lib/lyrics/lrc";
import { usePlayer } from "@/store/player";
import { Icon } from "../../ui/Icon";
import s from "../panels.module.css";
import { type EdLine, REACTION, shifted, wordsOf } from "./lines";
import { TimeField } from "./TimeField";

/** Строка редактора: время, текст, кнопки и слова. next — сюда запишется тап, cur — звучит сейчас */
export function SyncRow({
  i,
  line: l,
  wordMode,
  word,
  next,
  cur,
  away,
  offset,
  pick,
  change,
  insert,
  remove,
}: {
  i: number;
  line: EdLine;
  wordMode: boolean;
  /** Слово, которое ждёт тапа */
  word: number;
  next: boolean;
  cur: boolean;
  away: boolean;
  offset: number;
  pick: () => void;
  change: (patch: Partial<EdLine>) => void;
  insert: () => void;
  remove: () => void;
}) {
  const ws = wordMode ? wordsOf(l) : null;
  const nudge = (d: number) => {
    if (l.time < 0) return;
    const time = Math.max(0, +(l.time + d).toFixed(3));
    change({ time, words: shifted(l, time - l.time).words });
  };
  return (
    <div data-i={i} className={`${s.syncRow} ${cur ? s.cur : ""} ${next ? s.next : ""}`} onClick={pick}>
      <span className={s.syncNum}>{i + 1}</span>
      <TimeField value={l.time} onChange={(time) => change({ time })} />
      <input className={s.textInput} value={l.text} onChange={(e) => change({ text: e.target.value, words: undefined })} />
      <div className={s.rowBtns}>
        <button className={`icon-btn ${s.mini}`} onClick={() => nudge(-0.1)} title="Раньше на 0.1 с">−.1</button>
        <button className={`icon-btn ${s.mini}`} onClick={() => nudge(0.1)} title="Позже на 0.1 с">+.1</button>
        <button
          className={`icon-btn ${s.mini}`}
          disabled={away}
          onClick={(e) => {
            e.stopPropagation();
            change({ time: Math.max(0, engine.time() - offset) });
          }}
          title="Поставить текущее время"
        >
          <Icon name="clock" size={14} />
        </button>
        <button
          className={`icon-btn ${s.mini}`}
          onClick={(e) => {
            e.stopPropagation();
            if (l.time < 0) return;
            usePlayer.getState().seek(Math.max(0, l.time + offset - 1));
            usePlayer.getState().play();
          }}
          title="Прослушать с этой строки"
        >
          <Icon name="play" size={12} />
        </button>
        <button
          className={`icon-btn ${s.mini}`}
          onClick={(e) => {
            e.stopPropagation();
            insert();
          }}
          title="Вставить строку ниже (пустая = проигрыш)"
        >
          <Icon name="plus" size={14} />
        </button>
        <button
          className={`icon-btn ${s.mini}`}
          onClick={(e) => {
            e.stopPropagation();
            remove();
          }}
          title="Удалить строку"
        >
          <Icon name="trash" size={13} />
        </button>
      </div>
      {ws && (
        <div className={s.words}>
          {ws.map((w, j) => (
            <span
              key={j}
              className={`${s.wordChip} ${next && j === word ? s.on : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                if (away) return;
                const words = ws.map((x, k) => (k === j ? { ...x, time: Math.max(0, engine.time() - offset - REACTION) } : x));
                change({ words, time: j === 0 ? words[0].time : l.time });
              }}
              title="Клик — поставить этому слову текущее время"
            >
              {w.text.trim()}
              <small>{w.time >= 0 ? formatTime(w.time).slice(3) : "—"}</small>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
