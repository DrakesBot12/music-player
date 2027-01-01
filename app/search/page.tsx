"use client";
import Link from "next/link";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { albumsOf, albumHref } from "@/lib/library/albums";
import { artistHref, artistKey, splitArtists } from "@/lib/artists";
import { norm } from "@/lib/library/match";
import { CatalogHit, CatalogKind, searchCatalog } from "@/lib/online/catalog";
import { hasYouTubeKey, saveYouTubeKey, searchYouTubeClips, YouTubeClip, YouTubeSearchError } from "@/lib/online/youtube";
import { useLibrary } from "@/store/library";
import { useFinds } from "@/store/finds";
import { TrackList } from "@/components/track/TrackList";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Cover } from "@/components/ui/Cover";
import { ListenHome } from "@/components/search/ListenHome";
import { YouTubeClipCard } from "@/components/search/YouTubeClipCard";
import type { Track } from "@/lib/types";
import s from "./search.module.css";

const TABS = ["Топ", "Треки", "Исполнители", "Плейлисты", "Альбомы", "Клипы"] as const;
type Tab = (typeof TABS)[number];
type RemoteRequest = { key: string; loading: boolean; error?: Error };
const matches = (words: string[], value: string) => words.length > 0 && words.every((word) => norm(value).includes(word));

