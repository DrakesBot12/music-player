"use client";
import type { Lyrics, Track } from "@/lib/types";
import { usePlayer } from "@/store/player";
import s from "./fullscreen.module.css";

/**
 * Телефон, экран с обложкой: сверху «бегущий» текст — текущая строка ярко,
 * соседние приглушены и размыты. Нажатие открывает полный текст.
 * Текста нет — крупно имя исполнителя (как афиша в ЯМ).
 */
export function LyricPeek({ track, lyrics, offset, onOpen }: { track: Track; lyrics: Lyrics | null; offset: number; onOpen: () => void }) {
  const time = usePlayer((p) => p.time);

  if (!lyrics?.lines.length) {
    return (
      <div className={s.peek}>
        <div className={s.peekPoster} key={track.id}>
          {track.artist}
        </div>
      </div>
    );
  }

  const lines = lyrics.lines;
  let i = -1;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].time + offset <= time + 0.15) i = k;
    else break;
  }
  const text = (k: number) => {
    const l = lines[k];
    if (!l) return "";
    return l.text.trim() || "♪";
  };

  return (
    <button className={s.peek} onClick={onOpen} title="Открыть текст">
      <span className={s.peekDim}>{i > 0 ? text(i - 1) : ""}</span>
      <span className={s.peekNow} key={i}>
        {i >= 0 ? text(i) : "• • •"}
      </span>
      <span className={s.peekDim}>{text(i + 1)}</span>
    </button>
  );
}
