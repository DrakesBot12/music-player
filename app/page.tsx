"use client";
import Link from "next/link";
import { PHONE } from "@/lib/phone";
import { ArtistLinks } from "@/components/track/ArtistLinks";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePrefs } from "@/store/prefs";
import { useShaderGlass } from "@/components/glass/shaderGlass";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { useCurrentTrack, useMediaQuery, useTrackColor } from "@/components/hooks";
import { useAmbient } from "@/components/theme";
import { Visualizer } from "@/components/visualizer/Visualizer";
import { SeekPill } from "@/components/player/SeekPill";
import { VolumePop } from "@/components/player/VolumePop";
import { useMenu } from "@/components/ui/Menu";
import { TrackMenu } from "@/components/track/TrackMenu";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { ScratchTime, useScratch } from "@/components/deck/scratch";
import { Vinyl, VINYL_DIM, VinylPencil } from "@/components/deck/Vinyl";
import { Cassette, CASSETTE_DIM } from "@/components/deck/Cassette";
import { PlayIcon } from "@/components/player/PlayIcon";
import { ImportButtons } from "@/components/track/ImportButtons";
import { EmptyState } from "@/components/ui/EmptyState";
import { TrackCards } from "@/components/track/TrackCards";
import { startFlow } from "@/components/player/seek";
import { waveSummary } from "@/components/wave/WaveTuner";
import { Finds } from "@/components/wave/Finds";
import { OnThisDay } from "@/components/history/OnThisDay";
import { Forgotten } from "@/components/history/Forgotten";
import { useWave } from "@/store/wave";
import { isTuned } from "@/lib/wave/pick";
import s from "./home.module.css";