export default function SearchPage() {
  const tracks = useLibrary((state) => state.tracks);
  const byId = useLibrary((state) => state.byId);
  const playlists = useLibrary((state) => state.data.playlists);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Tab>("Топ");
  const [internet, setInternet] = useState(false);
  const [submitted, setSubmitted] = useState("");
  const [remote, setRemote] = useState<{ key: string; results: CatalogHit[] | YouTubeClip[] } | null>(null);
  const [request, setRequest] = useState<RemoteRequest | null>(null);
  const requestId = useRef(0);
  const [backgroundTrackId, setBackgroundTrackId] = useState("");
  const cleanQuery = query.trim();
  const words = useMemo(() => norm(cleanQuery).split(/\s+/).filter(Boolean), [cleanQuery]);
  const activeKey = `${category}:${cleanQuery.toLowerCase()}`;
  const isLoading = request?.key === activeKey && request.loading;
  const error = request?.key === activeKey ? request.error ?? null : null;
  const results = remote?.key === activeKey ? remote.results : [];

  const localTrackIds = useMemo(() => {
    const score = (track: Track) => {
      const title = norm(track.title);
      const artist = norm(track.artist);
      const album = norm(track.album ?? "");
      return words.reduce((total, word) => total + (title.startsWith(word) ? 8 : title.includes(word) ? 5 : 0) + (artist.startsWith(word) ? 4 : artist.includes(word) ? 2 : 0) + (album.includes(word) ? 1 : 0), 0);
    };
    return tracks
      .filter((track) => matches(words, `${track.title} ${track.artist} ${track.album ?? ""} ${track.id}`))
      .sort((a, b) => score(b) - score(a) || a.title.localeCompare(b.title, "ru"))
      .map((track) => track.id);
  }, [tracks, words]);

  const localArtists = useMemo(() => {
    const values = new Map<string, { name: string; track: Track; count: number }>();
    for (const track of tracks) {
      for (const name of splitArtists(track.artist)) {
        const key = artistKey(name);
        const current = values.get(key);
        if (current) current.count++;
        else values.set(key, { name, track, count: 1 });
      }
    }
    return [...values.values()].filter((artist) => matches(words, artist.name)).sort((a, b) => b.count - a.count);
  }, [tracks, words]);

  const localAlbums = useMemo(() => {
    const tagged = albumsOf(tracks, 1).filter((album) => matches(words, `${album.name} ${album.artist}`));
    const imported = playlists
      .filter((playlist) => playlist.kind === "album" && matches(words, `${playlist.name} ${playlist.owner ?? ""}`))
      .map((playlist) => ({
        name: playlist.name,
        artist: playlist.owner ?? "",
        trackIds: playlist.trackIds,
        href: `/playlist/?id=${playlist.id}`,
        cover: playlist.cover,
      }));
    const keys = new Set(tagged.map((album) => `${norm(album.name)}|${artistKey(album.artist)}`));
    return [
      ...tagged.map((album) => ({ name: album.name, artist: album.artist, trackIds: album.tracks.map((track) => track.id), href: albumHref(album.name, album.artist), cover: undefined as string | undefined })),
      ...imported.filter((album) => !keys.has(`${norm(album.name)}|${artistKey(album.artist)}`)),
    ];
  }, [tracks, playlists, words]);

  const localPlaylists = useMemo(() => playlists.filter((playlist) => playlist.kind !== "album" && matches(words, playlist.name)), [playlists, words]);
  const effectiveBackgroundId = localTrackIds.includes(backgroundTrackId) ? backgroundTrackId : localTrackIds[0] ?? "";
  const chosenBackgroundTrack = byId[effectiveBackgroundId];

  const searchRemote = async (term: string, tab: Tab) => {
    const id = ++requestId.current;
    const key = `${tab}:${term.toLowerCase()}`;
    setRequest({ key, loading: true });
    setRemote(null);
    try {
      const next = tab === "Клипы" ? await searchYouTubeClips(term) : await searchCatalog(tabKind(tab), term);
      if (requestId.current !== id) return;
      setRemote({ key, results: next });
      setRequest({ key, loading: false });
    } catch (reason) {
      if (requestId.current !== id) return;
      setRequest({ key, loading: false, error: reason instanceof Error ? reason : new Error("Интернет-поиск не выполнился") });
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!cleanQuery) {
      requestId.current++;
      setRemote(null);
      setRequest(null);
      setSubmitted("");
      return;
    }
    setSubmitted(internet ? cleanQuery : "");
    if (internet) void searchRemote(cleanQuery, category);
  };

  const localCount =
    category === "Исполнители" ? localArtists.length :
    category === "Плейлисты" ? localPlaylists.length :
    category === "Альбомы" ? localAlbums.length :
    category === "Клипы" ? 0 : localTrackIds.length;

  const clips = category === "Клипы" ? (results as YouTubeClip[]) : [];
  const catalog = category === "Клипы" ? [] : (results as CatalogHit[]);
  const showRemote = internet && submitted === cleanQuery && !!submitted;

  return (
    <div className={`page fade-in ${s.page}`}>
      <header className={s.searchHead}>
        <h1 className={s.title}>Что послушать</h1>
        <form className={s.form} onSubmit={submit}>
          <input
            className={`input ${s.query}`}
            aria-label="Поиск треков, исполнителей, плейлистов, альбомов и клипов"
            placeholder="Трек, исполнитель, альбом или клип"
            value={query}
            onChange={(event) => {
              requestId.current++;
              setRemote(null);
              setRequest(null);
              setQuery(event.target.value);
            }}
          />
          <button type="button" className={s.internet} aria-pressed={internet} onClick={() => {
            const next = !internet;
            requestId.current++;
            setRemote(null);
            setRequest(null);
            setInternet(next);
            setSubmitted("");
          }}>
            <Icon name="globe" size={17} /> В интернете
          </button>
          <button className="btn primary" type="submit" disabled={!cleanQuery}>
            <Icon name="search" size={16} /> Искать
          </button>
        </form>
        <div className={s.tabs} role="tablist" aria-label="Категории поиска">
          {TABS.map((tab) => (
            <button key={tab} role="tab" aria-selected={category === tab} className={s.tab} onClick={() => {
              setCategory(tab);
              if (internet && submitted === cleanQuery && submitted.length >= 2) void searchRemote(submitted, tab);
            }}>
              {tab}
            </button>
          ))}
        </div>
      </header>

      {!cleanQuery ? (
        <ListenHome />
      ) : (
        <>
          {internet && !submitted && (
            <p className={s.status}>Локальные результаты уже доступны. Чтобы дополнить их каталогами в интернете, нажмите «Искать».</p>
          )}
          {error && showRemote && category !== "Клипы" && <SearchError error={error} onRetry={() => void searchRemote(submitted, category)} />}
          {category === "Клипы" ? (
            <section className={s.resultGroup}>
              <h2>Клипы в интернете</h2>
              {internet && !hasYouTubeKey() && showRemote && error instanceof YouTubeSearchError && error.issue === "missing-key" ? (
                <SearchError error={error} onRetry={() => void searchRemote(submitted, category)} />
              ) : null}
              {error && showRemote && error instanceof YouTubeSearchError && error.issue !== "missing-key" ? (
                <SearchError error={error} onRetry={() => void searchRemote(submitted, category)} />
              ) : null}
              {isLoading && showRemote ? <SkeletonRow /> : null}
              {clips.length > 0 && (
                <>
                  {localTrackIds.length > 0 && (
                    <label className="row" style={{ margin: "12px 0", maxWidth: 620 }}>
                      <span>Сделать фоном для трека:</span>
                      <select className="input" value={effectiveBackgroundId} onChange={(event) => setBackgroundTrackId(event.target.value)}>
                        {localTrackIds.map((id) => {
                          const track = byId[id];
                          return <option value={id} key={id}>{track.title} — {track.artist}</option>;
                        })}
                      </select>
                    </label>
                  )}
                  <div className={s.videoShelf}>
                    {clips.map((clip) => <YouTubeClipCard key={clip.id} clip={clip} targetTrack={chosenBackgroundTrack} />)}
                  </div>
                </>
              )}
              {showRemote && !isLoading && !error && clips.length === 0 && <p className="muted">Подходящих встраиваемых клипов не найдено.</p>}
            </section>
          ) : (
            <>
              <section className={s.resultGroup}>
                <h2>{category === "Топ" ? "Лучшее совпадение" : `В вашей библиотеке · ${localCount}`}</h2>
                {category === "Топ" || category === "Треки" ? (
                  localTrackIds.length > 0 ? <TrackList ids={localTrackIds.slice(0, category === "Топ" ? 10 : 100)} /> : <p className="muted">В библиотеке ничего не нашлось.</p>
                ) : null}
                {category === "Исполнители" && (
                  localArtists.length ? <EntityGrid>{localArtists.map((artist) => (
                    <Link href={artistHref(artist.name)} className={s.entity} key={artist.name}>
                      <Cover track={artist.track} size="100%" radius={10} />
                      <span className={s.entityName}>{artist.name}</span><span className={s.entitySub}>{artist.count} треков</span>
                    </Link>
                  ))}</EntityGrid> : <p className="muted">Исполнителей в библиотеке не найдено.</p>
                )}
                {category === "Плейлисты" && (
                  localPlaylists.length ? <EntityGrid>{localPlaylists.map((playlist) => (
                    <Link href={`/playlist/?id=${playlist.id}`} className={s.entity} key={playlist.id}>
                      {playlist.cover ? <ExternalImage className={s.entityImage} src={playlist.cover} /> : <div className={s.entityImage} />}
                      <span className={s.entityName}>{playlist.name}</span><span className={s.entitySub}>{playlist.trackIds.length} треков</span>
                    </Link>
                  ))}</EntityGrid> : <p className="muted">Плейлистов в библиотеке не найдено.</p>
                )}
                {category === "Альбомы" && (
                  localAlbums.length ? <EntityGrid>{localAlbums.map((album) => (
                    <Link href={album.href} className={s.entity} key={`${album.href}:${album.name}`}>
                      {album.cover ? <ExternalImage className={s.entityImage} src={album.cover} /> : <Cover track={byId[album.trackIds[0]]} size="100%" radius={10} />}
                      <span className={s.entityName}>{album.name}</span><span className={s.entitySub}>{album.artist || "В вашей библиотеке"}</span>
                    </Link>
                  ))}</EntityGrid> : <p className="muted">Альбомов в библиотеке не найдено.</p>
                )}
              </section>
              {internet && showRemote && (
                <section className={s.resultGroup}>
                  <h2>В интернете {isLoading ? "· ищу…" : `· ${catalog.length}`}</h2>
                  {isLoading ? <SkeletonRow /> : catalog.length ? (
                    <EntityGrid>{catalog.map((hit) => <CatalogCard key={`${hit.source}:${hit.kind}:${hit.id}`} hit={hit} />)}</EntityGrid>
                  ) : !error ? <p className="muted">Во внешних каталогах ничего не нашлось.</p> : null}
                </section>
              )}
            </>
          )}
          {localCount === 0 && (!showRemote || (!isLoading && !results.length && !error)) && (
            <EmptyState icon="search" title="Пока ничего не нашлось" text={`Попробуйте другой запрос или включите поиск в интернете.`}>
              <Link className="btn" href="/library/"><Icon name="music" size={16} /> Открыть треки</Link>
            </EmptyState>
          )}
        </>
      )}
    </div>
  );
}

