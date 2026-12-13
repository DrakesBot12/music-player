"use client";
import { useMemo } from "react";
import Link from "next/link";
import { DAY_MS, dayKey } from "@/lib/stats/days";
import { pathOf } from "@/lib/stats/path";
import { plural } from "@/lib/plural";
import type { Track } from "@/lib/types";
import { formatTime } from "@/lib/stats/year";
import { useUI } from "@/store/ui";
import { Cover } from "../ui/Cover";
import { Modal } from "../ui/Modal";
import { useEvents } from "./useEvents";
import s from "./history.module.css";

const date = (wall: number) => new Date(wall).toLocaleDateString("ru", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(" г.", "");
const times = (n: number) => `${n} ${plural(n, "раз", "раза", "раз")}`;

/** Окно «Путь трека» из меню «…» */
export function TrackPath({ track, onClose }: { track: Track; onClose: () => void }) {
  const events = useEvents();
  const p = useMemo(() => events && pathOf(events, track.id), [events, track.id]);
  const added = track.addedAt - new Date(track.addedAt).getTimezoneOffset() * 60_000;
  const stops: { at: number; what: string; day?: number }[] = [];
  if (p) {
    stops.push({ at: added, what: "Появился в библиотеке" });
    if (p.first != null) stops.push({ at: p.first, what: "Первое прослушивание" });
    if (p.liked != null) stops.push({ at: p.liked, what: "Попал в «Мне нравится»" });
    for (const l of p.lists) stops.push({ at: l.at, what: `Добавлен в «${l.name}»` });
    if (p.best && p.best.times > 1) stops.push({ at: (p.best.n + 0.5) * DAY_MS, what: `Играл больше всего: ${times(p.best.times)} за день`, day: p.best.n });
    if (p.last != null && p.last !== p.first) stops.push({ at: p.last, what: "Последнее прослушивание" });
    stops.sort((a, b) => a.at - b.at);
  }
  return (
    <Modal title="Путь трека" onClose={onClose}>
      <div className={s.pathHead}>
        <Cover track={track} size={72} radius={10} />
        <div>
          <b className="ellipsis">{track.title}</b>
          <div className="muted ellipsis">{track.artist}</div>
        </div>
      </div>
      {p && (
        <>
          <div className={s.pathSums}>
            <div>
              <b>{times(p.plays)}</b>
              сыграл
            </div>
            {p.sec >= 60 && (
              <div>
                <b>{formatTime(p.sec)}</b>
                звучал всего
              </div>
            )}
          </div>
          <ul className={s.path}>
            {stops.map((x, i) => (
              <li key={i}>
                <b>{x.what}</b>
                {date(x.at)}
                {x.day != null && (
                  <>
                    ,{" "}
                    <Link
                      href={`/history/?view=calendar&day=${dayKey(x.day)}`}
                      onClick={() => {
                        useUI.getState().setFullscreen(false);
                        onClose();
                      }}
                    >
                      открыть этот день
                    </Link>
                  </>
                )}
              </li>
            ))}
          </ul>
          {p.since != null && (
            <p className="muted" style={{ fontSize: 13, margin: "4px 0 0" }}>
              Прослушивания считаются с {date(p.since)}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
