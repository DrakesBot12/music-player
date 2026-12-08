"use client";
import { ArtistLinks } from "@/components/track/ArtistLinks";
import { useMemo } from "react";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { useCurrentTrack, useTrackColor, useTrackPalette } from "@/components/hooks";
import { Visualizer } from "@/components/player/Visualizer";
import { SeekPill } from "@/components/player/SeekPill";
import { VolumePop } from "@/components/player/VolumePop";
import { useMenu } from "@/components/ui/Menu";
import { TrackMenu } from "@/components/track/TrackMenu";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { PlayIcon } from "@/components/player/PlayIcon";
import { ImportButtons } from "@/components/track/ImportButtons";
import { TrackCards } from "@/components/track/TrackCards";
import s from "./home.module.css";

export default function Home() {
  const track = useCurrentTrack();
  const color = useTrackColor(track);
  const palette = useTrackPalette(track);
  const fsOpen = useUI((u) => u.fullscreen);
  const menu = useMenu({ place: "above", align: "end" });
  const tracks = useLibrary((l) => l.tracks);
  const history = useLibrary((l) => l.data.history);
  const liked = useLibrary((l) => (track ? l.data.liked.includes(track.id) : false));
  const P = usePlayer.getState();

  const recent = useMemo(() => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12).map((t) => t.id), [tracks]);
  const listened = useMemo(() => history.slice(0, 12).map((h) => h.id), [history]);

  const startFlow = () => {
    if (track) return P.toggle();
    const ids = tracks.map((t) => t.id);
    if (!ids.length) return;
    if (!usePlayer.getState().shuffle) usePlayer.getState().toggleShuffle();
    P.playList(ids, Math.floor(Math.random() * ids.length));
  };

  return (
    <div className={s.home}>
      {/* Живой фон на всю страницу: без обрезки по краям, книзу растворяется, сверху — матовое стекло */}
      <div className={s.glow} aria-hidden>
        <div className={s.blob}>
          <Visualizer colors={track ? palette : ["#4d7cff", "#7a5cff", "#2fb4ff"]} intensity={1.2} tone="bright" paused={fsOpen} />
        </div>
        <div className={s.frost} />
      </div>
      <section className={s.hero} style={{ "--c": color } as React.CSSProperties}>
        <div className={s.heroInner}>
          <h1 className={s.big} key={track?.id ?? "none"}>
            {track ? <ArtistLinks artist={track.artist} /> : "Поток"}
          </h1>
          {track && (
            <button className={s.heroCover} onClick={() => useUI.getState().setFullscreen(true)} title="Открыть текст и полный экран (F)">
              <Cover track={track} size={96} radius={10} />
            </button>
          )}
          {track ? (
            <div className={s.controls}>
              <VolumePop dark className={s.vol} />
              <button className={s.roundBtn} onClick={() => useUI.getState().setFullscreen(true)} title="Текст и полный экран (F)">
                <Icon name="lyrics-t" />
              </button>
              <SeekPill title={track.title} />
              <button className={`${s.roundBtn} ${liked ? s.on : ""}`} onClick={() => useLibrary.getState().toggleLike(track.id)} title="Нравится">
                <Icon name={liked ? "heart-fill" : "heart"} />
              </button>
              <button className={s.roundBtn} onClick={menu.open} title="Ещё">
                <Icon name="more" />
              </button>
            </div>
          ) : (
            <div className={s.pill}>
              <span className="ellipsis grow" style={{ textAlign: "center", fontWeight: 700 }}>
                {tracks.length ? "Все ваши треки вперемешку" : "Добавьте музыку, чтобы начать"}
              </span>
            </div>
          )}
          <div className="row" style={{ gap: 18 }}>
            <button className="icon-btn big" onClick={() => P.prev()} disabled={!track}>
              <Icon name="prev" size={24} />
            </button>
            <button className={`play-btn ${s.heroPlay}`} onClick={startFlow}>
              <PlayIcon size={30} />
            </button>
            <button className="icon-btn big" onClick={() => P.next()} disabled={!tracks.length}>
              <Icon name="next" size={24} />
            </button>
          </div>
        </div>
      </section>
      {menu.anchor && track && <TrackMenu track={track} anchor={menu.anchor} onClose={menu.close} />}

      <div className="page">
        {tracks.length === 0 ? (
          <div className={s.emptyCard}>
            <h2 style={{ marginTop: 0 }}>Библиотека пуста</h2>
            <p className="muted">
              Перетащите в окно аудиофайлы или папки треков. Рядом с аудио можно положить обложку, файл .lrc с текстом и background.mp4 —
              всё подхватится.
            </p>
            <ImportButtons />
          </div>
        ) : (
          <>
            {listened.length > 0 && (
              <>
                <h2>Вы недавно слушали</h2>
                <TrackCards ids={listened} />
              </>
            )}
            <h2>Недавно добавленные</h2>
            <TrackCards ids={recent} />
          </>
        )}
      </div>
    </div>
  );
}
