"use client";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { useEffect, useRef, useState } from "react";
import { useUI, toast } from "@/store/ui";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useLyrics } from "@/store/lyrics";
import { resolveStyle } from "@/lib/defaults";
import { useCurrentTrack, useMediaQuery, useTrackColor, useTrackPalette, shade } from "../hooks";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { Menu, type MenuItem, useMenu } from "../ui/Menu";
import { Swap } from "../ui/Swap";
import { TrackMenu } from "../track/TrackMenu";
import { LyricsView } from "../lyrics/LyricsView";
import { BratView } from "../lyrics/BratView";
import { ProgressBar } from "./ProgressBar";
import { Visualizer } from "./Visualizer";
import { TrackBackground } from "./TrackBackground";
import { SidePanels } from "./SidePanels";
import { VolumePop } from "./VolumePop";
import { HistoryView } from "./HistoryView";
import { useSwipeTrack } from "./useSwipeTrack";
import { LyricPeek } from "./LyricPeek";
import s from "./fullscreen.module.css";

/** Последнее «устоявшееся» значение: пока settled=false, держим прошлое (без мигания раскладки). */
function useSettled<T>(value: T, settled: boolean): T {
  const [kept, setKept] = useState(value);
  if (settled && kept !== value) setKept(value);
  return settled ? value : kept;
}

