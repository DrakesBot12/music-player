"use client";
import { useEffect, useState } from "react";
import { songWords, topWords, type SongWords, type TopWord } from "@/lib/stats/words";
import type { Track } from "@/lib/types";
import { parseLRC } from "@/lib/lyrics/lrc";
import { useLibrary } from "@/store/library";

/** Разобранный текст живёт, пока жива запись трека: поправили текст — запись новая, посчитаем заново. */
const cache = new WeakMap<Track, SongWords | null>();

async function wordsOf(t: Track): Promise<SongWords | null> {
  const had = cache.get(t);
  if (had !== undefined) return had;
  const lib = useLibrary.getState();
  const lrc = t.hasLyrics ? await lib.readLyrics(t.id) : null;
  const lines = lrc ? parseLRC(lrc).lines.map((l) => l.text) : ((await lib.readPlainLyrics(t.id)) ?? "").split(/\r?\n/);
  const words = songWords(lines);
  cache.set(t, words.size ? words : null);
  return words.size ? words : null;
}

/** Больше стольких самых заслушанных текстов не читаем: дальше слова почти не меняются */
const MAX_SONGS = 300;

/** Слова из текстов того, что слушали: undefined — считаем, пустой список — текстов нет. */
export function useWords(songs: { id: string; times: number }[] | null | undefined): TopWord[] | undefined {
  const [got, setGot] = useState<{ of: typeof songs; words: TopWord[] } | null>(null);
  useEffect(() => {
    if (!songs) return;
    let alive = true;
    const byId = useLibrary.getState().byId;
    const todo = songs.filter((s) => byId[s.id] && s.times > 0).sort((a, b) => b.times - a.times).slice(0, MAX_SONGS);
    const out: { id: string; times: number; words: SongWords }[] = [];
    const worker = async () => {
      for (let s = todo.shift(); s && alive; s = todo.shift()) {
        const words = await wordsOf(byId[s.id]).catch(() => null);
        if (words) out.push({ ...s, words });
      }
    };
    void Promise.all(Array.from({ length: 8 }, worker)).then(() => alive && setGot({ of: songs, words: topWords(out) }));
    return () => {
      alive = false;
    };
  }, [songs]);
  return got && got.of === songs ? got.words : undefined;
}
