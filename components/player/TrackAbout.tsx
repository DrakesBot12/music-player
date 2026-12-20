"use client";
import Link from "next/link";
import type { Track } from "@/lib/types";
import { artistHref, artistKey, splitArtists, tracksOfArtist } from "@/lib/artists";
import { albumHref, tracksOfAlbum } from "@/lib/library/albums";
import { nTracks } from "@/lib/plural";
import { useLibrary } from "@/store/library";
import { usePlayer } from "@/store/player";
import { useUI } from "@/store/ui";
import { Cover } from "../ui/Cover";
import { Icon } from "../ui/Icon";
import s from "./about.module.css";

const SHOW = 4;
const leave = () => useUI.getState().setFullscreen(false);

/** Под плеером на телефоне: из какого альбома трек и кто исполнитель — по своей библиотеке */
export function TrackAbout({ track }: { track: Track }) {
  const tracks = useLibrary((l) => l.tracks);
  const history = useLibrary((l) => l.data.history);
  const names = splitArtists(track.artist);
  const main = names[0] ?? track.artist;

  const album = track.album ? [...tracksOfAlbum(tracks, track.album, track.artist)].sort((a, b) => a.addedAt - b.addedAt) : [];
  // сначала то, что слушали недавно, дальше новые
  const at = new Map(history.map((h) => [h.id, h.at]));
  const popular = [...tracksOfArtist(tracks, main)].sort((a, b) => (at.get(b.id) ?? 0) - (at.get(a.id) ?? 0) || b.addedAt - a.addedAt);

  return (
    <div className={s.about}>
      {track.album && (
        <section className={s.card}>
          <h2>Альбом</h2>
          <Link className={s.head} href={albumHref(track.album, main)} onClick={leave}>
            <Cover track={track} size={64} radius={10} />
            <span className={s.names}>
              <b>{track.album}</b>
              <span>{nTracks(album.length)}</span>
            </span>
            <Icon name="right" size={18} />
          </Link>
          <Rows list={album} now={track.id} from={albumHref(track.album, main)} />
        </section>
      )}
      <section className={s.card}>
        <h2>{names.length > 1 ? "Исполнители" : "Исполнитель"}</h2>
        {(names.length ? names : [track.artist]).map((name) => (
          <Person key={artistKey(name)} name={name} tracks={tracks} />
        ))}
        <Rows list={popular} now={track.id} from={artistHref(main)} />
      </section>
    </div>
  );
}

function Person({ name, tracks }: { name: string; tracks: Track[] }) {
  const mine = [...tracksOfArtist(tracks, name)].sort((a, b) => b.addedAt - a.addedAt);
  return (
    <Link className={s.head} href={artistHref(name)} onClick={leave}>
      <Cover track={mine.find((t) => t.coverFile) ?? mine[0] ?? null} size={64} radius={9999} />
      <span className={s.names}>
        <b>{name}</b>
        <span>{nTracks(mine.length)}</span>
      </span>
      <Icon name="right" size={18} />
    </Link>
  );
}

/** Другие треки списка: нажатие включает, дальше играет этот же список */
function Rows({ list, now, from }: { list: Track[]; now: string; from: string }) {
  const ids = list.map((t) => t.id);
  const rest = list.filter((t) => t.id !== now).slice(0, SHOW);
  return rest.map((t) => (
    <button key={t.id} className={s.row} onClick={() => usePlayer.getState().playId(t.id, ids, false, from)}>
      <Cover track={t} size={42} radius={7} />
      <span className={s.names}>
        <b>{t.title}</b>
        <span>{t.artist}</span>
      </span>
    </button>
  ));
}
