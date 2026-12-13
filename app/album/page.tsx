"use client";
import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { tracksOfAlbum } from "@/lib/library/albums";
import { useTrackColor } from "@/components/hooks";
import { useOwnPlayStyle } from "@/components/theme";
import { TrackList } from "@/components/track/TrackList";
import { ArtistLinks } from "@/components/track/ArtistLinks";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { EmptyState } from "@/components/ui/EmptyState";
import Link from "next/link";
import { plural } from "@/lib/plural";
import s from "../artist/artist.module.css";
import { shade } from "@/lib/theme/color";

export default function AlbumPage() {
  return (
    <Suspense>
      <AlbumInner />
    </Suspense>
  );
}

function AlbumInner() {
  const q = useSearchParams();
  const name = q.get("name") ?? "";
  const artist = q.get("artist") ?? undefined;
  const tracks = useLibrary((l) => l.tracks);
  const P = usePlayer.getState();

  // порядок — как добавлялись (обычно так же, как в альбоме)
  const list = useMemo(() => [...tracksOfAlbum(tracks, name, artist)].sort((a, b) => a.addedAt - b.addedAt), [tracks, name, artist]);
  const cover = list.find((t) => t.coverFile) ?? list[0] ?? null;
  const color = useTrackColor(cover);
  const playStyle = useOwnPlayStyle(cover);

  if (!list.length)
    return (
      <div className="page">
        <h1>{name || "Альбом"}</h1>
        <EmptyState icon="music" title="Треков нет" text="В библиотеке нет треков этого альбома.">
          <Link className="btn primary" href="/library/">
            <Icon name="music" size={16} /> Открыть треки
          </Link>
        </EmptyState>
      </div>
    );

  const ids = list.map((t) => t.id);
  const total = list.reduce((a, t) => a + (t.duration ?? 0), 0);

  return (
    <div className="fade-in">
      <header className={s.head} style={{ "--c": shade(color, 0.55) } as React.CSSProperties}>
        <Cover track={cover} full size={220} radius={14} className={s.avatar} />
        <div className={s.headMeta}>
          <div className={s.kind}>Альбом</div>
          <h1 className={s.name}>{list[0].album ?? name}</h1>
          <div className={s.chip}>
            <ArtistLinks artist={artist ?? list[0].artist} /> · {list.length} {plural(list.length, "трек", "трека", "треков")} ·{" "}
            {total > 0 && total < 60 ? "< 1" : Math.round(total / 60)} мин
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
        <TrackList ids={ids} />
      </div>
    </div>
  );
}
