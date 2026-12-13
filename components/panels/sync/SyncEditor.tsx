"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { usePlayer } from "@/store/player";
import { guardPanel, toast } from "@/store/ui";
import { Icon } from "../../ui/Icon";
import { PlayIcon } from "../../player/PlayIcon";
import { PanelReset } from "../controls";
import s from "../panels.module.css";
import { type EdLine, REACTION, wordsOf } from "./lines";
import { SyncRow } from "./SyncRow";
import { useSyncKeys } from "./useSyncKeys";
import { useSyncLines } from "./useSyncLines";

export function SyncEditor({ track: current }: { track: Track }) {
  // Аудит C-01: редактор закреплён за треком, с которым его открыли. Если трек
  // сменился (доиграл, пропустили), правки всё равно сохраняются в «свой» трек,
  // а тапы выключены — время теперь идёт от чужого звука.
  const [track] = useState(current);
  const away = current.id !== track.id;
  const wordMode = track.lyricsMode === "word";
  const { lines, offset, dirty, unsaved, canUndo, canRedo, commit, undo, redo, saveOffset, save, bake, reset } = useSyncLines(track, wordMode);
  const [cursor, setCursor] = useState(() => Math.max(0, lines.findIndex((l) => l.time < 0)));
  const [wordCursor, setWordCursor] = useState(0);
  const playing = usePlayer((p) => p.playing);
  const listRef = useRef<HTMLDivElement>(null);

  // Закрыть панель с несохранёнными правками — только с подтверждением.
  useEffect(() => {
    if (!unsaved) return;
    const off = guardPanel(() => confirm("Правки в синхронизации не сохранены и пропадут. Закрыть?"));
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onLeave);
    return () => {
      off();
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [unsaved]);

  /** Тап: ставим время текущей строке (или слову) и переходим дальше. */
  const tap = useCallback(() => {
    if (!lines.length || away) return;
    if (cursor >= lines.length) {
      toast("Все строки расставлены — можно сохранять");
      return;
    }
    const t = Math.max(0, engine.time() - offset - REACTION);
    const i = Math.min(cursor, lines.length - 1);
    const next = lines.map((l) => ({ ...l, words: l.words ? l.words.map((w) => ({ ...w })) : undefined }));
    if (wordMode) {
      const ws = wordsOf(next[i]).map((w) => ({ ...w }));
      // Пустая строка (проигрыш): слов нет — ставим время строке и идём дальше (аудит C-04).
      if (!ws.length) {
        next[i].time = t;
        commit(next);
        setWordCursor(0);
        setCursor(Math.min(i + 1, lines.length));
        return;
      }
      const wi = Math.min(wordCursor, ws.length - 1);
      ws[wi].time = t;
      if (wi === 0) next[i].time = t;
      next[i].words = ws;
      commit(next);
      if (wi + 1 < ws.length) setWordCursor(wi + 1);
      else {
        setWordCursor(0);
        setCursor(Math.min(i + 1, lines.length));
      }
    } else {
      next[i].time = t;
      commit(next);
      setCursor(Math.min(i + 1, lines.length));
    }
  }, [lines, cursor, wordCursor, wordMode, offset, commit, away]);

  const untap = useCallback(() => {
    if (wordMode && wordCursor > 0) {
      setWordCursor(wordCursor - 1);
      return;
    }
    const i = Math.max(0, cursor - 1);
    setCursor(i);
    setWordCursor(0);
    const next = lines.map((l, j) => (j === i ? { ...l, time: -1, words: l.words?.map((w) => ({ ...w, time: -1 })) } : l));
    commit(next);
  }, [cursor, wordCursor, wordMode, lines, commit]);

  const count = lines.length;
  const step = useCallback(
    (by: 1 | -1) => {
      setCursor((c) => Math.min(count, Math.max(0, c + by)));
      setWordCursor(0);
    },
    [count],
  );
  useSyncKeys({ tap, untap, undo, redo, step, playing, away });

  // Держим строку под курсором в поле зрения. Прокручиваем только саму панель:
  // scrollIntoView двигал и предков — весь полноэкранный плеер уезжал влево.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-i="${cursor}"]`);
    const box = el?.closest<HTMLElement>("[data-scroll]");
    if (!el || !box) return;
    const er = el.getBoundingClientRect();
    const br = box.getBoundingClientRect();
    box.scrollTo({ top: box.scrollTop + (er.top - br.top) - br.height / 2 + er.height / 2, behavior: "smooth" });
  }, [cursor]);

  // Какая строка звучит сейчас (по уже расставленным)
  // Подписка на номер строки, а не на время: иначе весь список перерисовывался бы 4 раза в секунду.
  const playingIdx = usePlayer((p) => {
    if (away) return -1;
    const t = p.time - offset;
    let idx = -1;
    lines.forEach((l, i) => {
      if (l.time >= 0 && l.time <= t && (idx < 0 || l.time >= lines[idx].time)) idx = i;
    });
    return idx;
  });

  const setLine = (i: number, patch: Partial<EdLine>) => commit(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  if (!lines.length) {
    return (
      <div className="muted" style={{ lineHeight: 1.6 }}>
        Текста пока нет. Откройте «Найти текст» и возьмите текст оттуда или вставьте свой — потом вернитесь сюда.
      </div>
    );
  }

  const timedCount = lines.filter((l) => l.time >= 0).length;

  return (
    <>
      <PanelReset onClick={reset} off={!unsaved && offset === 0} title="Вернуть сохранённые тайминги и убрать сдвиг" />
      <div className={s.syncBar}>
        {away && (
          <div className={s.awayNote}>
            <span>
              Сейчас играет другой трек. Правки сохранятся в «{track.title}», а тапы вернутся, когда он снова заиграет.
            </span>
            <button className="btn small" onClick={() => void usePlayer.getState().playId(track.id)}>
              Вернуться к треку
            </button>
          </div>
        )}
        <div className="row" style={{ flexWrap: "wrap" }}>
          <button className="play-btn" style={{ width: 38, height: 38 }} onClick={() => usePlayer.getState().toggle()} title="Пауза (Enter)">
            <PlayIcon size={18} />
          </button>
          <button className="btn small primary" onClick={tap} disabled={away} title="Пробел">
            <Icon name="tap" size={14} /> Тап
          </button>
          <button
            className="btn small"
            disabled={away}
            onClick={() => {
              setCursor(0);
              setWordCursor(0);
              usePlayer.getState().seek(0);
              usePlayer.getState().play();
            }}
          >
            С начала
          </button>
          <span className="grow" />
          <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Отменить (Ctrl+Z)">
            <Icon name="undo" size={18} />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Повторить (Ctrl+Y)">
            <Icon name="redo" size={18} />
          </button>
          <button className="btn small primary" onClick={save} disabled={!dirty}>
            <Icon name="check" size={14} /> Сохранить
          </button>
        </div>
        <div className="row" style={{ fontSize: 12 }}>
          <span className="muted" style={{ whiteSpace: "nowrap" }}>Сдвиг всего текста</span>
          <input
            type="range"
            className="range"
            min={-5}
            max={5}
            step={0.05}
            value={offset}
            aria-label="Сдвиг всего текста, секунды"
            style={{ "--p": `${((offset + 5) / 10) * 100}%` } as React.CSSProperties}
            onChange={(e) => saveOffset(Number(e.target.value))}
          />
          <span style={{ width: 54, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
            {offset > 0 ? "+" : ""}
            {offset.toFixed(2)} с
          </span>
          {offset !== 0 && (
            <button className="btn small ghost" onClick={bake} title="Перенести сдвиг в сами тайминги">
              Вшить
            </button>
          )}
        </div>
        <div className="row" style={{ fontSize: 12 }}>
          <span className="muted" title="Переключается в «Оформлении текста» → «Движение»">
            Режим: <b style={{ color: "var(--text)" }}>{wordMode ? "по словам" : "по строкам"}</b> · меняется в «Оформлении»
          </span>
          <span className="muted" style={{ flex: "1 0 auto", textAlign: "right", whiteSpace: "nowrap" }}>
            Расставлено {timedCount} из {lines.length}
          </span>
        </div>
      </div>

      <div className={`${s.tapHint} mobile-only`}>
        Включите трек и нажимайте «Тап» в начале каждой {wordMode ? "слова" : "строки"} — время запишется в строку с пунктиром. Если весь текст
        чуть спешит или опаздывает — двигайте «Сдвиг».
      </div>
      <div className={`${s.tapHint} desktop-only`}>
        Включите трек и жмите <span className={s.kbd}>Пробел</span> в начале каждой {wordMode ? "слова" : "строки"} — время запишется в строку с
        пунктиром. <span className={s.kbd}>Backspace</span> — шаг назад, <span className={s.kbd}>←</span>/<span className={s.kbd}>→</span> — перемотка на 2 с,{" "}
        <span className={s.kbd}>Enter</span> — пауза. Если весь текст чуть спешит или опаздывает — двигайте «Сдвиг».
      </div>

      <div ref={listRef} style={{ marginTop: 12 }}>
        {lines.map((l, i) => (
          <SyncRow
            key={i}
            i={i}
            line={l}
            wordMode={wordMode}
            word={wordCursor}
            next={i === cursor}
            cur={i === playingIdx}
            away={away}
            offset={offset}
            pick={() => setCursor(i)}
            change={(patch) => setLine(i, patch)}
            insert={() => commit([...lines.slice(0, i + 1), { time: -1, text: "" }, ...lines.slice(i + 1)])}
            remove={() => commit(lines.filter((_, j) => j !== i))}
          />
        ))}
      </div>
    </>
  );
}