function tabKind(tab: Tab): CatalogKind {
  if (tab === "Исполнители") return "artist";
  if (tab === "Плейлисты") return "playlist";
  if (tab === "Альбомы") return "album";
  return "track";
}

function EntityGrid({ children }: { children: React.ReactNode }) {
  return <div className={s.entityGrid}>{children}</div>;
}

function CatalogCard({ hit }: { hit: CatalogHit }) {
  const kept = useFinds((state) => state.kept.some((item) => String(item.id) === hit.id));
  const url = hit.url ?? (hit.source === "deezer"
    ? `https://www.deezer.com/${hit.kind}/${encodeURIComponent(hit.id)}`
    : `https://music.apple.com/search?term=${encodeURIComponent(`${hit.title} ${hit.artist ?? ""}`)}`);
  const id = Number(hit.id);
  const canKeep = hit.kind === "track" && hit.source === "deezer" && Number.isSafeInteger(id) && id > 0;
  return (
    <div className={s.entity}>
      {hit.cover ? <ExternalImage className={s.entityImage} src={hit.cover} /> : <div className={s.entityImage} />}
      <a className={s.entityName} href={url} target="_blank" rel="noreferrer">{hit.title}</a>
      {hit.artist && <span className={s.entitySub}>{hit.artist}</span>}
      {hit.album && <span className={s.entitySub}>{hit.album}</span>}
      {hit.preview && <audio controls preload="none" src={hit.preview} aria-label={`Предпрослушивание: ${hit.title}`} />}
      {canKeep && (
        <button className="btn small ghost" aria-pressed={kept} onClick={() => useFinds.getState().keep({
          id,
          title: hit.title,
          artist: hit.artist ?? "Неизвестный исполнитель",
          cover: hit.cover ?? "/icons/icon-192.png",
          because: "Найдено в поиске",
        })}>
          <Icon name={kept ? "heart-fill" : "heart"} size={14} /> {kept ? "В «Хочу добавить»" : "Хочу добавить"}
        </button>
      )}
    </div>
  );
}

