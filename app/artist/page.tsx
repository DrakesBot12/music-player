"use client";
import { Suspense, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { artistHref, artistKey, splitArtists, tracksOfArtist } from "@/lib/artists";
import { useTrackColor } from "@/components/hooks";
import { ownPlayStyle, useOwnPlayStyle } from "@/components/theme";
import { TrackList } from "@/components/track/TrackList";
import { ArtistLinks } from "@/components/track/ArtistLinks";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import s from "./artist.module.css";
import { plural } from "@/lib/plural";
import { shade } from "@/lib/theme/color";

export default function ArtistPage() {
  return (
    <Suspense>
      <ArtistInner />
    </Suspense>
  );
}

function ArtistInner() {
  const raw = useSearchParams().get("name") ?? "";
  const tracks = useLibrary((l) => l.tracks);
  const history = useLibrary((l) => l.data.history);
  const P = usePlayer.getState();

  const mine = useMemo(() => [...tracksOfArtist(tracks, raw)].sort((a, b) => b.addedAt - a.addedAt), [tracks, raw]);
  // имя пишем так, как оно стоит в тегах трека (а не как в ссылке)
  const name = useMemo(() => {
    const k = artistKey(raw);
    for (const t of mine) for (const a of splitArtists(t.artist)) if (artistKey(a) === k) return a;
    return raw;
  }, [mine, raw]);

  // аватар — обложка самого свежего трека, где есть своя обложка
  const avatar = mine.find((t) => t.coverFile) ?? mine[0] ?? null;
  const color = useTrackColor(avatar);
  const playStyle = useOwnPlayStyle(avatar);

  // популярные — по числу прослушиваний в истории; без истории — самые новые
  const popular = useMemo(() => {
    const plays = new Map<string, number>();
    for (const h of history) plays.set(h.id, (plays.get(h.id) ?? 0) + 1);
    return [...mine]
      .sort((a, b) => (plays.get(b.id) ?? 0) - (plays.get(a.id) ?? 0) || b.addedAt - a.addedAt)
      .slice(0, 5)
      .map((t) => t.id);
  }, [mine, history]);

  // с кем есть совместные треки
  const together = useMemo(() => {
    const k = artistKey(name);
    const m = new Map<string, { name: string; trackId: string; n: number }>();
    for (const t of mine)
      for (const a of splitArtists(t.artist)) {
        const ak = artistKey(a);
        if (ak === k) continue;
        const cur = m.get(ak);
        if (cur) cur.n++;
        else m.set(ak, { name: a, trackId: t.id, n: 1 });
      }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [mine, name]);

  if (!mine.length)
    return (
      <div className="page">
        <h1>{raw || "Исполнитель"}</h1>
        <EmptyState icon="music" title="Треков нет" text="В библиотеке нет треков этого исполнителя.">
          <Link className="btn primary" href="/library/">
            <Icon name="music" size={16} /> Открыть треки
          </Link>
        </EmptyState>
      </div>
    );

  const ids = mine.map((t) => t.id);
  const total = mine.reduce((a, t) => a + (t.duration ?? 0), 0);
  const newest = mine[0];
  const byId = Object.fromEntries(mine.map((t) => [t.id, t]));

  return (
    <div className="fade-in">
      <header className={s.head} style={{ "--c": shade(color, 0.55) } as React.CSSProperties}>
        <Cover track={avatar} full size={220} radius={9999} className={s.avatar} />
        <div className={s.headMeta}>
          <div className={s.kind}>Исполнитель</div>
          <h1 className={s.name}>{name}</h1>
          <div className={s.chip}>
            <Icon name="music" size={15} />
            {mine.length} {plural(mine.length, "трек", "трека", "треков")} · {total > 0 && total < 60 ? "< 1" : Math.round(total / 60)} мин
          </div>
          <div className={s.actions}>
            <button className={s.listen} style={playStyle} onClick={() => P.playList(ids, 0)}>
              <Icon name="play" size={18} /> Слушать
            </button>
            <button
              className={s.round}
              title="Перемешать"
              onClick={() => {
                if (!usePlayer.getState().shuffle) usePlayer.getState().toggleShuffle();
                P.playList(ids, Math.floor(Math.random() * ids.length));
              }}
            >
              <Icon name="shuffle" />
            </button>
          </div>
        </div>
      </header>

      <div className="page">
        <div className={s.top}>
          <section className={s.popular}>
            <h2>Популярные треки</h2>
            <TrackList ids={popular} />
          </section>
          <section className={s.release}>
            <h2>Новое</h2>
            <div className={s.releaseCard} onClick={(e) => e.detail < 2 && P.playId(newest.id, ids)}>
              <Cover track={newest} full size="100%" radius={10} />
              <button className={`play-btn ${s.releasePlay}`} style={ownPlayStyle(newest.color)} aria-label={`Играть: ${newest.title}`}>
                <Icon name="play" size={22} />
              </button>
            </div>
            <div className={s.releaseTitle}>{newest.title}</div>
            <ArtistLinks artist={newest.artist} className={s.releaseSub} />
            <div className={s.releaseSub}>Добавлен {new Date(newest.addedAt).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}</div>
          </section>
        </div>

        {together.length > 0 && (
          <section>
            <h2>Вместе с</h2>
            <div className={s.together}>
              {together.map((a) => (
                <Link key={a.name} href={artistHref(a.name)} className={s.person}>
                  <Cover track={byId[a.trackId]} size={96} radius={9999} />
                  <b className="ellipsis">{a.name}</b>
                  <span className="muted">
                    {a.n} {plural(a.n, "трек", "трека", "треков")}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section>
          <h2>Все треки</h2>
          <TrackList ids={ids} />
        </section>
      </div>
    </div>
  );
}

