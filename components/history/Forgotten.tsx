"use client";
import { useMemo } from "react";
import { forgotten } from "@/lib/stats/forgotten";
import { statsHere } from "@/lib/stats/base";
import type { StatEvent } from "@/lib/stats/events";
import { plural } from "@/lib/plural";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { ownPlayStyle } from "../theme";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { useEvents } from "./useEvents";
import s from "./history.module.css";

/** На главной: любимое, что давно не звучало. Забыть ещё нечего — блока нет. */
export function Forgotten() {
  return statsHere() ? <Loader /> : null;
}

function Loader() {
  const events = useEvents();
  return events ? <Cards events={events} /> : null;
}

const ago = (days: number | null) => {
  const m = Math.floor((days ?? 0) / 30);
  return m < 2 ? "Не играл больше месяца" : m < 12 ? `Не играл ${m} ${plural(m, "месяц", "месяца", "месяцев")}` : "Не играл больше года";
};

function Cards({ events }: { events: StatEvent[] }) {
  const tracks = useLibrary((l) => l.tracks);
  const liked = useLibrary((l) => l.data.liked);
  const history = useLibrary((l) => l.data.history);
  const found = useMemo(() => forgotten(tracks, { liked, history }, events), [tracks, liked, history, events]);
  if (!found.length) return null;
  const ids = found.map((f) => f.track.id);
  return (
    <>
      <h2>Давно не включали</h2>
      <div className={s.memories}>
        {found.map(({ track, days }, i) => {
          const play = () => usePlayer.getState().playList(ids, i, false, "Забытое");
          return (
            <div key={track.id} className={s.memory}>
              <button onClick={play} aria-label={`Играть: ${track.title}`}>
                <Cover track={track} size={88} radius={12} />
                <span>
                  <small>{ago(days)}</small>
                  <b className="ellipsis">{track.title}</b>
                  <span className="ellipsis">{track.artist}</span>
                </span>
              </button>
              <button className="play-btn" style={ownPlayStyle(track.color)} onClick={play} tabIndex={-1} aria-hidden>
                <Icon name="play" size={18} />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