export default function Home() {
  const track = useCurrentTrack();
  const color = useTrackColor(track);
  const ambient = useAmbient(track);
  const heroRef = useRef<HTMLDivElement>(null);
  // кнопки и таблетка — жидкое стекло над живым меш-фоном (кадры меша идут прямо в шейдер)
  const glassMode = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  const [controls, setControls] = useState<HTMLDivElement | null>(null);
  const controlsRef = useCallback((el: HTMLDivElement | null) => {
    heroRef.current = el;
    setControls(el);
  }, []);
  const fsOpen = useUI((u) => u.fullscreen);
  const heroInView = useUI((u) => u.heroInView);
  const tracks = useLibrary((l) => l.tracks);
  const byId = useLibrary((l) => l.byId);
  const deck = usePrefs((p) => p.deck);
  const vinyl = deck === "vinyl" && tracks.length > 0;
  const cassette = deck === "cassette" && tracks.length > 0;
  const disc = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const { scratch, handlers: scratchOn } = useScratch(disc, vinyl && !!track);
  // над мешем лежит тёмный слой (.frost, ~20 %) или пластинка — стекло видит фон таким же
  const vinylColor = usePrefs((p) => p.vinylColor);
  const cassetteColor = usePrefs((p) => p.cassetteColor);
  const dim = vinyl ? VINYL_DIM[vinylColor] : cassette ? CASSETTE_DIM[cassetteColor] : 0.2;
  useShaderGlass(controls, { type: "mesh", id: "home", dim }, glassMode === "liquid" && !!track && !fsOpen, liquidKind);
  // «назад / играть / вперёд» под таблеткой — такие же линзы
  const [transport, setTransport] = useState<HTMLDivElement | null>(null);
  useShaderGlass(transport, { type: "mesh", id: "home", dim }, glassMode === "liquid" && !fsOpen, liquidKind);
  const wave = useWave((w) => w.settings);
  const waveOn = usePlayer((p) => p.wave);
  const menu = useMenu({ place: "above", align: "end" });
  const history = useLibrary((l) => l.data.history);
  const likedIds = useLibrary((l) => l.data.liked);
  const liked = useLibrary((l) => (track ? l.data.liked.includes(track.id) : false));
  const isMobile = useMediaQuery(PHONE);
  const P = usePlayer.getState();

  const recent = useMemo(() => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 12).map((t) => t.id), [tracks]);
  const listened = useMemo(() => history.slice(0, 12).map((h) => h.id), [history]);
  const likedTracks = useMemo(() => likedIds.filter((id) => !!byId[id]).slice(0, 12), [likedIds, byId]);

  // пока большая таблетка видна, нижнюю прячем; ушла из виду — нижняя выплывает
  useEffect(() => {
    const el = heroRef.current;
    const root = document.getElementById("main-scroll");
    if (!el) return;
    const io = new IntersectionObserver(([e]) => useUI.getState().setHeroInView(e.isIntersecting), { root, threshold: 0 });
    io.observe(el);
    return () => {
      io.disconnect();
      useUI.getState().setHeroInView(false);
    };
  }, [!!track]); // eslint-disable-line react-hooks/exhaustive-deps

  // на телефоне «нравится» и «ещё» стоят по краям кнопок плеера, чтобы название заняло всю строку
  const likeBtn = track && (
    <button data-lg-glass="" className={`${s.roundBtn} ${liked ? s.on : ""}`} onClick={() => useLibrary.getState().toggleLike(track.id)} aria-pressed={liked} title="Нравится">
      <Icon name={liked ? "heart-fill" : "heart"} />
    </button>
  );
  const moreBtn = track && (
    <button data-lg-glass="" className={s.roundBtn} onClick={menu.open} title="Ещё">
      <Icon name="more" />
    </button>
  );

  return (
    <div className={s.home}>
      {/* Живой фон на всю страницу: без обрезки по краям, книзу растворяется, сверху — матовое стекло */}
      <div className={s.glow} aria-hidden>
        <div className={s.blob}>
          <Visualizer colors={ambient.colors} intensity={1.2} tone={ambient.fallback ? "dark" : "bright"} paused={fsOpen} id="home" />
        </div>
        <div className={s.frost} />
      </div>
      <section
        className={s.hero}
        data-vinyl={vinyl ? (scratch ? "turn" : "") : undefined}
        style={{ "--c": color } as React.CSSProperties}
        {...scratchOn}
      >
        <ScratchTime scratch={scratch} />
        {tracks.length > 0 && (
          <div className={s.heroTop}>
            <button className={s.waveBtn} data-on={waveOn || undefined} onClick={() => useWave.getState().setOpen(true)} aria-haspopup="dialog">
              <Icon name="settings" size={18} />
              <span className="ellipsis">
                {waveOn ? "Моя волна" : "Настроить волну"}
                {isTuned(wave) && <small>{waveSummary(wave)}</small>}
              </span>
            </button>
            {vinyl && track && <VinylPencil track={track} disc={disc} className={s.pencil} />}
            {cassette && <span ref={setBar} style={{ display: "contents" }} />}
          </div>
        )}
        <div className={s.heroInner}>
          {vinyl && <Vinyl track={track} box={disc} scratch={scratch} still={fsOpen || (!!track && !heroInView)} />}
          {cassette ? (
            <Cassette track={track} still={fsOpen || (!!track && !heroInView)} bar={bar} pencil={s.pencil} />
          ) : (
            <h1 className={s.big} key={track?.id ?? "none"} data-long={(track?.artist.length ?? 0) > 24 || undefined}>
              {track ? <ArtistLinks artist={track.artist} /> : "Моя волна"}
            </h1>
          )}
          {/* телефон на боку: вместо исполнителя и обложки — крупное название песни */}
          {track && !cassette && (
            <button className={s.bigTitle} key={`t-${track.id}`} onClick={() => useUI.getState().setFullscreen(true)} title="Открыть текст и полный экран (F)">
              {track.title}
            </button>
          )}
          {track && !cassette && (
            <button className={s.heroCover} onClick={() => useUI.getState().setFullscreen(true)} title="Открыть текст и полный экран (F)">
              <Cover track={track} size={96} radius={10} />
            </button>
          )}
          {track ? (
            <div className={s.controls} ref={controlsRef}>
              <VolumePop dark className={s.vol} glass />
              {!isMobile && (
                <button data-lg-glass="" className={s.roundBtn} onClick={() => useUI.getState().setFullscreen(true, true)} title="Текст и полный экран (F)">
                  <Icon name="lyrics-t" />
                </button>
              )}
              <SeekPill track={track} />
              {!isMobile && likeBtn}
              {!isMobile && moreBtn}
            </div>
          ) : (
            <div className={s.pill} ref={heroRef}>
              <span className="ellipsis grow" style={{ textAlign: "center", fontWeight: 700 }}>
                {tracks.length ? "Ваша музыка под настроение" : "Добавьте музыку, чтобы начать"}
              </span>
            </div>
          )}
          <div className={s.transport} ref={setTransport} data-wide={(isMobile && !!track) || undefined}>
            {isMobile && likeBtn}
            <button data-lg-glass="" className={`${s.roundBtn} ${s.navBtn}`} onClick={() => P.prev()} disabled={!track} title="Предыдущий">
              <Icon name="prev" />
            </button>
            <button data-lg-glass="" className={`${s.roundBtn} ${s.playBtn}`} onClick={startFlow} title={track ? "Играть / пауза" : "Включить «Мою волну»"}>
              <PlayIcon size={24} />
            </button>
            <button data-lg-glass="" className={`${s.roundBtn} ${s.navBtn}`} onClick={() => P.next()} disabled={!tracks.length} title="Следующий">
              <Icon name="next" />
            </button>
            {isMobile && moreBtn}
          </div>
        </div>
      </section>
      {menu.anchor && track && <TrackMenu track={track} anchor={menu.anchor} onClose={menu.close} />}

      <div className="page">
        {tracks.length === 0 ? (
          <EmptyState
            icon="music"
            title="Библиотека пуста"
            text={isMobile ? "Добавьте аудиофайлы с телефона: обложки и названия Лира возьмёт из самих файлов." : "Перетащите в окно аудиофайлы или папки треков. Рядом с аудио можно положить обложку, файл .lrc с текстом и background.mp4 — всё подхватится."}
          >
            <ImportButtons />
          </EmptyState>
        ) : (
          <>
            {listened.length > 0 && (
              <>
                <h2>Вы недавно слушали</h2>
                <TrackCards ids={listened} from="Вы недавно слушали" />
              </>
            )}
            <OnThisDay />
            <Forgotten />
            <h2>Недавно добавленные</h2>
            <TrackCards ids={recent} from="Недавно добавленные" />
            <Finds />
            {likedTracks.length > 0 && (
              <>
                <h2><Link className="link-quiet" href="/liked/">Мне нравится</Link></h2>
                <TrackCards ids={likedTracks} from="Мне нравится" />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
