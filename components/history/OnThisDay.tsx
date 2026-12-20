"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { DAY_MS, dayKey, daysOf, memoryDays, type Day } from "@/lib/stats/days";
import { statsHere } from "@/lib/stats/base";
import { formatTime } from "@/lib/stats/year";
import { nTracks } from "@/lib/plural";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { ownPlayStyle } from "../theme";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { useEvents } from "./useEvents";
import s from "./history.module.css";

/** На главной: что играло неделю, месяц и год назад. Вспомнить нечего — блока нет. */
export function OnThisDay() {
  return statsHere() ? <Memories /> : null;
}

function Memories() {
  const [when] = useState(() => memoryDays());
  const events = useEvents((Math.min(...when.map((w) => w.n)) - 1) * DAY_MS);
  const days = useMemo(() => events && daysOf(events), [events]);
  const byId = useLibrary((l) => l.byId);
  if (!days) return null;
  const found = when.flatMap(({ label, n }): { label: string; d: Day }[] => {
    const d = days.get(n);
    return d && d.tracks.some((t) => byId[t.id]) ? [{ label, d }] : [];
  });
  if (!found.length) return null;
  return (
    <>
      <h2>В этот день</h2>
      <div className={s.memories}>
        {found.map(({ label, d }) => {
          const ids = d.tracks.map((t) => t.id).filter((id) => byId[id]);
          const top = byId[d.top.id] ?? byId[ids[0]];
          return (
            <div key={label} className={s.memory}>
              <Link href={`/history/?view=calendar&day=${dayKey(d.n)}`} aria-label={`${label}: открыть день в календаре`}>
                <Cover track={top} size={88} radius={12} />
                <span>
                  <small>{label}</small>
                  <b className="ellipsis">{top.title}</b>
                  <span className="ellipsis">
                    {d.tracks.length > 1 ? `и ещё ${nTracks(ids.length - 1)}` : top.artist}
                    {d.sec >= 60 && `, ${formatTime(d.sec)}`}
                  </span>
                </span>
              </Link>
              <button className="play-btn" style={ownPlayStyle(top.color)} onClick={() => usePlayer.getState().playList(ids, Math.max(0, ids.indexOf(top.id)), false, "В этот день")} aria-label={`${label}: включить этот день`} title="Включить этот день">
                <Icon name="play" size={18} />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
