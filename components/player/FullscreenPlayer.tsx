"use client";
import { ArtistLinks } from "../track/ArtistLinks";
import { TrackTitle } from "../track/TrackTitle";
import { useEffect, useState } from "react";
import { useUI, toast } from "@/store/ui";
import { usePlayer } from "@/store/player";
import { useLibrary } from "@/store/library";
import { useLyrics } from "@/store/lyrics";
import { resolveStyle } from "@/lib/defaults";
import { useCover, useCurrentTrack, useMediaQuery, useTrackColor, useTrackPalette } from "../hooks";
import { usePrefs } from "@/store/prefs";
import { useShaderGlass } from "../glass/shaderGlass";
import { useAmbient } from "../theme";
import { luminance, shade } from "@/lib/theme/color";
import { useSplitMotion } from "./fsMotion";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import { PlayIcon, usePlayLabel } from "./PlayIcon";
import { Menu, type MenuItem, useMenu } from "../ui/Menu";
import { Swap } from "../ui/Swap";
import { TrackMenu } from "../track/TrackMenu";
import { LyricsView } from "../lyrics/LyricsView";
import { BratView } from "../lyrics/BratView";
import { ProgressBar } from "./ProgressBar";
import { Visualizer } from "../visualizer/Visualizer";
import { TrackBackground } from "./TrackBackground";
import { SidePanels } from "./SidePanels";
import { CoverControls } from "./CoverControls";
import { MobileControls } from "./MobileControls";
import { useAutoHide } from "./useAutoHide";
import { useCoverTouch } from "./useCoverTouch";
import { useReturnFocus } from "./useReturnFocus";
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
  const ambient = useAmbient(track).colors;
  const playLabel = usePlayLabel();
  const index = usePlayer((p) => p.index);
  const data = useLibrary((l) => l.data);
  const lyr = useLyrics();
  const isMobile = useMediaQuery("(max-width: 860px)");
  // жидкое стекло кнопок на обложке — шейдер библиотеки liquidglass поверх самой обложки
  const glassMode = usePrefs((p) => p.glass);
  const liquidKind = usePrefs((p) => p.liquidKind);
  const coverUrl = useCover(track);
  const [glassRoot, setGlassRoot] = useState<HTMLDivElement | null>(null);
  const [topRoot, setTopRoot] = useState<HTMLDivElement | null>(null);
  // под кнопками обложка притемнена слоем rgba(0,0,0,.28) — стекло видит её такой же
  useShaderGlass(glassRoot, { type: "image", url: coverUrl, dim: 0.28 }, glassMode === "liquid" && open && !isMobile && !wallpaper, liquidKind);
  const coverTouch = useCoverTouch();
  const swipe = useSwipeTrack(undefined, isMobile && !wallpaper);
  const [mobileLyrics, setMobileLyrics] = useState(false);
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

  const fsRoot = useReturnFocus(open);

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
  // верхние кнопки — стекло над живым меш-фоном (когда фон — меш)
  const meshOn = style.visualizer && !hasBg && !bratOn;
  useShaderGlass(topRoot, { type: "mesh", id: "fs" }, glassMode === "liquid" && open && meshOn && !wallpaper, liquidKind);
  const rightCol = (showLyrics && !brat) || historyOn;
  const splitLayout = (showLyrics || historyOn) && !wallpaper && !(isMobile && mobileLyrics);
  /** Телефон, экран с обложкой (не текст, не обои) */
  const mobileCover = isMobile && !wallpaper && (!mobileLyrics || !showLyrics);
  // обложка ↔ текст/история — пружиной (только компьютер, не обои)
  const { root: motionRoot, side: sideRef, col: colRef } = useSplitMotion(splitLayout, open && !isMobile && !wallpaper);
  // кнопка «Играть» на светлом фоне — чёрная
  const lightBg = (bratOn ? (style.brat.bgMode === "color" ? luminance(style.brat.bg ?? "#000") > 0.45 : false) : luminance(base) > 0.45);

  // Чистый экран: в обоях и в режиме текста верхние кнопки и курсор прячутся, пока не двигаешь мышью.
  // Пока открыто меню или панель — не прячем.
  const menuOpen = !!textMenu.anchor || !!trackMenu.anchor;
  const autoHide = wallpaper || (open && showLyrics && !historyOn && !panel && !menuOpen);
  const chrome = useAutoHide(autoHide, wallpaper);

  const textItems: MenuItem[] = [
    { label: "Найти текст", icon: "search", onClick: () => ui.setPanel("lyrics-search") },
    { label: "Синхронизация и правка", icon: "clock", onClick: () => ui.setPanel("sync") },
    { label: "Оформление текста", icon: "palette", onClick: () => ui.setPanel("style") },
    { label: "Фон", icon: "image", onClick: () => ui.setPanel("background") },
    { label: "Звук", icon: "eq", onClick: () => ui.setPanel("sound") },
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
      ref={fsRoot}
      role="dialog"
      aria-label="Плеер на весь экран"
      tabIndex={-1}
    >
      {open && track && (
        <>
          <div className={s.bgBase} />
          {style.visualizer && !hasBg && !bratOn && (
            <div className={s.viz}>
              {/* выбран свой цвет — живой фон из его оттенков, а не из обложки */}
              <Visualizer colors={style.background === "color" ? [base] : ambient} tone={style.background === "color" ? "own" : "dark"} intensity={0.8} id="fs" />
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

          <div className={s.top} ref={setTopRoot}>
            {lyr.status === "searching" && <span className={s.searching}>Ищу текст…</span>}
            <button data-lg-glass="" className={s.topBtn} onClick={textMenu.open} title="Текст, оформление, фон и звук">
              <Icon name="settings" size={18} />
              <span>Настроить</span>
            </button>
            {wallpaper ? (
              <button data-lg-glass="" className={s.roundBtn} onClick={() => ui.setWallpaper(false)} title="Выйти из обоев (Esc)">
                <Icon name="close" />
              </button>
            ) : (
              <button data-lg-glass="" className={s.roundBtn} onClick={() => ui.setFullscreen(false)} title="Свернуть (Esc)">
                <Icon name="down" />
              </button>
            )}
          </div>

          <div
            ref={motionRoot}
            data-motion-root=""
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
              <div className={s.side} ref={sideRef}>
                <div className={s.coverWrap} data-cc={coverTouch.shown ? "" : undefined} {...coverTouch.on}>
                  <Swap id={track.id} dir={dir} variant="slide" className={s.coverSwap}>
                    <Cover track={track} full size="100%" radius={0} className={s.cover} />
                  </Swap>
                  <CoverControls
                    track={track}
                    glass={setGlassRoot}
                    historyOn={historyOn}
                    lyricsOn={showLyrics && !historyOn}
                    onMore={trackMenu.open}
                    onLyrics={onLyricsBtn}
                  />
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
                {isMobile && <MobileControls track={track} lightBg={lightBg} lyricsOn={showLyrics} onMore={trackMenu.open} onLyrics={onLyricsBtn} />}
              </div>
            )}

            {rightCol && (!isMobile || mobileLyrics || wallpaper) && (
              <div className={s.reveal} ref={colRef}>
              <div className={`${s.lyricsCol} ${historyOn ? s.historyCol : ""}`}>
                {isMobile && !wallpaper && (
                  <div className={s.mobileBack}>
                    <button className={s.mobileBackMain} onClick={() => setMobileLyrics(false)} title="К обложке">
                      <Cover track={track} size={40} radius={6} />
                      <span className="grow" style={{ minWidth: 0 }}>
                        <b className="ellipsis" style={{ display: "block" }}>{track.title}</b>
                        <span className="ellipsis muted" style={{ display: "block", fontSize: 12 }}>{track.artist}</span>
                      </span>
                    </button>
                    <button className={`play-btn ${lightBg ? "on-light" : ""}`} style={{ width: 38, height: 38 }} onClick={P.toggle} aria-label={playLabel}>
                      <PlayIcon size={18} />
                    </button>
                  </div>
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
