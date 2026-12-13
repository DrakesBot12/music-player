"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { artistHref } from "@/lib/artists";
import {
  cap,
  formatDay,
  formatMoment,
  formatTime,
  MONTHS,
  MONTHS_IN,
  nextYearShow,
  nPlays,
  nTimes,
  partOfDay,
  WEEKDAYS_ON,
  yearOnShow,
  type Period,
  type YearStats,
} from "@/lib/stats/year";
import { plural } from "@/lib/plural";
import { saveYearImage, useYear } from "@/components/year/useYear";
import { useWords } from "@/components/year/useWords";
import { YearShow } from "@/components/year/YearShow";
import { WordCloud } from "@/components/history/Words";
import { Cover } from "@/components/ui/Cover";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import s from "./year.module.css";

export default function YearPage() {
  return (
    <Suspense>
      <YearInner />
    </Suspense>
  );
}

function YearInner() {
  const params = useSearchParams();
  const demo = params.has("demo");
  // пример — всегда за тот год, который покажем следующим
  const [year] = useState(() => yearOnShow() ?? (demo ? nextYearShow() : new Date().getFullYear()));
  const y = useYear(year, demo);
  const songs = useMemo(() => y && y.tracks.map((t) => ({ id: t.id, times: t.plays })), [y]);
  const words = useWords(songs);
  const [show, setShow] = useState(params.has("show"));
  return (
    <div className="page fade-in">
      <div className={s.head}>
        <h1>Итоги {year}</h1>
        {y && (
          <div className="row">
            <button className="btn primary" onClick={() => setShow(true)}>
              <Icon name="play" size={16} /> Смотреть слайдами
            </button>
            <button className="btn" onClick={() => saveYearImage(y, demo)}>
              <Icon name="download" size={16} /> Картинка
            </button>
          </div>
        )}
      </div>
      {demo && <p className={s.demo}>Это пример на выдуманных данных: так итоги будут выглядеть в декабре.</p>}
      {y === null && (
        <EmptyState icon="music" title="Итогов пока нет" text="Лира ещё не насчитала ни одного прослушивания за этот год. Считается всё, что играло от 30 секунд." />
      )}
      {y && <Year y={y} />}
      {!!words?.length && (
        <>
          <h2>Слова года</h2>
          <WordCloud words={words} />
        </>
      )}
      {y && words && show && <YearShow y={y} words={words} demo={demo} onClose={() => setShow(false)} />}
    </div>
  );
}

