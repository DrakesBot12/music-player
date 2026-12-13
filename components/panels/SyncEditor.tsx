"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LyricLine, LyricWord, Track } from "@/lib/types";
import { formatTime, plainToLines, serializeLRC, splitWords, recomputeEnds } from "@/lib/lyrics/lrc";
import { engine } from "@/lib/audio/engine";
import { useLyrics } from "@/store/lyrics";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { guardPanel, toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import { PanelReset } from "./controls";
import { PlayIcon } from "../player/PlayIcon";
import s from "./panels.module.css";

/** Строка редактора: время -1 — ещё не расставлено. */
type EdLine = { time: number; text: string; words?: { text: string; time: number }[] };

/** Шаг истории. offset — только у «Вшить»: вместе со строками возвращается и сдвиг. */
type Step = { lines: EdLine[]; offset?: number };

const REACTION = 0.12; // поправка на реакцию при нажатии, сек

/** «м:сс.сс» или просто секунды. Пустое и мусор — null (аудит C-05). */
function parseTimeInput(v: string): number | null {
  const s = v.trim();
  const m = s.match(/^(\d{1,3}):(\d{1,2}(?:[.,]\d{1,3})?)$/);
  if (m) {
    const sec = Number(m[2].replace(",", "."));
    return sec < 60 ? Number(m[1]) * 60 + sec : null;
  }
  if (!/^\d{1,5}(?:[.,]\d{1,3})?$/.test(s)) return null;
  return Number(s.replace(",", "."));
}

function wordsOf(l: EdLine): { text: string; time: number }[] {
  return l.words ?? splitWords(l.text).map((w) => ({ text: w, time: -1 }));
}

/** Заполнить пропущенные тайминги слов равномерно между известными точками. */
function fillWords(ws: { text: string; time: number }[], start: number, end: number): LyricWord[] {
  const out = ws.map((w) => ({ ...w }));
  if (out.length && out[0].time < 0) out[0].time = start;
  for (let i = 0; i < out.length; i++) {
    if (out[i].time >= 0) continue;
    let j = i;
    while (j < out.length && out[j].time < 0) j++;
    const a = out[i - 1].time;
    const b = j < out.length ? out[j].time : Math.min(end, a + (j - i + 1) * 0.45);
    for (let k = i; k < j; k++) out[k].time = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    i = j - 1;
  }
  return out.map((w, i) => ({ text: w.text, time: w.time, end: out[i + 1]?.time ?? end }));
}

export function SyncEditor({ track: current }: { track: Track }) {
  // Аудит C-01: редактор закреплён за треком, с которым его открыли. Если трек
  // сменился (доиграл, пропустили), правки всё равно сохраняются в «свой» трек,
  // а тапы выключены — время теперь идёт от чужого звука.
  const [track] = useState(current);
  const away = current.id !== track.id;
  const lyr = useLyrics();
  const wordMode = track.lyricsMode === "word";
  const initial = useMemo<EdLine[]>(() => {
    if (lyr.draftPlain) return plainToLines(lyr.draftPlain).map((l) => ({ time: -1, text: l.text }));
    if (lyr.lyrics) return lyr.lyrics.lines.map((l) => ({ time: l.time, text: l.text, words: l.words?.map((w) => ({ text: w.text, time: w.time })) }));
    return [];
    // только при открытии
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [lines, setLines] = useState<EdLine[]>(initial);
  const [past, setPast] = useState<Step[]>([]);
  const [future, setFuture] = useState<Step[]>([]);
  const [cursor, setCursor] = useState(() => Math.max(0, initial.findIndex((l) => l.time < 0)));
  const [wordCursor, setWordCursor] = useState(0);
  const [dirty, setDirty] = useState(!!lyr.draftPlain);
  const [offset, setOffset] = useState(track.lyricsOffset ?? 0);
  /** Сдвиг вшит в строки, но файл ещё старый: новый сдвиг запишем только вместе с ним (аудит C-07) */
  const [baked, setBaked] = useState(false);
  /** Альбом, автор, длина и прочее из шапки файла — сохраняем как были. Новый текст чужую шапку не берёт. */
  const [meta] = useState(() => (lyr.draftPlain ? {} : (lyr.lyrics?.meta ?? {})));
  const playing = usePlayer((p) => p.playing);
  const listRef = useRef<HTMLDivElement>(null);

  const commit = useCallback(
    (next: EdLine[], wasOffset?: number) => {
      setPast((p) => [...p.slice(-99), { lines, offset: wasOffset }]);
      setFuture([]);
      setLines(next);
      setDirty(true);
    },
    [lines],
  );

  const undo = useCallback(() => {
    const step = past[past.length - 1];
    if (!step) return;
    setFuture((f) => [{ lines, offset: step.offset == null ? undefined : offset }, ...f]);
    setLines(step.lines);
    setDirty(true);
    if (step.offset != null) {
      setOffset(step.offset);
      setBaked((b) => !b);
    }
    setPast((p) => p.slice(0, -1));
  }, [past, lines, offset]);
  const redo = useCallback(() => {
    const step = future[0];
    if (!step) return;
    setPast((p) => [...p, { lines, offset: step.offset == null ? undefined : offset }]);
    setLines(step.lines);
    setDirty(true);
    if (step.offset != null) {
      setOffset(step.offset);
      setBaked((b) => !b);
    }
    setFuture((f) => f.slice(1));
  }, [future, lines, offset]);

  // Закрыть панель с несохранёнными правками — только с подтверждением.
  const unsaved = dirty && past.length + future.length > 0;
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

  // Клавиши редактора
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = !!el.closest("input, textarea, select");
      if (el.closest("[role=menu]")) return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
        if (typing) return;
        e.preventDefault();
        redo();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      // Иначе пробел ещё и «нажмёт» кнопку, на которой фокус.
      if (el.tagName === "BUTTON") el.blur();
      const P = usePlayer.getState();
      switch (e.code) {
        case "Space":
          e.preventDefault();
          if (away) break;
          if (!playing) P.play();
          else tap();
          break;
        case "Backspace":
          e.preventDefault();
          untap();
          break;
        case "Enter":
          e.preventDefault();
          P.toggle();
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (away) break;
          P.seek(engine.currentTime - (e.shiftKey ? 5 : 2));
          break;
        case "ArrowRight":
          e.preventDefault();
          if (away) break;
          P.seek(engine.currentTime + (e.shiftKey ? 5 : 2));
          break;
        case "ArrowUp":
          e.preventDefault();
          setCursor((c) => Math.max(0, c - 1));
          setWordCursor(0);
          break;
        case "ArrowDown":
          e.preventDefault();
          setCursor((c) => Math.min(lines.length, c + 1));
          setWordCursor(0);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tap, untap, undo, redo, playing, lines.length, away]);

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
  const nudge = (i: number, d: number) => {
    const l = lines[i];
    if (l.time < 0) return;
    const nt = Math.max(0, +(l.time + d).toFixed(3));
    const shift = nt - l.time;
    setLine(i, { time: nt, words: l.words?.map((w) => ({ ...w, time: w.time >= 0 ? Math.max(0, w.time + shift) : w.time })) });
  };

  const saveOffset = (v: number) => {
    setOffset(v);
    if (baked) setDirty(true);
    else useLibrary.getState().updateTrack(track.id, { lyricsOffset: v });
  };

  const save = async () => {
    const timed = lines
      .filter((l) => l.time >= 0)
      .sort((a, b) => a.time - b.time);
    if (!timed.length) {
      toast("Сначала расставьте хотя бы одну строку");
      return;
    }
    const dur = track.duration ?? engine.duration;
    const asLines: LyricLine[] = timed.map((l, i) => {
      const end = timed[i + 1]?.time ?? Math.max(dur, l.time + 5);
      const line: LyricLine = { time: l.time, end, text: l.text };
      if (wordMode || l.words?.some((w) => w.time >= 0)) {
        const ws = wordsOf(l);
        if (ws.some((w) => w.time >= 0)) line.words = fillWords(ws, l.time, end);
      }
      return line;
    });
    const lrc = serializeLRC({ lines: recomputeEnds(asLines, dur), meta: { ...meta, ti: track.title, ar: track.artist } }, asLines.some((l) => l.words));
    if (!(await useLyrics.getState().save(track.id, lrc))) return;
    if ((useLibrary.getState().byId[track.id]?.lyricsOffset ?? 0) !== offset) await useLibrary.getState().updateTrack(track.id, { lyricsOffset: offset }).catch(() => {});
    if (useLyrics.getState().trackId === track.id) useLyrics.getState().setDraftPlain(null);
    setBaked(false);
    setDirty(false);
    const untimed = lines.length - timed.length;
    toast(untimed ? `Сохранено. Строк без времени: ${untimed} — они не попали в файл` : "Сохранено в lyrics.lrc");
  };

  const bake = () => {
    if (!offset) return;
    commit(
      lines.map((l) => ({
        ...l,
        time: l.time >= 0 ? Math.max(0, l.time + offset) : l.time,
        words: l.words?.map((w) => ({ ...w, time: w.time >= 0 ? Math.max(0, w.time + offset) : w.time })),
      })),
      offset,
    );
    setOffset(0);
    setBaked((b) => !b);
    toast("Сдвиг перенесён в тайминги — запишется, когда нажмёте «Сохранить»");
  };

  if (!lines.length) {
    return (
      <div className="muted" style={{ lineHeight: 1.6 }}>
        Текста пока нет. Откройте «Найти текст» и возьмите текст оттуда или вставьте свой — потом вернитесь сюда.
      </div>
    );
  }

  const reset = () => {
    if (unsaved && !confirm("Вернуть сохранённые тайминги? Правки пропадут.")) return;
    setLines(initial);
    setPast([]);
    setFuture([]);
    setDirty(!!lyr.draftPlain);
    setBaked(false);
    setOffset(0);
    if (useLibrary.getState().byId[track.id]?.lyricsOffset) void useLibrary.getState().updateTrack(track.id, { lyricsOffset: 0 });
    toast("Сдвиг и несохранённые правки сброшены");
  };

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
          <button className="icon-btn" onClick={undo} disabled={!past.length} title="Отменить (Ctrl+Z)">
            <Icon name="undo" size={18} />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!future.length} title="Повторить (Ctrl+Y)">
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
        {lines.map((l, i) => {
          const ws = wordMode ? wordsOf(l) : null;
          return (
            <div key={i} data-i={i} className={`${s.syncRow} ${i === playingIdx ? s.cur : ""} ${i === cursor ? s.next : ""}`} onClick={() => setCursor(i)}>
              <span className={s.syncNum}>{i + 1}</span>
              <TimeField value={l.time} onChange={(t) => setLine(i, { time: t })} />
              <input className={s.textInput} value={l.text} onChange={(e) => setLine(i, { text: e.target.value, words: undefined })} />
              <div className={s.rowBtns}>
                <button className={`icon-btn ${s.mini}`} onClick={() => nudge(i, -0.1)} title="Раньше на 0.1 с">−.1</button>
                <button className={`icon-btn ${s.mini}`} onClick={() => nudge(i, 0.1)} title="Позже на 0.1 с">+.1</button>
                <button
                  className={`icon-btn ${s.mini}`}
                  disabled={away}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLine(i, { time: Math.max(0, engine.time() - offset) });
                  }}
                  title="Поставить текущее время"
                >
                  <Icon name="clock" size={14} />
                </button>
                <button
                  className={`icon-btn ${s.mini}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (l.time >= 0) {
                      usePlayer.getState().seek(Math.max(0, l.time + offset - 1));
                      usePlayer.getState().play();
                    }
                  }}
                  title="Прослушать с этой строки"
                >
                  <Icon name="play" size={12} />
                </button>
                <button
                  className={`icon-btn ${s.mini}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    const next = [...lines];
                    next.splice(i + 1, 0, { time: -1, text: "" });
                    commit(next);
                  }}
                  title="Вставить строку ниже (пустая = проигрыш)"
                >
                  <Icon name="plus" size={14} />
                </button>
                <button
                  className={`icon-btn ${s.mini}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    commit(lines.filter((_, j) => j !== i));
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
                      className={`${s.wordChip} ${i === cursor && j === wordCursor ? s.on : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (away) return;
                        const nw = ws.map((x, k) => (k === j ? { ...x, time: Math.max(0, engine.time() - offset - REACTION) } : x));
                        setLine(i, { words: nw, time: j === 0 ? nw[0].time : l.time });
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
        })}
      </div>
    </>
  );
}

function TimeField({ value, onChange }: { value: number; onChange: (t: number) => void }) {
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