export function FullscreenPlayer() {
  const open = useUI((u) => u.fullscreen);
  const wallpaper = useUI((u) => u.wallpaper);
  const panel = useUI((u) => u.panel);
  const rightView = useUI((u) => u.rightView);
  const track = useCurrentTrack();
  const color = useTrackColor(track);
  const palette = useTrackPalette(track);
  const playing = usePlayer((p) => p.playing);
  const repeat = usePlayer((p) => p.repeat);
  const shuffle = usePlayer((p) => p.shuffle);
  const index = usePlayer((p) => p.index);
  const data = useLibrary((l) => l.data);
  const liked = useLibrary((l) => (track ? l.data.liked.includes(track.id) : false));
  const lyr = useLyrics();
  const isMobile = useMediaQuery("(max-width: 860px)");
  const swipe = useSwipeTrack();
  const [mobileLyrics, setMobileLyrics] = useState(false);
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textMenu = useMenu({ align: "end" });
  const trackMenu = useMenu({ place: "above" });
  const P = usePlayer.getState();
  const ui = useUI.getState();

  // Направление смены трека: вперёд — обложка уезжает влево, назад — вправо.
  const [nav, setNav] = useState({ index, dir: 1 });
  if (nav.index !== index) setNav({ index, dir: index >= nav.index ? 1 : -1 });
  const dir = nav.dir;

  // Текст грузим для текущего трека всегда (нужен и на главной).
  useEffect(() => {
    useLyrics.getState().load(track?.id ?? null);
  }, [track?.id]);

  // Нечего показывать — не держим пустой экран открытым.
  useEffect(() => {
    if (open && !track) useUI.getState().setFullscreen(false);
  }, [open, track]);

  const style = resolveStyle(track, data);
  const hasLyrics = lyr.status === "ready" && lyr.trackId === track?.id && !!lyr.lyrics;
  // Пока текст нового трека читается с диска, раскладку не трогаем — иначе обложка прыгает в центр и обратно.
  const lyricsSettled = lyr.trackId === track?.id && lyr.status !== "loading" && lyr.status !== "idle";
  const lyricsHidden = !!track?.lyricsHidden;
  const brat = style.display === "brat";
  const showLyricsNow = !!track && !lyricsHidden && (hasLyrics || brat);
  const showLyrics = useSettled(showLyricsNow, lyricsSettled || !track);
  const historyOn = rightView === "history" && !isMobile && !wallpaper;
  const bratOn = brat && showLyrics && !historyOn;
  const offset = track?.lyricsOffset ?? 0;
  const wordMode = track?.lyricsMode === "word";
  const base = style.background === "color" ? style.backgroundColor : shade(color, 0.42);
  const hasBg = !!track?.background;
  // brat поверх фона трека (картинка/видео)
  const bratMedia = bratOn && hasBg && style.brat.bgMode === "media";
  const rightCol = (showLyrics && !brat) || historyOn;
  const splitLayout = (showLyrics || historyOn) && !wallpaper && !(isMobile && mobileLyrics);
  /** Телефон, экран с обложкой (не текст, не обои) */
  const mobileCover = isMobile && !wallpaper && (!mobileLyrics || !showLyrics);

  // Чистый экран: в обоях и в режиме текста верхние кнопки и курсор прячутся, пока не двигаешь мышью.
  // Пока открыто меню или панель — не прячем.
  const menuOpen = !!textMenu.anchor || !!trackMenu.anchor;
  const autoHide = wallpaper || (open && showLyrics && !historyOn && !panel && !menuOpen);
  useEffect(() => {
    if (!autoHide) return;
    const show = () => {
      setChrome(true);
      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setChrome(false), wallpaper ? 2500 : 3000);
    };
    show();
    const evs = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    evs.forEach((e) => window.addEventListener(e, show, { passive: true }));
    return () => {
      evs.forEach((e) => window.removeEventListener(e, show));
      if (hideTimer.current) clearTimeout(hideTimer.current);
      setChrome(true);
    };
  }, [autoHide, wallpaper]);

  const textItems: MenuItem[] = [
    { label: "Найти текст", icon: "search", onClick: () => ui.setPanel("lyrics-search") },
    { label: "Синхронизация и правка", icon: "clock", onClick: () => ui.setPanel("sync") },
    { label: "Оформление текста", icon: "palette", onClick: () => ui.setPanel("style") },
    { label: "Фон трека", icon: "image", onClick: () => ui.setPanel("background") },
    { divider: true, label: "" },
    {
      label: lyricsHidden ? "Показывать текст" : "Скрыть текст",
      icon: "lyrics-t",
      onClick: () => track && useLibrary.getState().updateTrack(track.id, { lyricsHidden: !lyricsHidden }),
    },
    {
      label: wallpaper ? "Выйти из «живых обоев»" : "Режим «живые обои»",
      icon: "wallpaper",
      onClick: () => {
        if (wallpaper) return ui.setWallpaper(false);
        ui.setWallpaper(true);
        toast("Живые обои: только текст на весь экран, кнопки прячутся через 2 с. Выйти — Esc или снова этот пункт меню");
      },
    },
  ];

  /** Кнопка T≡: из истории — обратно к тексту; иначе показать/скрыть текст. */
  const onLyricsBtn = () => {
    if (!track) return;
    if (historyOn) {
      ui.setRightView("lyrics");
      if (lyricsHidden) useLibrary.getState().updateTrack(track.id, { lyricsHidden: false });
      return;
    }
    if (isMobile && showLyrics) setMobileLyrics(true);
    else if (!hasLyrics && !brat) ui.setPanel("lyrics-search");
    else useLibrary.getState().updateTrack(track.id, { lyricsHidden: !lyricsHidden });
  };

  // Ключ правой колонки: история, текст конкретного трека или пусто (между треками).
  const rightKey = historyOn ? "history" : hasLyrics && !brat && track ? "lyrics-" + track.id : "none";

  return (
    <div
      className={`${s.fs} ${open ? s.open : ""} ${wallpaper ? s.wallpaper : ""} ${!chrome ? s.noChrome : ""} ${bratOn ? s.bratMode : ""}`}
      style={{ "--base": base } as React.CSSProperties}
      aria-hidden={!open}
    >
      {open && track && (
        <>
          <div className={s.bgBase} />
          {style.visualizer && !hasBg && !bratOn && (
            <div className={s.viz}>
              <Visualizer colors={palette} intensity={0.8} />
            </div>
          )}
          {hasBg && (!bratOn || bratMedia) && <TrackBackground track={track} color={base} />}
          {bratOn && (
            <BratView
              lyrics={hasLyrics ? lyr.lyrics : null}
              style={style}
              offset={offset}
              idleText={track.title}
              leftInset={splitLayout && !isMobile ? 0.4 : 0}
              blobs={palette}
              coverColor={color}
              media={bratMedia}
            />
          )}

          <div className={s.top}>
            {lyr.status === "searching" && <span className={s.searching}>Ищу текст…</span>}
            <button className={s.topBtn} onClick={textMenu.open} title="Текст и оформление">
              <Icon name="lyrics-t" size={18} />
              <span>Текст</span>
            </button>
            {wallpaper ? (
              <button className={s.roundBtn} onClick={() => ui.setWallpaper(false)} title="Выйти из обоев (Esc)">
                <Icon name="close" />
              </button>
            ) : (
              <button className={s.roundBtn} onClick={() => ui.setFullscreen(false)} title="Свернуть (Esc)">
                <Icon name="down" />
              </button>
            )}
          </div>

          <div
            className={`${s.content} ${splitLayout ? s.split : s.solo} ${bratOn ? s.isBrat : ""} ${mobileCover ? s.mobileCover : ""}`}
            {...(isMobile && !wallpaper ? swipe : {})}
          >
            {/* телефон: сверху бегущий текст (или имя исполнителя), всё остальное — внизу */}
            {mobileCover && (
              <LyricPeek
                track={track}
                lyrics={hasLyrics && !lyricsHidden ? lyr.lyrics : null}
                offset={offset}
                onOpen={() => setMobileLyrics(true)}
              />
            )}
            {(!isMobile || !mobileLyrics || !showLyrics) && !wallpaper && (
              <div className={s.side}>
                <div className={s.coverWrap}>
                  <Swap id={track.id} dir={dir} variant="slide" className={s.coverSwap}>
                    <Cover track={track} full size="100%" radius={0} className={s.cover} />
                  </Swap>
                  <div className={s.coverControls}>
                    <VolumePop className={s.ccVol} />
                    <button
                      className={`${s.cc} ${s.ccQueue} ${historyOn ? s.ccOn : ""}`}
                      onClick={() => ui.setRightView(historyOn ? "lyrics" : "history")}
                      title={historyOn ? "Вернуться к тексту" : "История прослушанного"}
                    >
                      <Icon name="queue" />
                    </button>
                    <div className={s.ccCenter}>
                      <button className={`${s.cc} ${s.ccSm} ${shuffle ? s.ccOn : ""}`} onClick={P.toggleShuffle} title="Перемешать">
                        <Icon name="shuffle" size={17} />
                      </button>
                      <button className={`${s.cc} ${s.ccNav}`} onClick={() => P.prev()} title="Предыдущий">
                        <Icon name="prev" size={22} />
                      </button>
                      <button className={`play-btn ${s.bigPlay}`} onClick={P.toggle} title="Пауза (пробел)">
                        <Icon name={playing ? "pause" : "play"} size={30} />
                      </button>
                      <button className={`${s.cc} ${s.ccNav}`} onClick={() => P.next()} title="Следующий">
                        <Icon name="next" size={22} />
                      </button>
                      <button className={`${s.cc} ${s.ccSm} ${repeat !== "off" ? s.ccOn : ""}`} onClick={P.cycleRepeat} title="Повтор">
                        <Icon name={repeat === "one" ? "repeat-one" : "repeat"} size={17} />
                      </button>
                    </div>
                    <button className={`${s.cc} ${s.ccMore}`} onClick={trackMenu.open} title="Ещё">
                      <Icon name="more" />
                    </button>
                    <button className={`${s.cc} ${s.ccLyrics} ${showLyrics && !historyOn ? s.ccOn : ""}`} onClick={onLyricsBtn} title="Текст">
                      <Icon name="lyrics-t" />
                    </button>
                    <button
                      className={`${s.cc} ${s.ccLike} ${liked ? s.ccOn : ""}`}
                      onClick={() => useLibrary.getState().toggleLike(track.id)}
                      title="Нравится"
                    >
                      <Icon name={liked ? "heart-fill" : "heart"} />
                    </button>
                  </div>
                </div>
                {/* название и полоска — под обложкой, по центру экрана весь блок */}
                <div className={s.below}>
                  <Swap id={track.id} dir={dir} variant="rise" ms={380}>
                    <div className={s.meta}>
                      <TrackTitle track={track} className={`${s.title} ellipsis`} />
                      <ArtistLinks artist={track.artist} className={`${s.artist} ellipsis`} />
                    </div>
                  </Swap>
                  <div className={s.progressWrap}>
                    <ProgressBar timesOnHover={splitLayout && !isMobile} collapse={bratOn && splitLayout && !isMobile} />
                  </div>
                  </div>
                {isMobile && (
                  <>
                    <div className={s.mobileControls}>
                      <button className={`icon-btn ${shuffle ? "on" : ""}`} onClick={P.toggleShuffle} aria-label="Перемешать">
                        <Icon name="shuffle" />
                      </button>
                      <button className="icon-btn big" onClick={() => P.prev()} aria-label="Предыдущий">
                        <Icon name="prev" size={28} />
                      </button>
                      <button className={`play-btn ${s.bigPlay}`} onClick={P.toggle} aria-label={playing ? "Пауза" : "Играть"}>
                        <Icon name={playing ? "pause" : "play"} size={30} />
                      </button>
                      <button className="icon-btn big" onClick={() => P.next()} aria-label="Следующий">
                        <Icon name="next" size={28} />
                      </button>
                      <button className={`icon-btn ${repeat !== "off" ? "on" : ""}`} onClick={P.cycleRepeat} aria-label="Повтор">
                        <Icon name={repeat === "one" ? "repeat-one" : "repeat"} />
                      </button>
                    </div>
                    <div className={s.mobileExtra}>
                      <button className="icon-btn" onClick={trackMenu.open} aria-label="Ещё">
                        <Icon name="more" />
                      </button>
                      <button className={`btn small ${showLyrics ? "" : "ghost"}`} onClick={onLyricsBtn}>
                        <Icon name="lyrics-t" size={16} /> Текст
                      </button>
                      <button className={`icon-btn ${liked ? "on" : ""}`} onClick={() => useLibrary.getState().toggleLike(track.id)} aria-label="Нравится">
                        <Icon name={liked ? "heart-fill" : "heart"} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {rightCol && (!isMobile || mobileLyrics || wallpaper) && (
              <div className={`${s.lyricsCol} ${historyOn ? s.historyCol : ""}`}>
                {isMobile && !wallpaper && (
                  <button className={s.mobileBack} onClick={() => setMobileLyrics(false)}>
                    <Cover track={track} size={40} radius={6} />
                    <span className="grow" style={{ minWidth: 0 }}>
                      <b className="ellipsis" style={{ display: "block" }}>{track.title}</b>
                      <span className="ellipsis muted" style={{ display: "block", fontSize: 12 }}>{track.artist}</span>
                    </span>
                    <span className="play-btn" style={{ width: 38, height: 38 }} onClick={(e) => { e.stopPropagation(); P.toggle(); }}>
                      <Icon name={playing ? "pause" : "play"} size={18} />
                    </span>
                  </button>
                )}
                <Swap id={rightKey} dir={dir} variant="fade" fill ms={420}>
                  {historyOn ? (
                    <HistoryView anchor={0.5} />
                  ) : hasLyrics && lyr.lyrics && !brat ? (
                    <LyricsView
                      lyrics={lyr.lyrics}
                      style={style}
                      overrides={track.overrides}
                      wordMode={wordMode}
                      offset={offset}
                      anchor={isMobile ? 0.36 : 0.5}
                    />
                  ) : null}
                </Swap>
              </div>
            )}
            {isMobile && mobileLyrics && brat && showLyrics && (
              <button className={s.mobileBack} style={{ position: "absolute", top: 12, left: 12, right: 80 }} onClick={() => setMobileLyrics(false)}>
                <Icon name="left" /> Обложка
              </button>
            )}
          </div>

          <SidePanels track={track} panel={panel} />

          {textMenu.anchor && <Menu anchor={textMenu.anchor} items={textItems} onClose={textMenu.close} />}
          {trackMenu.anchor && <TrackMenu track={track} anchor={trackMenu.anchor} onClose={trackMenu.close} />}
        </>
      )}
    </div>
  );
}
