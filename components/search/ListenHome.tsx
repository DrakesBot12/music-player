"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { artistHref, artistKey, splitArtists } from "@/lib/artists";
import { TAGS, type TagGroup, type TagId } from "@/lib/wave/tags";
import { getCachedReleaseBundle, refreshReleaseBundle, type PremiereTrack, type RecentRelease, type ReleaseBundle } from "@/lib/online/releases";
import { hasYouTubeKey, searchYouTubeClips, type YouTubeClip } from "@/lib/online/youtube";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useWave } from "@/store/wave";
import { Icon } from "../ui/Icon";
import { Cover } from "../ui/Cover";
import { YouTubeClipCard } from "./YouTubeClipCard";
import s from "../../app/search/search.module.css";

const WAVE_CATEGORIES: { key: TagGroup; label: string; setting: "lang" | "mood" | "when" }[] = [
  { key: "lang", label: "Язык", setting: "lang" },
  { key: "mood", label: "Настроение", setting: "mood" },
  { key: "when", label: "Занятие", setting: "when" },
];

export function ListenHome() {
  const tracks = useLibrary((state) => state.tracks);
  const data = useLibrary((state) => state.data);
  const byId = useLibrary((state) => state.byId);
  const [bundle, setBundle] = useState<ReleaseBundle | null>(null);
  const [clips, setClips] = useState<YouTubeClip[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [waveCategory, setWaveCategory] = useState<TagGroup>("lang");

  useEffect(() => {
    const timer = setTimeout(() => setBundle(getCachedReleaseBundle()), 0);
    return () => clearTimeout(timer);
  }, []);

  const recentHistory = useMemo(() => {
    const seen = new Set<string>();
    return data.history.filter((entry) => {
      if (!byId[entry.id] || seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    }).slice(0, 2);
  }, [byId, data.history]);
  const recentTrack = recentHistory[0] ? byId[recentHistory[0].id] : undefined;
  const previousTrack = recentHistory[1] ? byId[recentHistory[1].id] : undefined;
  const favorite = data.liked.map((id) => byId[id]).find(Boolean);

  const vibe = useMemo(() => {
    const profiles = new Map<string, { name: string; counts: Map<TagId, number>; total: number }>();
    for (const track of tracks) {
      const tags = [...new Set([...(track.tags?.t ?? []), ...(track.tags?.g ?? [])])];
      for (const name of splitArtists(track.artist)) {
        const key = artistKey(name);
        if (!key) continue;
        const profile = profiles.get(key) ?? { name, counts: new Map<TagId, number>(), total: 0 };
        profile.total++;
        for (const tag of tags) profile.counts.set(tag, (profile.counts.get(tag) ?? 0) + 1);
        profiles.set(key, profile);
      }
    }
    const list = [...profiles.values()].filter((artist) => artist.counts.size);
    const topTags = (artist: (typeof list)[number]) =>
      [...artist.counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => id);
    const scores = new Map<string, { name: string; score: number; tags: TagId[] }>();
    for (const source of list) {
      const sourceTags = topTags(source);
      if (!sourceTags.length) continue;
      for (const other of list) {
        if (artistKey(source.name) === artistKey(other.name)) continue;
        const otherTags = topTags(other);
        const overlap = sourceTags.filter((id) => otherTags.includes(id));
        if (!overlap.length) continue;
        const current = scores.get(artistKey(other.name));
        const score = overlap.length / Math.max(sourceTags.length, otherTags.length);
        if (!current || score > current.score) scores.set(artistKey(other.name), { name: other.name, score, tags: overlap });
      }
    }
    return [...scores.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  }, [tracks]);

  const waveValues = useMemo(() => {
    const counts = new Map<TagId, number>();
    for (const track of tracks) {
      for (const id of new Set([...(track.tags?.t ?? []), ...(track.tags?.g ?? [])])) {
        if (TAGS[id]?.group === waveCategory) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 12);
  }, [tracks, waveCategory]);

  const refresh = async () => {
    if (loading || !tracks.length) return;
    setLoading(true);
    setFailed(false);
    setClips([]);
    try {
      const next = await refreshReleaseBundle(tracks, data.liked, data.history);
      setBundle(next);
      if (hasYouTubeKey()) {
        const artists = [...new Set(tracks.slice(0, 8).flatMap((track) => splitArtists(track.artist)))].slice(0, 3);
        if (artists.length) {
          try {
            setClips(await searchYouTubeClips(`${artists.join(" ")} official music video`));
          } catch (error) {
            console.warn("Подборка клипов недоступна", error);
          }
        }
      }
    } catch (error) {
      console.warn("Подборки не обновились", error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  const chooseWave = (setting: "lang" | "mood" | "when", id: TagId) => {
    useWave.getState().tune({ lang: null, mood: null, when: null, genre: null, character: null, [setting]: id });
    void usePlayer.getState().startWave();
  };

  return (
    <div className={s.home}>
      <section className={s.quickLinks} aria-label="Ваша музыка">
        <Link href="/liked/" className={s.quickCard}>
          {favorite ? <Cover track={favorite} size={70} radius={10} /> : <span className={s.quickIcon}><Icon name="heart" size={26} /></span>}
          <span><b>Мне нравится</b><small>{data.liked.length ? `${data.liked.length} треков` : "Понравившиеся треки"}</small></span>
        </Link>
        <Link href="/history/" className={s.quickCard}>
          {recentTrack ? <Cover track={recentTrack} size={70} radius={10} /> : <span className={s.quickIcon}><Icon name="history" size={26} /></span>}
          <span>
            <b>История</b>
            <small>{recentTrack ? [recentTrack.artist, previousTrack?.artist].filter(Boolean).join(", ") : "Недавно прослушанное"}</small>
          </span>
        </Link>
      </section>

      {tracks.length > 0 && (
        <section className={s.section}>
          <div className={s.sectionHead}>
            <div><h2>Моя волна</h2><p>Подборки по вашим меткам</p></div>
            <button className="btn small ghost" onClick={() => useWave.getState().setOpen(true)}>Настроить</button>
          </div>
          <div className={s.chips} role="tablist" aria-label="Настройки Моей волны">
            {WAVE_CATEGORIES.map((category) => (
              <button key={category.key} className={s.chip} role="tab" aria-selected={waveCategory === category.key} onClick={() => setWaveCategory(category.key)}>
                {category.label}
              </button>
            ))}
          </div>
          <div className={s.values} aria-live="polite">
            {waveValues.length ? waveValues.map(([id]) => (
              <button key={id} className={s.valueCard} onClick={() => chooseWave(WAVE_CATEGORIES.find((x) => x.key === waveCategory)!.setting, id)}>
                <span>{TAGS[id].label}</span><Icon name="play" size={16} />
              </button>
            )) : <p className="muted">В библиотеке пока недостаточно меток для этой подборки.</p>}
          </div>
        </section>
      )}

      {vibe.length > 0 && (
        <section className={s.section}>
          <div className={s.sectionHead}><div><h2>По вайбу как…</h2><p>Исполнители с похожими метками</p></div></div>
          <div className={s.vibeList}>
            {vibe.map((artist) => (
              <Link key={artist.name} href={artistHref(artist.name)} className={s.vibeCard}>
                <span>{artist.name}</span>
                <small>{artist.tags.map((id) => TAGS[id].label).join(" · ")}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className={s.section}>
        <div className={s.sectionHead}>
          <div><h2>Новые релизы</h2><p>За последние 45 дней — только ваши исполнители</p></div>
          <button className="btn small ghost" onClick={() => void refresh()} disabled={loading || !tracks.length}>
            <Icon name="undo" size={14} /> {loading ? "Обновляю…" : failed ? "Повторить" : "Обновить подборки"}
          </button>
        </div>
        {loading && !bundle ? <SkeletonRow /> : null}
        {!loading && bundle?.releases.length ? <ReleaseShelf releases={bundle.releases} /> : null}
        {!loading && failed ? <p className={s.notice} role="status">Не удалось обновить подборки. Проверьте интернет и нажмите «Повторить».</p> : null}
      </section>

      {bundle?.premiere.length ? (
        <section className={s.section}>
          <div className={s.sectionHead}><div><h2>Премьера</h2><p>Свежие треки из новых релизов</p></div></div>
          <PremiereShelf tracks={bundle.premiere} />
        </section>
      ) : null}

      {clips.length > 0 && (
        <section className={s.section}>
          <div className={s.sectionHead}><div><h2>Время клипов</h2><p>Видео исполнителей из вашей библиотеки</p></div></div>
          <div className={s.videoShelf}>{clips.map((clip) => <YouTubeClipCard key={clip.id} clip={clip} />)}</div>
        </section>
      )}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className={s.skeletonRow} aria-label="Загружаются подборки">
      {Array.from({ length: 5 }, (_, i) => <div className={s.skeletonCard} key={i}><i /><span /></div>)}
    </div>
  );
}

function ReleaseShelf({ releases }: { releases: RecentRelease[] }) {
  return (
    <div className={s.shelf}>
      {releases.map((release) => (
        <a key={release.id} className={s.releaseCard} href={release.url} target="_blank" rel="noreferrer">
          {release.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={release.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />
          ) : <span className={s.releaseFallback}><Icon name="library" size={24} /></span>}
          <b title={release.title}>{release.title}</b>
          <small>{release.artist}</small>
          <small>{new Date(`${release.releaseDate}T00:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</small>
        </a>
      ))}
    </div>
  );
}

function PremiereShelf({ tracks }: { tracks: PremiereTrack[] }) {
  return (
    <div className={s.shelf}>
      {tracks.slice(0, 25).map((track) => (
        <article key={track.id} className={s.premiereCard}>
          {track.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={track.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />
          ) : <span className={s.releaseFallback}><Icon name="music" size={24} /></span>}
          <b title={track.title}>{track.title}</b>
          <small>{track.artist}</small>
          {track.preview ? <audio controls preload="none" src={track.preview} aria-label={`Предпрослушивание: ${track.title}`} /> : null}
          {track.url ? <a href={track.url} target="_blank" rel="noreferrer">Открыть</a> : null}
        </article>
      ))}
    </div>
  );
}
