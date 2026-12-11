"use client";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { buildTheme, faviconSvg, pickBase, type Theme } from "@/lib/theme";
import { fitContrast } from "@/lib/color";
import { BRAND } from "@/lib/brand";
import { LIRA_MARK } from "./ui/LiraLogo";
import { getThumbUrl, getTrackColor, getTrackPalette, useLibrary } from "@/store/library";
import { usePrefs } from "@/store/prefs";
import { useCurrentTrack, useTrackColor, useTrackPalette } from "./hooks";
import type { Track } from "@/lib/types";

interface ThemeState {
  theme: Theme;
  /** Цвет обложки играющего трека: null — обложка серая, undefined — трека или обложки нет */
  cover: { id: string; base: string | null } | null;
}

export const useTheme = create<ThemeState>(() => ({ theme: buildTheme(BRAND.pink), cover: null }));

/** Меш темы: фирменный, свой цвет или из обложки — для фона без трека, экрана входа и «Лира 2.0». */
export const useThemeMesh = () => useTheme((s) => s.theme.mesh);

/** Цвет обложки текущего трека (для кнопки «Играть»): null — серая, undefined — без обложки. */
export function useCoverBase(trackId: string | undefined): string | null | undefined {
  return useTheme((s) => (trackId && s.cover?.id === trackId ? s.cover.base : undefined));
}

function apply(theme: Theme) {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.vars)) root.style.setProperty(k, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.bg);
}

/** Иконка вкладки — после того, как цвет устоялся (не на каждый кадр перехода). */
function setFavicon(theme: Theme) {
  const href = "data:image/svg+xml," + encodeURIComponent(faviconSvg(theme.logo, LIRA_MARK));
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"][data-theme]');
  if (!link) {
    document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]').forEach((l) => l.remove());
    link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.dataset.theme = "";
    document.head.appendChild(link);
  }
  link.href = href;
}

/**
 * Держит цвет сайта в порядке: по настройке (фирменный / из обложки / свой) пересчитывает
 * палитру и раскладывает её в CSS-переменные — сайт перекрашивается плавно, за секунду.
 */
export function useThemeSync() {
  const mode = usePrefs((p) => p.themeMode);
  const custom = usePrefs((p) => p.themeColor);
  const track = useCurrentTrack();
  const version = useLibrary((s) => s.version);
  const cover = useTheme((s) => s.cover);
  const first = useRef(true);
  const favTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // цвет обложки играющего трека: самый «цветной» из её цветов
  const id = track?.id;
  const coverKey = track ? `${track.id}|${track.coverFile ?? ""}|${version}` : "";
  useEffect(() => {
    if (!track) {
      useTheme.setState({ cover: null });
      return;
    }
    let alive = true;
    (async () => {
      const url = await getThumbUrl(track);
      if (!alive) return;
      if (!url) return useTheme.setState({ cover: null });
      const [pal, col] = await Promise.all([getTrackPalette(track), getTrackColor(track)]);
      if (alive) useTheme.setState({ cover: { id: track.id, base: pickBase([...pal, col]) } });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverKey]);

  // базовый цвет темы; undefined — обложка ещё считается, держим прежний цвет
  const coverReady = !id || !cover || cover.id === id;
  const want: string | null | undefined =
    mode === "brand" ? BRAND.pink : mode === "custom" ? custom : !id || !cover ? (coverReady ? BRAND.pink : undefined) : coverReady ? cover.base : undefined;

  useEffect(() => {
    if (want === undefined) return;
    const theme = buildTheme(want);
    const cur = useTheme.getState().theme;
    if (!first.current && theme.key === cur.key) return;
    apply(theme);
    useTheme.setState({ theme });
    if (favTimer.current) clearTimeout(favTimer.current);
    favTimer.current = setTimeout(() => setFavicon(theme), first.current ? 0 : 1100);
    first.current = false;
  }, [want]);

  // кнопка «Играть» у играющего трека: белая (или чёрная на светлом), значок — цвета обложки
  useEffect(() => {
    const root = document.documentElement.style;
    const base = cover && cover.id === id ? cover.base : undefined;
    if (!id || base === undefined) {
      root.removeProperty("--play-bg");
      root.removeProperty("--play-ink");
      root.removeProperty("--play-ink-light");
      return;
    }
    const c = base ?? "#2b2b31";
    root.setProperty("--play-bg", "#ffffff");
    root.setProperty("--play-ink", fitContrast(c, "#ffffff", 3.2));
    root.setProperty("--play-ink-light", fitContrast(c, "#0b0b0f", 4));
  }, [id, cover]);
}

/**
 * Цвета живого фона: обложка; пока трека нет, у трека нет обложки или её цвета считаются —
 * меш темы (фирменный, свой цвет или прошлой обложки). fallback — показан меш темы.
 */
export function useAmbient(t: Track | null | undefined): { colors: string[]; fallback: boolean } {
  const palette = useTrackPalette(t);
  const mesh = useThemeMesh();
  const ready = useTheme((s) => !!t && s.cover?.id === t.id);
  return ready ? { colors: palette, fallback: false } : { colors: mesh, fallback: true };
}

/** Своя кнопка «Играть» (альбом, исполнитель, карточка): белая, значок — цвета своей обложки. */
export function ownPlayStyle(color: string | undefined): React.CSSProperties | undefined {
  if (!color || color === "#2a2a2e") return undefined;
  return { "--play-bg": "#ffffff", "--play-ink": fitContrast(color, "#ffffff", 3.2) } as React.CSSProperties;
}
export function useOwnPlayStyle(t: Track | null | undefined): React.CSSProperties | undefined {
  const color = useTrackColor(t);
  return t ? ownPlayStyle(color) : undefined;
}
