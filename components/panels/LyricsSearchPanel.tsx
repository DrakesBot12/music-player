"use client";
import { useEffect, useRef, useState } from "react";
import type { Track } from "@/lib/types";
import { searchLrclib, rankResults, type LrclibResult } from "@/lib/lyrics/lrclib";
import { pingTranscriber, transcribe } from "@/lib/transcribe";
import { decodeText } from "@/lib/library";
import { useLyrics } from "@/store/lyrics";
import { getAudioFile, useLibrary } from "@/store/library";
import { useUI, toast } from "@/store/ui";
import { usePlayer } from "@/store/player";
import { formatDur } from "../hooks";
import { Icon } from "../ui/Icon";
import s from "./panels.module.css";

const HAS_TIME = /\[\d{1,3}:\d{1,2}([.:]\d{1,3})?\]/;

export function LyricsSearchPanel({ track: current }: { track: Track }) {
  // Аудит C-01: панель закреплена за треком, с которым её открыли — найденный
  // текст сохраняется именно в него, даже если трек уже сменился.
  const [track] = useState(current);
  const away = current.id !== track.id;
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [results, setResults] = useState<LrclibResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const status = useLyrics((l) => l.status);
  const save = useLyrics((l) => l.save);
  const setDraftPlain = useLyrics((l) => l.setDraftPlain);
  const hasLyrics = status === "ready";
  const filePlain = useLyrics((l) => (l.trackId === track.id ? l.draftPlain : null));

  const search = async () => {
    setBusy(true);
    try {
      let list = await searchLrclib(title, artist);
      if (!list.length) list = await searchLrclib("", "", `${artist} ${title}`);
      setResults(rankResults(list, track.duration));
    } catch {
      toast("lrclib.net не ответил — проверьте интернет");
      setResults([]);
    } finally {
      setBusy(false);
    }
  };

  // Если текста нет — сразу ищем (один раз при открытии панели).
  useEffect(() => {
    if (hasLyrics) return;
    const t = setTimeout(search, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applySynced = async (lrc: string) => {
    if (!(await save(track.id, lrc))) return;
    toast("Текст сохранён в lyrics.lrc");
    useUI.getState().setPanel(null);
  };

  const toSync = (plain: string) => {
    // Синхронизация расставляет время по звуку — нужен этот самый трек.
    if (away) {
      toast("Сначала вернитесь к треку — синхронизация идёт по его звуку");
      return;
    }
    setDraftPlain(plain);
    useUI.getState().setPanel("sync");
  };

  const fromPaste = () => {
    if (!paste.trim()) return;
    if (HAS_TIME.test(paste)) applySynced(paste);
    else toSync(paste);
  };

  const fromFile = async (f: File | undefined) => {
    if (!f) return;
    const text = await decodeText(f).catch(() => null);
    if (text == null) return toast("Файл не прочитался");
    if (HAS_TIME.test(text)) applySynced(text);
    else toSync(text);
  };

  return (
    <>
      {away && (
        <div className={s.awayNote} style={{ marginBottom: 12 }}>
          <span>Сейчас играет другой трек. Найденный текст сохранится в «{track.title}».</span>
          <button className="btn small" onClick={() => void usePlayer.getState().playId(track.id)}>
            Вернуться к треку
          </button>
        </div>
      )}
      {!hasLyrics && filePlain && (
        <div className={s.block}>
          <div className={s.blockTitle}>Текст из папки трека</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Рядом с треком лежал текст без таймингов (lyrics.txt). Можно расставить время по строкам в «Синхронизации».
          </div>
          <pre style={{ maxHeight: 120, overflow: "hidden", fontSize: 12, opacity: 0.7, whiteSpace: "pre-wrap" }}>{filePlain.slice(0, 300)}</pre>
          <button className="btn primary" onClick={() => toSync(filePlain)}>
            <Icon name="clock" size={16} /> Расставить тайминги
          </button>
        </div>
      )}
      <div className={s.block}>
        <div className={s.blockTitle}>Поиск на lrclib.net</div>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Название" />
        <input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Исполнитель" />
        <button className="btn primary" onClick={search} disabled={busy}>
          <Icon name="search" size={16} /> {busy ? "Ищу…" : "Найти"}
        </button>
      </div>

      {results && (
        <div className={s.block}>
          {results.length === 0 && <div className="muted">Ничего не нашлось. Можно вставить текст ниже или расшифровать песню.</div>}
          {results.slice(0, 12).map((r) => {
            const diff = track.duration && r.duration ? Math.abs(r.duration - track.duration) : null;
            return (
              <div key={r.id} className={s.result}>
                <div className="row">
                  <b className="grow ellipsis">{r.trackName}</b>
                  {r.syncedLyrics ? <span className={`${s.badge} ${s.good}`}>с таймингом</span> : <span className={s.badge}>без времени</span>}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {r.artistName} {r.albumName ? `· ${r.albumName}` : ""} · {formatDur(r.duration)}
                  {diff != null && diff > 3 && <span style={{ color: "#ffb14d" }}> · длительность отличается на {Math.round(diff)} с</span>}
                </div>
                <pre>{(r.syncedLyrics ?? r.plainLyrics ?? (r.instrumental ? "Инструментал" : "")).replace(/\[[\d:.]+\]\s?/g, "").slice(0, 300)}</pre>
                <div className="row">
                  {r.syncedLyrics && (
                    <button className="btn small primary" onClick={() => applySynced(r.syncedLyrics!)}>
                      Взять
                    </button>
                  )}
                  {(r.plainLyrics || r.syncedLyrics) && (
                    <button className="btn small" onClick={() => toSync(r.plainLyrics ?? r.syncedLyrics!.replace(/\[[\d:.]+\]/g, ""))}>
                      {r.syncedLyrics ? "Расставить заново" : "Расставить тайминги"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className={s.block}>
        <div className={s.blockTitle}>Свой текст</div>
        <textarea
          className="input"
          rows={6}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder={"Вставьте LRC с таймингами — сохранится сразу.\nИли просто текст — откроется редактор, где тайминги расставляются нажатием пробела."}
        />
        <div className="row">
          <button className="btn small primary" onClick={fromPaste} disabled={!paste.trim()}>
            Применить
          </button>
          <label className="btn small">
            <Icon name="upload" size={14} /> Файл .lrc / .txt
            <input type="file" accept=".lrc,.txt,text/plain" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // тот же файл можно выбрать ещё раз
              void fromFile(f);
            }} />
          </label>
        </div>
      </div>

      <Transcribe track={track} />

      {hasLyrics && (
        <div className={s.block}>
          <button
            className="btn small danger"
            onClick={async () => {
              if (!confirm("Удалить текст этого трека?")) return;
              if (!(await save(track.id, null))) return;
              await useLibrary.getState().updateTrack(track.id, { lyricsAutoSearched: true }).catch(() => {});
            }}
          >
            <Icon name="trash" size={14} /> Удалить текст
          </button>
        </div>
      )}
    </>
  );
}

/** Авторасшифровка через локальный помощник. По умолчанию выключена — только по кнопке. */
function Transcribe({ track }: { track: Track }) {
  const base = useLibrary((l) => l.data.settings.transcriberUrl);
  const [state, setState] = useState<{ ok: boolean; model?: string; device?: string; ready?: boolean } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [words, setWords] = useState(track.lyricsMode === "word");
  const [lang, setLang] = useState("");
  const save = useLyrics((l) => l.save);
  // расшифровка идёт минутами: панель могли закрыть
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    let on = true;
    pingTranscriber(base).then((r) => on && setState(r));
    return () => {
      on = false;
    };
  }, [base]);

  const run = async () => {
    setProgress(0);
    const file = await getAudioFile(track).catch(() => null);
    if (!file) {
      setProgress(null);
      return toast("Не удалось прочитать аудио");
    }
    try {
      const lrc = await transcribe(base, file, { language: lang || undefined, words }, (p) => setProgress(p));
      if (!(await save(track.id, lrc))) return;
      if (words) await useLibrary.getState().updateTrack(track.id, { lyricsMode: "word" });
      // Открываем редактор, только если панель ещё открыта и играет этот же трек.
      const here = alive.current && usePlayer.getState().currentId() === track.id;
      toast(here ? "Расшифровка готова — проверьте её в синхронизации" : `Расшифровка «${track.title}» готова — проверьте её в синхронизации`);
      if (here) useUI.getState().setPanel("sync");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className={s.block}>
      <div className={s.blockTitle}>Авторасшифровка</div>
      {state === null && <div className="muted">Проверяю помощник…</div>}
      {state && !state.ok && (
        <div className="muted" style={{ fontSize: 13, lineHeight: 1.5 }}>
          Помощник не запущен. Запустите <b>transcriber/start.bat</b> на компьютере (инструкция в transcriber/README.md) и откройте эту панель снова.
        </div>
      )}
      {state?.ok && (
        <>
          <div className="muted" style={{ fontSize: 12 }}>
            Помощник на связи · модель {state.model} · {state.device === "cuda" ? "видеокарта" : "процессор"}
            {state.ready === false && " · модель ещё загружается, задание подождёт"}
          </div>
          <div className="row">
            <select className="input" value={lang} onChange={(e) => setLang(e.target.value)} style={{ width: 170 }}>
              <option value="">Язык: авто</option>
              <option value="ru">Русский</option>
              <option value="en">Английский</option>
              <option value="ko">Корейский</option>
              <option value="zh">Китайский</option>
            </select>
            <label className="row" style={{ fontSize: 13, cursor: "pointer" }}>
              <input type="checkbox" checked={words} onChange={(e) => setWords(e.target.checked)} /> по словам
            </label>
          </div>
          <button className="btn" onClick={run} disabled={progress != null}>
            <Icon name="mic" size={16} />
            {progress != null ? `Расшифровываю… ${Math.round(progress * 100)}%` : "Расшифровать (2–3 минуты)"}
          </button>
        </>
      )}
    </div>
  );
}