function ExternalImage({ src, className }: { src: string; className: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" />;
}

function SearchError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const missingKey = error instanceof YouTubeSearchError && error.issue === "missing-key";
  const [key, setKey] = useState("");
  const [keySaved, setKeySaved] = useState(false);
  const [keyError, setKeyError] = useState("");
  const storeKey = (event: FormEvent) => {
    event.preventDefault();
    try {
      if (!saveYouTubeKey(key)) {
        setKeyError("Проверьте ключ: допустимы латинские буквы, цифры, дефис и подчёркивание.");
        return;
      }
      setKey("");
      setKeyError("");
      setKeySaved(true);
    } catch (reason) {
      setKeyError(reason instanceof Error ? reason.message : "Не удалось сохранить ключ");
    }
  };
  return (
    <div className={s.status} role="alert">
      <b>{missingKey ? "Нужен ключ для поиска YouTube" : "Интернет-поиск не удался"}</b>
      <div>{missingKey ? "Ключ сохраняется только в этом браузере и отправляется напрямую Google. Не присылайте его в чат." : error.message}</div>
      {missingKey && (
        <>
          <div className={s.statusActions}>
            <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">Включить YouTube Data API v3</a>
            <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Создать API-ключ</a>
          </div>
          <p className="muted">В Google Cloud ограничьте ключ доменом сайта (HTTP referrer) и разрешите только YouTube Data API v3.</p>
          <form className={s.statusActions} onSubmit={storeKey}>
            <input
              className="input"
              type="password"
              autoComplete="off"
              maxLength={128}
              placeholder="Вставьте API-ключ"
              aria-label="Ключ YouTube Data API v3"
              value={key}
              onChange={(event) => setKey(event.target.value)}
            />
            <button className="btn small" type="submit" disabled={!key}>Сохранить в этом браузере</button>
            {keySaved && <button className="btn small primary" type="button" onClick={onRetry}>Искать клипы</button>}
          </form>
          {keyError && <p role="alert">{keyError}</p>}
        </>
      )}
      {!missingKey && <div className={s.statusActions}><button className="btn small" onClick={onRetry}>Повторить</button></div>}
    </div>
  );
}

function SkeletonRow() {
  return <div className={s.skeletonRow} aria-label="Загружаются результаты">{Array.from({ length: 5 }, (_, i) => <div className={s.skeletonCard} key={i}><i /><span /></div>)}</div>;
}
