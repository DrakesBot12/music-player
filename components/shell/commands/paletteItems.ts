"use client";
// Что умеет быстрая команда (Ctrl+K): действия, страницы, плейлисты и исполнители.
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import type { Track } from "@/lib/types";
import { albumHref } from "@/lib/library/albums";
import { artistHref, artistKey, splitArtists } from "@/lib/artists";
import { nTracks } from "@/lib/plural";
import { statsHere } from "@/lib/stats/base";
import { useLibrary } from "@/store/library/index";
import { usePlayer } from "@/store/player/index";
import { usePrefs } from "@/store/prefs";
import { useSleep } from "@/store/sleep";
import { useUI, type FullscreenPanel } from "@/store/ui";
import { useWave } from "@/store/wave";

export interface Item {
  key: string;
  title: string;
  /** Что это: «Трек», «Плейлист» — справа */
  kind: string;
  sub?: string;
  icon?: string;
  track?: Track;
  cover?: string;
  round?: boolean;
  /** По каким ещё словам находить */
  also?: string;
  run: () => void;
}

function playAllShuffled() {
  const P = usePlayer.getState();
  if (!P.shuffle) P.toggleShuffle();
  const ids = useLibrary.getState().tracks.map((t) => t.id);
  void P.playList(ids, Math.floor(Math.random() * ids.length), false, "/library/");
}

export const close = () => useUI.getState().setPalette(false);

