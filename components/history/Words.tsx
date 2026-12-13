"use client";
import { useMemo, useState } from "react";
import type { StatEvent } from "@/lib/stats/events";
import { nTimes } from "@/lib/stats/year";
import { nTracks } from "@/lib/plural";
import type { TopWord } from "@/lib/stats/words";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Seg } from "../panels/controls";
import { Cover } from "../ui/Cover";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
import { useWords } from "../year/useWords";
import { useEvents } from "./useEvents";
import s from "./history.module.css";

type Span = "month" | "all";

/** Сколько раз каждый трек прозвучал: доли складываются, а запись до статистики — это один раз. */
function heard(events: StatEvent[], from: number): { id: string; times: number }[] {
  const times = new Map<string, number>();
  for (const e of events) {
    if (e.at < from) continue;
    if (e.e === "play") times.set(e.track, (times.get(e.track) ?? 0) + Math.min(1.5, e.sec / (e.dur || 180)));
    else if (e.e === "last") times.set(e.track, (times.get(e.track) ?? 0) + 1);
  }
  return [...times].map(([id, t]) => ({ id, times: t }));
}

export function WordsTab() {
  const events = useEvents();
  const [span, setSpan] = useState<Span>("month");
  const [monthAgo] = useState(() => Date.now() - 30 * 86_400_000);
  const songs = useMemo(() => events && heard(events, span === "month" ? monthAgo : 0), [events, span, monthAgo]);
  const words = useWords(songs);
  return (
    <>
      <Seg<Span>
        value={span}
        options={[
          ["month", "За 30 дней"],
          ["all", "За всё время"],
        ]}
        onChange={setSpan}
      />
      {songs && !words && (
        <p className={s.wait} role="status">
          Читаю тексты песен…
        </p>
      )}
      {words && (words.length ? <WordCloud key={span} words={words} /> : <EmptyState icon="lyrics-t" title="Слов пока нет" text="Они появятся, когда вы послушаете несколько песен с текстом." />)}
    </>
  );
}

/** Слова тем крупнее, чем чаще звучали; нажали на слово — песни и строки с ним. */
export function WordCloud({ words }: { words: TopWord[] }) {
  const [word, setWord] = useState(words[0].word);
  const w = words.find((x) => x.word === word) ?? words[0];
  const min = words.at(-1)!.weight;
  const byId = useLibrary((l) => l.byId);
  const songs = w.songs.filter((x) => byId[x.id]);
  const ids = songs.map((x) => x.id);
  return (
    <div className={s.words}>
      <div className={s.cloud}>
        {words.map((x) => {
          const k = min < 1 ? (x.weight - min) / (1 - min) : 1;
          return (
            <button
              key={x.word}
              aria-pressed={x === w}
              onClick={() => setWord(x.word)}
              title={nTimes(x.n)}
              style={{ fontSize: `clamp(17px, ${(2.7 + k * 9).toFixed(2)}cqi, ${Math.round(22 + k * 74)}px)` }}
            >
              {x.word}
            </button>
          );
        })}
      </div>
      <section className={s.wordSongs}>
        <div className={s.monthHead}>
          <h2>{w.word}</h2>
          <span className="muted">
            Прозвучало {nTimes(w.n)}, {nTracks(w.songs.length)}
          </span>
        </div>
        <button className="btn" disabled={!ids.length} onClick={() => usePlayer.getState().playList(ids, 0)}>
          <Icon name="play" size={16} /> Включить эти песни
        </button>
        <ul>
          {songs.slice(0, 12).map((x) => (
            <li key={x.id}>
              <button onClick={() => usePlayer.getState().playId(x.id, ids)} title="Играть">
                <Cover track={byId[x.id]} size={44} />
                <span>
                  <q className="ellipsis">{x.line}</q>
                  <small className="ellipsis">
                    {byId[x.id].title}, {byId[x.id].artist}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
