"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { Track } from "@/lib/types";
import { albumHref } from "@/lib/albums";
import { artistHref, artistKey, splitArtists } from "@/lib/artists";
import { queryOf, scoreOf } from "@/lib/find";
import { nTracks } from "@/lib/plural";
import { statsHere } from "@/lib/stats";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { usePrefs } from "@/store/prefs";
import { useUI, type FullscreenPanel } from "@/store/ui";
import { useWave } from "@/store/wave";
import { Cover } from "../ui/Cover";
import { useFocusTrap } from "../ui/focusTrap";
import { Icon } from "../ui/Icon";
import s from "./palette.module.css";

interface Item {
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

/** Быстрая команда: Ctrl+K в любом месте. */
export function Palette() {
  const open = useUI((u) => u.palette);
  return open ? <PaletteBox /> : null;
}

function playAllShuffled() {
  const P = usePlayer.getState();
  if (!P.shuffle) P.toggleShuffle();
  const ids = useLibrary.getState().tracks.map((t) => t.id);
  void P.playList(ids, Math.floor(Math.random() * ids.length));
}

const close = () => useUI.getState().setPalette(false);

function PaletteBox() {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useFocusTrap(box);
  const { base, actions } = useItems();

  const found = useMemo(() => {
    const query = queryOf(q);
    if (!query.length) return actions.slice(0, 8);
    return [...base, ...actions]
      .map((it, i) => ({ it, i, n: scoreOf(query, it.title, `${it.sub ?? ""} ${it.also ?? ""}`) }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .slice(0, 40)
      .map((x) => x.it);
  }, [q, base, actions]);
  const cur = Math.min(at, found.length - 1);

  useEffect(() => {
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [cur, found]);

  const run = (it: Item | undefined) => {
    if (!it) return;
    close();
    it.run();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const n = found.length;
    if (e.key === "Escape") close();
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) run(found[cur]);
    else if (e.key === "ArrowDown" && n) setAt((cur + 1) % n);
    else if (e.key === "ArrowUp" && n) setAt((cur - 1 + n) % n);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <div className={s.back} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={box} className={s.box} role="dialog" aria-modal="true" aria-label="Быстрая команда" onKeyDown={onKey}>
        <div className={s.field}>
          <Icon name="search" size={20} />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            placeholder="Трек, исполнитель, страница или действие"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={found.length ? `palette-${cur}` : undefined}
            aria-label="Что найти или сделать"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>
        <div ref={list} className={s.list} id="palette-list" role="listbox" aria-label="Найденное">
          {found.map((it, i) => (
            <div
              key={it.key}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === cur}
              className={s.item}
              onPointerMove={() => i !== cur && setAt(i)}
              onClick={() => run(it)}
            >
              {it.track ? (
                <Cover track={it.track} size={40} radius={it.round ? 999 : 8} />
              ) : it.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.cover} alt="" className={s.pic} />
              ) : (
                <span className={s.pic}>
                  <Icon name={it.icon ?? "music"} size={18} />
                </span>
              )}
              <span className={s.text}>
                <b className="ellipsis">{it.title}</b>
                {it.sub && <span className="ellipsis">{it.sub}</span>}
              </span>
              <small>{it.kind}</small>
            </div>
          ))}
          {!found.length && <p className={s.none}>Ничего не нашлось. Попробуйте название трека или «настройки»</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function useItems(): { base: Item[]; actions: Item[] } {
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
          else void P.playId(t.id, all);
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
