"use client";
import { ArtistLinks } from "../track/ArtistLinks";
import { useLayoutEffect, useMemo, useRef } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { Cover } from "../ui/Cover";
import { fmt } from "./seek";
import s from "./fullscreen.module.css";

/**
 * История прослушанного на месте текста: сверху то, что уже играло, по центру текущий трек,
 * ниже — очередь. При смене трека список плавно съезжает, текущий остаётся по центру.
 */
export function HistoryView({ anchor = 0.42 }: { anchor?: number }) {
  const history = useLibrary((l) => l.data.history);
  const byId = useLibrary((l) => l.byId);
  const queue = usePlayer((p) => p.queue);
  const index = usePlayer((p) => p.index);
  const curId = queue[index];
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const curEl = useRef<HTMLDivElement>(null);
  const userScroll = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // история хранится от новых к старым; верхняя запись — сам текущий трек
  const past = useMemo(() => {
    const h = history.slice(0, 60);
    return (h[0]?.id === curId ? h.slice(1) : h).filter((x) => byId[x.id]).reverse();
  }, [history, curId, byId]);
  const upcoming = useMemo(
    () => queue.slice(index + 1, index + 31).map((id, k) => ({ id, i: index + 1 + k })).filter((x) => byId[x.id]),
    [queue, index, byId],
  );

  const place = (instant = false) => {
    const el = box.current;
    const ls = list.current;
    const cur = curEl.current;
    if (!el || !ls || !cur) return;
    const y = el.clientHeight * anchor - (cur.offsetTop + cur.offsetHeight / 2) - userScroll.current;
    ls.style.transitionDuration = instant ? "120ms" : "";
    ls.style.transform = `translate3d(0, ${y}px, 0)`;
  };

  // трек сменился или список изменился — едем к текущему
  useLayoutEffect(() => {
    userScroll.current = 0;
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curId, past.length, upcoming.length, anchor]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => place(true));
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onWheel = (e: React.WheelEvent) => {
    const ls = list.current;
    const cur = curEl.current;
    if (!ls || !cur) return;
    const max = ls.scrollHeight - cur.offsetTop;
    userScroll.current = Math.max(-cur.offsetTop, Math.min(max, userScroll.current + e.deltaY));
    place(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      userScroll.current = 0;
      place();
    }, 3000);
  };

  const P = usePlayer.getState();
  const cur = curId ? byId[curId] : null;

  return (
    <div ref={box} className={s.history} onWheel={onWheel}>
      <div ref={list} className={s.historyList}>
        {past.map((h) => {
          const t = byId[h.id]!;
          return (
            <button
              key={`h${h.at}`}
              className={`${s.hRow} ${s.hPast}`}
              onClick={() => {
                P.playNext(t.id);
                P.next();
              }}
              title="Включить снова"
            >
              <Cover track={t} size={44} radius={6} />
              <span className={s.hMeta}>
                <b className="ellipsis">{t.title}</b>
                <span className="ellipsis">{t.artist}</span>
              </span>
              <span className={s.hDur}>{fmt(t.duration)}</span>
            </button>
          );
        })}
        {cur && (
          <div ref={curEl} key="cur" className={`${s.hRow} ${s.hCur}`}>
            <Cover track={cur} size={56} radius={8} />
            <span className={s.hMeta}>
              <b className="ellipsis">{cur.title}</b>
              <ArtistLinks artist={cur.artist} className="ellipsis" />
            </span>
            <span className={s.hDur}>{fmt(cur.duration)}</span>
          </div>
        )}
        {upcoming.length > 0 && (
          <div key="lbl" className={s.hLabel}>
            Дальше
          </div>
        )}
        {upcoming.map(({ id, i }) => {
          const t = byId[id]!;
          return (
            <button key={`q${i}-${id}`} className={s.hRow} onClick={() => P.jump(i)}>
              <Cover track={t} size={44} radius={6} />
              <span className={s.hMeta}>
                <b className="ellipsis">{t.title}</b>
                <span className="ellipsis">{t.artist}</span>
              </span>
              <span className={s.hDur}>{fmt(t.duration)}</span>
            </button>
          );
        })}
        {!past.length && !upcoming.length && <div className={s.hLabel}>Пока здесь только текущий трек</div>}
      </div>
    </div>
  );
}