export function useItems(): { base: Item[]; actions: Item[] } {
  const tracks = useLibrary((l) => l.tracks);
  const byId = useLibrary((l) => l.byId);
  const playlists = useLibrary((l) => l.data.playlists);
  const liked = useLibrary((l) => l.data.liked);
  const playing = usePlayer((p) => p.playing);
  const shuffle = usePlayer((p) => p.shuffle);
  const muted = usePlayer((p) => p.muted);
  const now = usePlayer((p) => p.queue[p.index]) as string | undefined;
  const deck = usePrefs((p) => p.deck);
  const crackle = usePrefs((p) => p.crackle);
  const router = useRouter();

  const base = useMemo(() => {
    // страница открывается под большим плеером — его сворачиваем
    const go = (href: string) => () => {
      useUI.getState().setFullscreen(false);
      if (!useUI.getState().fullscreen) router.push(href);
    };
    const artists = new Map<string, { name: string; n: number; t: Track }>();
    const albums = new Map<string, { name: string; artist: string; n: number; t: Track }>();
    for (const t of tracks) {
      const names = splitArtists(t.artist);
      for (const name of names) {
        const k = artistKey(name);
        const a = artists.get(k);
        if (a) a.n++;
        else artists.set(k, { name, n: 1, t });
      }
      if (!t.album) continue;
      const artist = names[0] ?? "";
      const k = `${artistKey(t.album)}|${artistKey(artist)}`;
      const a = albums.get(k);
      if (a) a.n++;
      else albums.set(k, { name: t.album, artist, n: 1, t });
    }
    const all = tracks.map((t) => t.id);
    const pages: [string, string, string, string?][] = [
      ["/", "home", "Главная", "домой"],
      ["/search/", "search", "Поиск"],
      ["/library/", "library", "Треки", "библиотека все песни"],
      ["/liked/", "heart", "Мне нравится", "лайки любимое"],
      ["/playlists/", "list", "Плейлисты"],
      ["/history/", "history", "История", "недавнее"],
      ...(statsHere()
        ? ([
            ["/history/?view=calendar", "clock", "Календарь", "история дни месяц"],
            ["/history/?view=words", "lyrics-t", "Слова", "частые слова года"],
          ] as [string, string, string, string][])
        : []),
      ["/settings/", "settings", "Настройки", "эквалайзер кроссфейд вид"],
    ];
    return [
      ...tracks.map((t): Item => ({
        key: `t${t.id}`,
        title: t.title,
        sub: t.artist,
        also: t.album,
        kind: "Трек",
        track: t,
        run: () => {
          const P = usePlayer.getState();
          // уже выбранный трек не ставим на паузу, а включаем
          if (P.currentId() === t.id) P.play();
          else void P.playId(t.id, all, false, "/library/");
        },
      })),
      ...[...artists].map(([k, a]): Item => ({ key: `a${k}`, title: a.name, sub: nTracks(a.n), kind: "Исполнитель", track: a.t, round: true, run: go(artistHref(a.name)) })),
      ...playlists.map((p): Item => ({
        key: `p${p.id}`,
        title: p.name,
        sub: nTracks(p.trackIds.length),
        kind: p.kind === "album" ? "Альбом" : "Плейлист",
        icon: "list",
        cover: p.cover,
        track: p.cover ? undefined : p.trackIds.map((id) => byId[id]).find(Boolean),
        run: go(`/playlist/?id=${p.id}`),
      })),
      // альбом из одного трека — это сам трек, второй раз не показываем
      ...[...albums].flatMap(([k, a]): Item[] => (a.n > 1 ? [{ key: `b${k}`, title: a.name, sub: `${a.artist}, ${nTracks(a.n)}`, kind: "Альбом", track: a.t, run: go(albumHref(a.name, a.artist)) }] : [])),
      ...pages.map(([href, icon, title, also]): Item => ({ key: href, title, icon, also, kind: "Страница", run: go(href) })),
    ];
  }, [tracks, byId, playlists, router]);

  const actions = useMemo(() => {
    const P = () => usePlayer.getState();
    const panel = (p: FullscreenPanel) => () => {
      useUI.getState().setFullscreen(true);
      useUI.getState().setPanel(p);
    };
    const act = (title: string, icon: string, run: () => void, also?: string): Item => ({ key: `!${icon}${also}`, title, icon, run, also, kind: "Действие" });
    const has = tracks.length > 0;
    const isLiked = !!now && liked.includes(now);
    return [
      has && act("Включить «Мою волну»", "sparkle", () => void P().startWave(), "моя волна wave поток"),
      has && act("Настроить волну", "settings", () => useWave.getState().setOpen(true), "волна настроение занятие жанр"),
      now && act(playing ? "Пауза" : "Играть", playing ? "pause" : "play", () => P().toggle(), "плей стоп продолжить"),
      now && act("Следующий трек", "next", () => void P().next(), "дальше вперёд"),
      now && act("Предыдущий трек", "prev", () => void P().prev(), "назад"),
      now && act(isLiked ? "Убрать из «Мне нравится»" : "Нравится", isLiked ? "heart-off" : "heart", () => useLibrary.getState().toggleLike(now), "лайк любимое"),
      has && act(shuffle ? "Не перемешивать" : "Перемешать", "shuffle", () => P().toggleShuffle(), "вперемешку случайно shuffle"),
      has &&
        act(
          "Включить все треки вперемешку",
          "shuffle",
          playAllShuffled,
          "всё случайно",
        ),
      now && act("Открыть текст на весь экран", "expand", () => useUI.getState().setFullscreen(true), "плеер полный экран"),
      now && act("Поменять фон трека", "image", panel("background"), "сменить изменить видео картинка обои"),
      now && act("Таймер сна", "clock", () => useSleep.getState().setOpen(true), "остановить выключить музыку через минут заснуть"),
      now && act("Обработка звука", "eq", panel("sound"), "эффект скорость ускорить замедлить slowed reverb nightcore эхо эквалайзер под водой радио телефон"),
      now && act("Оформление текста", "palette", panel("style"), "сменить изменить стиль шрифт цвет brat"),
      now && act("Найти текст песни", "lyrics-t", panel("lyrics-search"), "слова"),
      now && act("Синхронизация текста", "clock", panel("sync"), "тайминги правка"),
      ...(
        [
          ["vinyl", "Пластинка на главной", "винил показать"],
          ["cassette", "Кассета на главной", "плёнка катушки показать"],
          ["none", deck === "cassette" ? "Убрать кассету с главной" : "Убрать пластинку с главной", "винил ничего скрыть"],
        ] as const
      ).map(
        ([to, label, also]) =>
          to !== deck &&
          act(label, "music", () => {
            usePrefs.getState().setVinyl({ deck: to });
            useUI.getState().setFullscreen(false);
            router.push("/");
          }, also),
      ),
      deck !== "none" && act(`${crackle ? "Выключить" : "Включить"} ${deck === "cassette" ? "шипение плёнки" : "треск пластинки"}`, "volume-low", () => usePrefs.getState().setVinyl({ crackle: !crackle }), "винил шорох звук"),
      now && act(muted ? "Включить звук" : "Выключить звук", muted ? "volume" : "mute", () => P().toggleMute(), "тишина mute"),
      act("Новый плейлист", "plus", () => {
        const lib = useLibrary.getState();
        const p = lib.createPlaylist(`Плейлист ${lib.data.playlists.length + 1}`);
        useUI.getState().setFullscreen(false);
        router.push(`/playlist/?id=${p.id}`);
      }, "создать"),
    ].filter((x): x is Item => !!x);
  }, [tracks, now, liked, playing, shuffle, muted, deck, crackle, router]);

  return { base, actions };
}
