"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { formatDay, formatMoment, formatTime, MONTHS, MONTHS_IN, nPlays, nTimes, partOfDay, WEEKDAYS_ON, type YearStats } from "@/lib/stats/year";
import { nTracks, plural } from "@/lib/plural";
import type { TopWord } from "@/lib/stats/words";
import { useMediaQuery, useTrackPalette } from "../hooks";
import { useThemeMesh } from "../theme";
import { Visualizer } from "../visualizer/Visualizer";
import { Cover } from "../ui/Cover";
import { useBackLayer } from "../ui/backLayers";
import { Icon } from "../ui/Icon";
import { useFocusTrap } from "../ui/focusTrap";
import { saveYearImage, yearImage } from "./useYear";
import s from "./show.module.css";

/** Год слайдами на весь экран: листается сам, стрелками и щелчком по краям. */
export function YearShow({ y, words, demo, onClose }: { y: YearStats; words: TopWord[]; demo: boolean; onClose: () => void }) {
  const byId = useLibrary((l) => l.byId);
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  const calm = useMediaQuery("(prefers-reduced-motion: reduce)");
  const top = y.tracks[0];
  const star = y.artists[0];
  // фон — в цветах того, о ком слайд
  const hero = byId[i === 1 ? y.first.id : star && i === 3 ? star.track : top.id];
  const palette = useTrackPalette(hero);
  const mesh = useThemeMesh();
  const colors = hero?.coverFile ? palette : mesh;

  const slides = [
    <div key="hi" className={s.slide}>
      <p className={s.lead}>Лира считала весь год</p>
      <h2 className={s.huge}>{y.year}</h2>
      <p className={s.sub}>Вот каким он был в вашей музыке</p>
    </div>,
    <div key="first" className={`${s.slide} ${s.split}`}>
      <Cover track={byId[y.first.id]} full size="min(38vw, 52vh)" radius={28} className={s.art} />
      <div>
        <p className={s.lead}>Год начался с этого трека</p>
        <h2 className={s.name}>{y.first.title}</h2>
        <p className={s.sub}>
          {y.first.artist}. Вы включили его {formatMoment(y.first.at)}
        </p>
      </div>
    </div>,
    <div key="time" className={s.slide}>
      <p className={s.lead}>Музыка играла</p>
      <h2 className={s.huge}>{formatTime(y.sec)}</h2>
      <p className={s.sub}>
        В среднем {formatTime(y.avgSec)} в месяц, а больше всего — в {MONTHS_IN[y.best]}
      </p>
      <div className={s.bars} aria-hidden>
        {y.months.map((m, k) => (
          <span key={MONTHS[k]} className={s.barCol}>
            <span className={s.barBox}>
              <i
                data-best={k === y.best || undefined}
                style={{ height: `${(m.sec / y.months[y.best].sec) * 100}%`, "--i": k } as React.CSSProperties}
              />
            </span>
            <small>{MONTHS[k].slice(0, 3)}</small>
          </span>
        ))}
      </div>
    </div>,
    star && (
      <div key="star" className={`${s.slide} ${s.split}`}>
        <Cover track={byId[star.track]} full size="min(38vw, 52vh)" radius={999} className={s.art} />
        <div>
          <p className={s.lead}>Исполнитель года</p>
          <h2 className={s.name}>{star.name}</h2>
          <p className={s.sub}>
            {nPlays(star.plays)}, {formatTime(star.sec)}
          </p>
        </div>
      </div>
    ),
    <div key="track" className={`${s.slide} ${s.split}`}>
      <Cover track={byId[top.id]} full size="min(38vw, 52vh)" radius={28} className={s.art} />
      <div>
        <p className={s.lead}>Трек года</p>
        <h2 className={s.name}>{top.title}</h2>
        <p className={s.sub}>
          {top.artist}. Сыграл {nTimes(top.plays)}
        </p>
      </div>
    </div>,
    <div key="top" className={s.slide}>
      <p className={s.lead}>Ваша пятёрка</p>
      <ol className={s.top}>
        {y.tracks.slice(0, 5).map((t, k) => (
          <li key={t.id} style={{ "--i": k } as React.CSSProperties}>
            <span className={s.rank}>{k + 1}</span>
            <Cover track={byId[t.id]} size={64} radius={10} />
            <span className={s.topText}>
              <b className="ellipsis">{t.title}</b>
              <span className="ellipsis">{t.artist}</span>
            </span>
            <span className={s.topN}>{nTimes(t.plays)}</span>
          </li>
        ))}
      </ol>
    </div>,
    <div key="when" className={s.slide}>
      <p className={s.lead}>Чаще всего вы слушали</p>
      <h2 className={s.huge}>{partOfDay(y.hour)}</h2>
      <p className={s.sub}>
        Обычно около {y.hour}:00 и {WEEKDAYS_ON[y.weekday]}. Самый музыкальный день: {formatDay(y.day.at)}, {formatTime(y.day.sec)}
        {y.streak > 2 && `. А ${y.streak} ${plural(y.streak, "день", "дня", "дней")} подряд не обходились без музыки`}
      </p>
    </div>,
    words.length > 5 && (
      <div key="words" className={s.slide}>
        <p className={s.lead}>Слово года</p>
        <h2 className={s.huge}>{words[0].word}</h2>
        <p className={s.sub}>
          Прозвучало {nTimes(words[0].n)}, {nTracks(words[0].songs.length)}. Следом: {words.slice(1, 6).map((w) => w.word).join(", ")}
        </p>
      </div>
    ),
    <Final key="end" y={y} demo={demo} />,
  ].filter(Boolean);

  const last = slides.length - 1;
  const go = (d: number) => setI((x) => Math.max(0, Math.min(last, x + d)));

  useBackLayer(onClose);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // пробел остаётся за плеером: под показ хочется музыку
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  return createPortal(
    <div ref={box} className={s.show} role="dialog" aria-modal="true" aria-label={`Итоги ${y.year}`} tabIndex={-1}>
      <div className={s.bg} aria-hidden>
        <Visualizer colors={colors} intensity={0.9} tone="dark" />
      </div>
      <div className={s.head}>
        <div className={s.steps}>
          {slides.map((_, k) => (
            <button key={k} className={s.step} onClick={() => setI(k)} aria-label={`Слайд ${k + 1} из ${slides.length}`} aria-current={k === i || undefined}>
              <i data-state={k < i ? "done" : k === i ? (calm || i === last ? "done" : "run") : undefined} onAnimationEnd={() => go(1)} />
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
          <Icon name="close" />
        </button>
      </div>
      {demo && <p className={s.demo}>Пример на выдуманных данных</p>}
      <div className={s.stage} key={i} aria-live="polite">
        {slides[i]}
      </div>
      {i > 0 && (
        <button className={`${s.arrow} ${s.left}`} onClick={() => go(-1)} aria-label="Назад">
          <Icon name="left" size={26} />
        </button>
      )}
      {i < last && (
        <button className={`${s.arrow} ${s.right}`} onClick={() => go(1)} aria-label="Дальше">
          <Icon name="right" size={26} />
        </button>
      )}
    </div>,
    document.body,
  );
}

function Final({ y, demo }: { y: YearStats; demo: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    yearImage(y, demo).then(
      (b) => {
        if (alive) setUrl((made = URL.createObjectURL(b)));
      },
      () => {},
    );
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [y, demo]);

  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": yearImage(y, demo) })]);
      toast("Картинка скопирована — вставьте её в чат", "check");
    } catch {
      toast("Браузер не дал скопировать картинку — скачайте её");
    }
  };

  return (
    <div className={`${s.slide} ${s.split}`}>
      <div className={s.card}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url && <img src={url} alt={`Итоги ${y.year}: ${formatTime(y.sec)}, трек года — ${y.tracks[0].title}`} />}
      </div>
      <div>
        <h2 className={s.name}>Покажите друзьям</h2>
        <p className={s.sub}>Картинка собрана на этом компьютере. Увидят её только те, кому вы её отправите</p>
        <div className={s.actions}>
          <button className="btn primary" onClick={() => saveYearImage(y, demo)}>
            <Icon name="download" size={16} /> Скачать картинку
          </button>
          <button className="btn" onClick={copy}>
            <Icon name="image" size={16} /> Скопировать
          </button>
        </div>
      </div>
    </div>
  );
}
