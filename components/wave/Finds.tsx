"use client";
import { useEffect, useRef, useState } from "react";
import { previewOf, type Find } from "@/lib/wave/discover";
import { loudness } from "@/lib/audio/engine";
import { useFinds } from "@/store/finds";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { toast } from "@/store/ui";
import { Icon } from "../ui/Icon";
import s from "./wave.module.css";

/** Отрывок играет своим плеером: в историю, статистику и очередь он не попадает. */
function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [on, setOn] = useState<number | null>(null);
  const want = useRef<number | null>(null);
  const stop = () => {
    want.current = null;
    audio.current?.pause();
    setOn(null);
  };
  const toggle = async (id: number) => {
    if (on === id) return stop();
    want.current = id;
    setOn(id);
    usePlayer.getState().pause();
    try {
      const url = await previewOf(id);
      if (want.current !== id) return;
      if (!url) throw new Error("нет отрывка");
      const a = (audio.current ??= new Audio());
      a.src = url;
      const { volume, muted } = usePlayer.getState();
      a.volume = loudness(volume, muted);
      a.onended = stop;
      await a.play();
    } catch (e) {
      if (want.current !== id || (e as Error).name === "AbortError") return;
      stop();
      toast("Отрывок не загрузился");
    }
  };
  useEffect(() => {
    const off = usePlayer.subscribe((p, was) => {
      // ползунок громкости и «без звука» — общие
      if (audio.current && (p.volume !== was.volume || p.muted !== was.muted)) audio.current.volume = loudness(p.volume, p.muted);
      // включили свою музыку — отрывок уступает
      if (p.playing && !was.playing && want.current) {
        want.current = null;
        audio.current?.pause();
        setOn(null);
      }
    });
    return () => {
      off();
      want.current = null;
      audio.current?.pause();
    };
  }, []);
  return { on, toggle, stop };
}

/** Главная → «Может понравиться»: исполнители, которых ещё нет в библиотеке. */
export function Finds() {
  const { items, kept, loading, failed } = useFinds();
  const ready = useLibrary((l) => l.tracks.length > 0);
  const [saved, setSaved] = useState(false);
  const preview = usePreview();
  useEffect(() => {
    if (ready) void useFinds.getState().load();
  }, [ready]);

  const list = saved ? kept : items;
  if (!items.length && !kept.length) {
    if (!loading || failed) return null;
  }
  return (
    <section className={s.finds}>
      <div className={s.findsHead}>
        <h2>{saved ? "Хочу добавить" : "Может понравиться"}</h2>
        {(kept.length > 0 || saved) && (
          <button className="btn small" aria-pressed={saved} onClick={() => setSaved(!saved)}>
            <Icon name={saved ? "left" : "heart"} size={14} /> {saved ? "К новому" : `Хочу добавить: ${kept.length}`}
          </button>
        )}
        {!saved && (
          <button className="btn small ghost" disabled={loading} onClick={() => void useFinds.getState().load(true)}>
            <Icon name="undo" size={14} /> {loading ? "Подбираю…" : "Подобрать другое"}
          </button>
        )}
      </div>
      {list.length ? (
        <ul className={s.findsGrid}>
          {list.map((f) => (
            <FindCard
              key={f.id}
              f={f}
              on={preview.on === f.id}
              kept={kept.some((x) => x.id === f.id)}
              onPlay={() => void preview.toggle(f.id)}
              onHide={() => {
                if (preview.on === f.id) preview.stop();
                useFinds.getState().hide(f);
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="muted">{saved ? "Здесь появятся находки, которые вы отметите сердечком." : loading ? "Ищу похожее на то, что вы любите…" : "Всё разобрали. Нажмите «Подобрать другое»."}</p>
      )}
    </section>
  );
}

function FindCard({ f, on, kept, onPlay, onHide }: { f: Find; on: boolean; kept: boolean; onPlay: () => void; onHide: () => void }) {
  const ya = `https://music.yandex.ru/search?text=${encodeURIComponent(`${f.artist} ${f.title}`)}`;
  return (
    <li className={s.find}>
      <button className={s.findCover} data-on={on || undefined} onClick={onPlay} aria-label={`${on ? "Остановить" : "Послушать отрывок"}: ${f.title}, ${f.artist}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={f.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />
        <span>
          <Icon name={on ? "pause" : "play"} size={22} />
        </span>
      </button>
      <div className={s.names}>
        <b className="ellipsis" title={f.title}>
          {f.title}
        </b>
        <span className="ellipsis">{f.artist}</span>
        <span className={`ellipsis ${s.because}`}>Похоже на: {f.because}</span>
      </div>
      <div className={s.findBtns}>
        <button className="icon-btn" aria-pressed={kept} onClick={() => useFinds.getState().keep(f)} aria-label="Хочу добавить" title="Хочу добавить">
          <Icon name={kept ? "heart-fill" : "heart"} size={18} />
        </button>
        <button className="icon-btn" onClick={onHide} aria-label="Не моё" title="Не моё: больше не предлагать">
          <Icon name="heart-off" size={18} />
        </button>
        <a className="icon-btn" href={ya} target="_blank" rel="noreferrer" aria-label="Найти в Яндекс Музыке" title="Найти в Яндекс Музыке">
          <Icon name="search" size={18} />
        </a>
      </div>
    </li>
  );
}