function Year({ y }: { y: YearStats }) {
  const [month, setMonth] = useState<number | null>(null);
  const p: Period = month == null ? y : y.months[month];
  const max = y.months[y.best].sec;
  return (
    <>
      <section className={s.panel}>
        <div className={s.sum}>
          <div>
            <div className={s.big}>{formatTime(p.sec)}</div>
            <div className={s.under}>{month == null ? "музыки за год" : `музыки в ${MONTHS_IN[month]}`}</div>
          </div>
          <dl className={s.nums}>
            <div>
              <dt>{month == null ? "В среднем за месяц" : "К среднему месяцу"}</dt>
              <dd>{month == null ? formatTime(y.avgSec) : compare(p.sec, y.avgSec)}</dd>
            </div>
            <div>
              <dt>Прослушиваний</dt>
              <dd>{p.plays.toLocaleString("ru")}</dd>
            </div>
            <div>
              <dt>Разных треков</dt>
              <dd>{p.tracks.length.toLocaleString("ru")}</dd>
            </div>
            <div>
              <dt>Добавлено</dt>
              <dd>{p.added.toLocaleString("ru")}</dd>
            </div>
          </dl>
        </div>
        <div className={s.chart} role="group" aria-label="Сколько играла музыка по месяцам">
          <div className={s.avg} style={{ bottom: `calc(28px + (100% - 52px) * ${y.avgSec / max})` }} aria-hidden>
            <span>среднее</span>
          </div>
          {y.months.map((m, i) => (
            <button
              key={MONTHS[i]}
              className={s.col}
              aria-pressed={month === i}
              data-dim={(month != null && month !== i) || undefined}
              disabled={!m.sec}
              onClick={() => setMonth(month === i ? null : i)}
              aria-label={`${cap(MONTHS[i])}: ${formatTime(m.sec)}, ${nPlays(m.plays)}`}
            >
              <span className={s.plot}>
                <i style={{ height: m.sec ? `max(3px, calc((100% - 24px) * ${m.sec / max}))` : 0 }}>
                  <b data-on={i === y.best || undefined}>{formatTime(m.sec)}</b>
                </i>
              </span>
              <small>{MONTHS[i].slice(0, 3)}</small>
            </button>
          ))}
        </div>
        <div className={s.hint}>
          {month == null ? (
            "Нажмите на месяц, чтобы посмотреть его отдельно"
          ) : (
            <button className="btn small" onClick={() => setMonth(null)}>
              Показать весь год
            </button>
          )}
        </div>
      </section>

      <div className={s.tops}>
        <TopTracks p={p} />
        <TopArtists p={p} />
      </div>

      <h2>Как вы слушали весь год</h2>
      <ul className={s.facts}>
        <Fact big={formatMoment(y.first.at)}>
          год начался с трека «{y.first.title}», {y.first.artist}
        </Fact>
        <Fact big={cap(partOfDay(y.hour))}>
          чаще всего, обычно около {y.hour}:00 и {WEEKDAYS_ON[y.weekday]}
        </Fact>
        <Fact big={formatDay(y.day.at)}>самый музыкальный день: {formatTime(y.day.sec)}</Fact>
        <Fact big={`${y.streak} ${plural(y.streak, "день", "дня", "дней")}`}>подряд с музыкой — самая длинная серия</Fact>
        <Fact big={`${Math.round(y.finished * 100)} %`}>включённых треков дослушаны до конца</Fact>
        {y.loop && (
          <Fact big={nTimes(y.loop.plays)}>
            за один день, {formatDay(y.loop.at)}, сыграл трек «{y.loop.title}»
          </Fact>
        )}
      </ul>
      <p className={s.foot}>Прослушивание — от 30 секунд звука. Среднее — с первого месяца, когда вы слушали, по последний.</p>
    </>
  );
}

const compare = (a: number, b: number) => {
  const d = Math.round((a / b - 1) * 100);
  return d > 0 ? `+${d} %` : d < 0 ? `−${-d} %` : "столько же";
};

function Fact({ big, children }: { big: string; children: React.ReactNode }) {
  return (
    <li>
      <b>{big}</b>
      <span>{children}</span>
    </li>
  );
}

function TopTracks({ p }: { p: Period }) {
  const byId = useLibrary((l) => l.byId);
  const list = p.tracks.slice(0, 10);
  const ids = list.map((t) => t.id).filter((id) => byId[id]);
  return (
    <section>
      <h2>Треки</h2>
      <ol className={s.list}>
        {list.map((t, i) => (
          <li key={t.id}>
            {/* удалённый трек остаётся в итогах, но включить его нельзя */}
            <button
              className={s.item}
              disabled={!byId[t.id]}
              onClick={() => usePlayer.getState().playId(t.id, ids)}
              title={byId[t.id] ? "Играть" : "Трек удалён из библиотеки"}
            >
              <span className={s.rank}>{i + 1}</span>
              <Cover track={byId[t.id]} size={44} />
              <span className={s.text}>
                <b className="ellipsis">{t.title}</b>
                <span className="ellipsis">{t.artist}</span>
              </span>
              <span className={s.n}>{nTimes(t.plays)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function TopArtists({ p }: { p: Period }) {
  const byId = useLibrary((l) => l.byId);
  return (
    <section>
      <h2>Исполнители</h2>
      <ol className={s.list}>
        {p.artists.slice(0, 10).map((a, i) => (
          <li key={a.name}>
            <Link className={s.item} href={artistHref(a.name)}>
              <span className={s.rank}>{i + 1}</span>
              <Cover track={byId[a.track]} size={44} radius={999} />
              <span className={s.text}>
                <b className="ellipsis">{a.name}</b>
                <span className="ellipsis">{formatTime(a.sec)}</span>
              </span>
              <span className={s.n}>{nTimes(a.plays)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
