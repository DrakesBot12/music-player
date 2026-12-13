"use client";
import { useMemo, useState } from "react";
import { DAY_MS, dayNumber, daysOf, today, type Day } from "@/lib/days";
import { cap, formatTime, MONTHS } from "@/lib/year";
import { nTracks, plural } from "@/lib/plural";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { TrackList } from "../track/TrackList";
import { Cover } from "../ui/Cover";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
import { useEvents } from "./useEvents";
import s from "./history.module.css";

const WEEK = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const longDay = (n: number) => new Date(n * DAY_MS).toLocaleDateString("ru", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** Коротко, чтобы помещалось в клетку: «45 мин», «2:10» */
const short = (sec: number) => {
  const m = Math.round(sec / 60);
  return m < 60 ? `${Math.max(1, m)} мин` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

export function Calendar({ day, onDay }: { day: number | null; onDay: (n: number) => void }) {
  const events = useEvents();
  const days = useMemo(() => events && daysOf(events), [events]);
  if (!days) return null;
  if (!days.size)
    return <EmptyState icon="history" title="Календарь пока пуст" text="Включите что-нибудь: день появится здесь с обложкой главного трека." />;
  return <Months days={days} day={day} onDay={onDay} />;
}

function Months({ days, day, onDay }: { days: Map<number, Day>; day: number | null; onDay: (n: number) => void }) {
  const byId = useLibrary((l) => l.byId);
  const now = today();
  const all = [...days.keys()];
  const first = Math.min(...all);
  const last = Math.max(now, ...all);
  // без выбора открываем последний день, когда играла музыка
  const picked = day ?? Math.max(...all);
  const monthOf = (n: number) => {
    const d = new Date(n * DAY_MS);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  const [month, setMonth] = useState(() => monthOf(picked));
  // пришли по ссылке на другой день — показываем его месяц
  const [was, setWas] = useState(day);
  if (was !== day) {
    setWas(day);
    if (day != null) setMonth(monthOf(day));
  }

  const y = Math.floor(month / 12);
  const m = month % 12;
  const start = dayNumber(y, m, 1);
  const count = dayNumber(y, m + 1, 1) - start;
  const lead = (new Date(start * DAY_MS).getUTCDay() + 6) % 7;
  const inMonth = Array.from({ length: count }, (_, i) => days.get(start + i)).filter((d) => !!d);
  const sec = inMonth.reduce((a, d) => a + d.sec, 0);
  const d = days.get(picked);

  return (
    <div className={s.layout}>
      <section>
        <div className={s.monthHead}>
          <h2>
            {cap(MONTHS[m])} {y}
          </h2>
          <span className="muted">
            {inMonth.length ? `${inMonth.length} ${plural(inMonth.length, "день", "дня", "дней")} с музыкой${sec ? `, ${formatTime(sec)}` : ""}` : "Музыки не было"}
          </span>
          <span className="grow" />
          <button className="icon-btn" onClick={() => setMonth(month - 1)} disabled={month <= monthOf(first)} aria-label="Прошлый месяц" title="Прошлый месяц">
            <Icon name="left" size={18} />
          </button>
          <button className="icon-btn" onClick={() => setMonth(month + 1)} disabled={month >= monthOf(last)} aria-label="Следующий месяц" title="Следующий месяц">
            <Icon name="right" size={18} />
          </button>
        </div>
        <div className={s.week} aria-hidden>
          {WEEK.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
        <div className={s.days} key={month}>
          {Array.from({ length: count }, (_, i) => {
            const n = start + i;
            const it = days.get(n);
            const style = i ? undefined : { gridColumnStart: lead + 1 };
            if (!it)
              return (
                <span key={n} className={s.day} style={style} data-today={n === now || undefined}>
                  <b>{i + 1}</b>
                </span>
              );
            return (
              <button
                key={n}
                className={s.day}
                style={style}
                data-today={n === now || undefined}
                aria-pressed={n === picked}
                onClick={() => onDay(n)}
                aria-label={`${longDay(n)}: ${nTracks(it.tracks.length)}${it.sec ? `, ${formatTime(it.sec)}` : ""}. Главный: ${it.top.title}`}
                title={`${it.top.title} — ${it.top.artist}`}
              >
                <Cover track={byId[it.top.id]} size="100%" radius={0} className={s.dayCover} />
                <b>{i + 1}</b>
                {it.sec >= 30 && <small>{short(it.sec)}</small>}
              </button>
            );
          })}
        </div>
      </section>
      {d && <DayTracks d={d} />}
    </div>
  );
}

function DayTracks({ d }: { d: Day }) {
  const byId = useLibrary((l) => l.byId);
  const ids = d.tracks.map((t) => t.id).filter((id) => byId[id]);
  const gone = d.tracks.length - ids.length;
  return (
    <section className={s.dayList}>
      <div className={s.monthHead}>
        <h2>{cap(longDay(d.n))}</h2>
        <span className="muted">
          {nTracks(d.tracks.length)}
          {d.sec >= 30 && `, ${formatTime(d.sec)}`}
        </span>
      </div>
      <button className="btn primary" disabled={!ids.length} onClick={() => usePlayer.getState().playList(ids, 0)}>
        <Icon name="play" size={16} /> Включить этот день
      </button>
      <TrackList ids={ids} />
      {gone > 0 && <p className="muted">И ещё {nTracks(gone)}, которых больше нет в библиотеке.</p>}
    </section>
  );
}
