"use client";
// Строки редактора синхронизации вместе с историей правок и сдвигом всего текста.
import { useCallback, useMemo, useState } from "react";
import type { Track } from "@/lib/types";
import { engine } from "@/lib/audio/engine";
import { plainToLines, serializeLRC } from "@/lib/lyrics/lrc";
import { useLibrary } from "@/store/library";
import { useLyrics } from "@/store/lyrics";
import { toast } from "@/store/ui";
import { type EdLine, shifted, toLyricLines } from "./lines";

/** Шаг истории. offset — только у «Вшить»: вместе со строками возвращается и сдвиг. */
type Step = { lines: EdLine[]; offset?: number };

export function useSyncLines(track: Track, wordMode: boolean) {
  const lyr = useLyrics();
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
  const [dirty, setDirty] = useState(!!lyr.draftPlain);
  const [offset, setOffset] = useState(track.lyricsOffset ?? 0);
  /** Сдвиг вшит в строки, но файл ещё старый: новый сдвиг запишем только вместе с ним (аудит C-07) */
  const [baked, setBaked] = useState(false);
  /** Альбом, автор, длина и прочее из шапки файла — сохраняем как были. Новый текст чужую шапку не берёт. */
  const [meta] = useState(() => (lyr.draftPlain ? {} : (lyr.lyrics?.meta ?? {})));
  const unsaved = dirty && past.length + future.length > 0;

  const commit = useCallback(
    (next: EdLine[], wasOffset?: number) => {
      setPast((p) => [...p.slice(-99), { lines, offset: wasOffset }]);
      setFuture([]);
      setLines(next);
      setDirty(true);
    },
    [lines],
  );

  /** Встать на шаг истории; возвращает то, что было до него */
  const go = useCallback(
    (step: Step): Step => {
      setLines(step.lines);
      setDirty(true);
      if (step.offset != null) {
        setOffset(step.offset);
        setBaked((b) => !b);
      }
      return { lines, offset: step.offset == null ? undefined : offset };
    },
    [lines, offset],
  );
  const undo = useCallback(() => {
    const step = past[past.length - 1];
    if (!step) return;
    const was = go(step);
    setFuture((f) => [was, ...f]);
    setPast((p) => p.slice(0, -1));
  }, [past, go]);
  const redo = useCallback(() => {
    const step = future[0];
    if (!step) return;
    const was = go(step);
    setPast((p) => [...p, was]);
    setFuture((f) => f.slice(1));
  }, [future, go]);

  const saveOffset = (v: number) => {
    setOffset(v);
    if (baked) setDirty(true);
    else useLibrary.getState().updateTrack(track.id, { lyricsOffset: v });
  };

  const save = async () => {
    const dur = track.duration ?? engine.duration;
    const ready = toLyricLines(lines, dur, wordMode);
    if (!ready.length) {
      toast("Сначала расставьте хотя бы одну строку");
      return;
    }
    const lrc = serializeLRC({ lines: ready, meta: { ...meta, ti: track.title, ar: track.artist } }, ready.some((l) => l.words));
    if (!(await useLyrics.getState().save(track.id, lrc))) return;
    if ((useLibrary.getState().byId[track.id]?.lyricsOffset ?? 0) !== offset) await useLibrary.getState().updateTrack(track.id, { lyricsOffset: offset }).catch(() => {});
    if (useLyrics.getState().trackId === track.id) useLyrics.getState().setDraftPlain(null);
    setBaked(false);
    setDirty(false);
    const untimed = lines.length - ready.length;
    toast(untimed ? `Сохранено. Строк без времени: ${untimed} — они не попали в файл` : "Сохранено в lyrics.lrc");
  };

  /** «Вшить»: перенести сдвиг в сами тайминги */
  const bake = () => {
    if (!offset) return;
    commit(
      lines.map((l) => shifted(l, offset)),
      offset,
    );
    setOffset(0);
    setBaked((b) => !b);
    toast("Сдвиг перенесён в тайминги — запишется, когда нажмёте «Сохранить»");
  };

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

  return { lines, offset, dirty, unsaved, canUndo: past.length > 0, canRedo: future.length > 0, commit, undo, redo, saveOffset, save, bake, reset };
}
